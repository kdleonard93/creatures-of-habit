import { and, eq, gte, sql } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { creature, creatureEquipment, creatureStats } from '$lib/server/db/schema';
import { isUniqueConstraintError } from '$lib/server/db/errors';
import { captureServerEvent } from '$lib/server/observability';
import { equipmentCatalog, equipmentDefinitions } from '$lib/data/equipment';
import {
	buildEquipmentEquippedEvent,
	buildEquipmentPurchasedEvent,
	getTierSortOrder,
	isEquipmentEligibleForClass
} from '$lib/shared/economy';
import { getEffectiveStats } from '$lib/shared/stats';
import { getLevelFromXp } from '$lib/shared/xp/calculations';
import type {
	CreatureClassType,
	CreatureRaceType,
	CreatureStats,
	EnhancedEquipment,
	Equipment,
	EquipmentSlot
} from '$lib/types';

export class EquipmentError extends Error {
	constructor(
		message: string,
		public readonly statusCode: number,
		public readonly code: string
	) {
		super(message);
		this.name = 'EquipmentError';
	}
}

const DEFAULT_BASE_STATS: CreatureStats = {
	strength: 10,
	dexterity: 10,
	constitution: 10,
	intelligence: 10,
	wisdom: 10,
	charisma: 10
};

export interface ShopCatalogItem extends Equipment {
	owned: boolean;
	equipped: boolean;
	classEligible: boolean;
	canAfford: boolean;
}

export interface CharacterShopState {
	creature: {
		id: string;
		name: string;
		class: CreatureClassType;
		race: CreatureRaceType;
		level: number;
		experience: number;
		gold: number;
	};
	baseStats: CreatureStats;
	effectiveStats: CreatureStats;
	inventory: EnhancedEquipment[];
	catalog: ShopCatalogItem[];
}

type DbExecutor = Pick<typeof db, 'select'>;

// Serialize equipment mutations per user in-process so concurrent clicks
// cleanly queue behind the active SQLite write transaction instead of racing into SQLITE_BUSY.
// DB-level `gold >= price` guards and unique indexes still enforce safety across processes.
const userEquipmentLocks = new Map<string, Promise<unknown>>();

async function withUserEquipmentLock<T>(userId: string, work: () => Promise<T>): Promise<T> {
	const prior = userEquipmentLocks.get(userId) ?? Promise.resolve();
	let release!: () => void;
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	userEquipmentLocks.set(userId, gate);

	await prior;
	try {
		return await work();
	} finally {
		if (userEquipmentLocks.get(userId) === gate) {
			userEquipmentLocks.delete(userId);
		}
		release();
	}
}

async function computeCreatureEffectiveStats(
	executor: DbExecutor,
	creatureRow: { id: string; race: string; class: string }
): Promise<{
	baseStats: CreatureStats;
	effectiveStats: CreatureStats;
	ownedRows: Array<typeof creatureEquipment.$inferSelect>;
}> {
	// Run sequentially rather than Promise.all so calls inside a libSQL transaction
	// never overlap active statements on the same SQLite connection.
	const statsRows = await executor
		.select()
		.from(creatureStats)
		.where(eq(creatureStats.creatureId, creatureRow.id))
		.limit(1);
	const ownedRows = await executor
		.select()
		.from(creatureEquipment)
		.where(eq(creatureEquipment.creatureId, creatureRow.id));

	const statRow = statsRows[0];
	const baseStats: CreatureStats = statRow
		? {
				strength: statRow.strength,
				dexterity: statRow.dexterity,
				constitution: statRow.constitution,
				intelligence: statRow.intelligence,
				wisdom: statRow.wisdom,
				charisma: statRow.charisma
			}
		: { ...DEFAULT_BASE_STATS };

	const equippedBonuses = ownedRows
		.filter((row) => row.equipped === 1)
		.map((row) => ({
			slot: row.slot,
			bonuses: equipmentDefinitions[row.itemId]?.bonuses
		}));

	const effectiveStats = getEffectiveStats(
		baseStats,
		creatureRow.race as CreatureRaceType,
		creatureRow.class as CreatureClassType,
		equippedBonuses
	);

	return { baseStats, effectiveStats, ownedRows };
}

function enrichOwnedRows(rows: Array<typeof creatureEquipment.$inferSelect>): EnhancedEquipment[] {
	return rows.map((row) => {
		const details = equipmentDefinitions[row.itemId];
		return {
			id: row.id,
			creatureId: row.creatureId,
			slot: (details?.slot ?? row.slot) as EquipmentSlot,
			itemId: row.itemId,
			equipped: row.equipped,
			acquiredAt: row.acquiredAt,
			name: details?.name ?? 'Unknown Item',
			details
		};
	});
}

/**
 * Load a user's creature economy state, owned inventory, effective stats, and annotated shop catalog.
 */
export async function getCharacterShopState(userId: string): Promise<CharacterShopState> {
	// Read creature balance, stats, and inventory from one consistent database snapshot.
	const { userCreature, baseStats, effectiveStats, ownedRows } = await db.transaction(
		async (tx) => {
			const [foundCreature] = await tx
				.select()
				.from(creature)
				.where(eq(creature.userId, userId))
				.limit(1);

			if (!foundCreature) {
				throw new EquipmentError('Character not found', 404, 'CREATURE_NOT_FOUND');
			}

			const statsData = await computeCreatureEffectiveStats(tx, foundCreature);
			return {
				userCreature: foundCreature,
				...statsData
			};
		},
		{ behavior: 'deferred' }
	);

	const ownedMap = new Map<string, typeof creatureEquipment.$inferSelect>();
	for (const row of ownedRows) {
		ownedMap.set(row.itemId, row);
	}

	const creatureClass = userCreature.class as CreatureClassType;
	const gold = userCreature.gold ?? 0;

	const catalog: ShopCatalogItem[] = [...equipmentCatalog]
		.sort((a, b) => {
			const tierDiff = getTierSortOrder(a.tier) - getTierSortOrder(b.tier);
			if (tierDiff !== 0) return tierDiff;
			if (a.price !== b.price) return a.price - b.price;
			return a.name.localeCompare(b.name);
		})
		.map((item) => {
			const ownedRow = ownedMap.get(item.id);
			const owned = Boolean(ownedRow);
			const equipped = ownedRow?.equipped === 1;
			const classEligible = isEquipmentEligibleForClass(item, creatureClass);
			return {
				...item,
				owned,
				equipped,
				classEligible,
				canAfford: !owned && classEligible && gold >= item.price
			};
		});

	return {
		creature: {
			id: userCreature.id,
			name: userCreature.name,
			class: creatureClass,
			race: userCreature.race as CreatureRaceType,
			level: userCreature.level ?? getLevelFromXp(userCreature.experience ?? 0),
			experience: userCreature.experience ?? 0,
			gold
		},
		baseStats,
		effectiveStats,
		inventory: enrichOwnedRows(ownedRows),
		catalog
	};
}

/**
 * Atomically purchase an equipment item with Gold.
 *
 * Uses an immediate SQLite write transaction plus a guarded `gold >= price`
 * update and unique `(creature_id, item_id)` index so concurrent requests can
 * neither double-spend Gold nor grant duplicate copies.
 */
export async function purchaseEquipment(userId: string, itemId: string) {
	const item = equipmentDefinitions[itemId];
	if (!item) {
		throw new EquipmentError('Item not found', 404, 'ITEM_NOT_FOUND');
	}

	const outcome = await withUserEquipmentLock(userId, () =>
		db.transaction(
			async (tx) => {
			const [userCreature] = await tx
				.select()
				.from(creature)
				.where(eq(creature.userId, userId))
				.limit(1);

			if (!userCreature) {
				throw new EquipmentError('Character not found', 404, 'CREATURE_NOT_FOUND');
			}

			const creatureClass = userCreature.class as CreatureClassType;
			if (!isEquipmentEligibleForClass(item, creatureClass)) {
				throw new EquipmentError(
					`Your class cannot equip ${item.name}`,
					400,
					'CLASS_RESTRICTED'
				);
			}

			const existingItem = await tx
				.select({ id: creatureEquipment.id })
				.from(creatureEquipment)
				.where(
					and(
						eq(creatureEquipment.creatureId, userCreature.id),
						eq(creatureEquipment.itemId, item.id)
					)
				)
				.limit(1);

			if (existingItem.length > 0) {
				throw new EquipmentError('You already own this item', 409, 'ALREADY_OWNED');
			}

			const existingEquippedInSlot = await tx
				.select({ id: creatureEquipment.id })
				.from(creatureEquipment)
				.where(
					and(
						eq(creatureEquipment.creatureId, userCreature.id),
						eq(creatureEquipment.slot, item.slot),
						eq(creatureEquipment.equipped, 1)
					)
				)
				.limit(1);

			const autoEquipped = existingEquippedInSlot.length === 0;

			const [updatedCreature] = await tx
				.update(creature)
				.set({
					gold: sql`${creature.gold} - ${item.price}`
				})
				.where(and(eq(creature.id, userCreature.id), gte(creature.gold, item.price)))
				.returning({ gold: creature.gold });

			if (!updatedCreature) {
				throw new EquipmentError(
					`Not enough gold (need ${item.price}, have ${userCreature.gold ?? 0})`,
					400,
					'INSUFFICIENT_GOLD'
				);
			}

			let inserted: typeof creatureEquipment.$inferSelect;
			try {
				const [row] = await tx
					.insert(creatureEquipment)
					.values({
						creatureId: userCreature.id,
						slot: item.slot,
						itemId: item.id,
						equipped: autoEquipped ? 1 : 0,
						acquiredAt: new Date().toISOString()
					})
					.returning();
				inserted = row;
			} catch (err) {
				if (isUniqueConstraintError(err)) {
					throw new EquipmentError('You already own this item', 409, 'ALREADY_OWNED');
				}
				throw err;
			}

			const { baseStats, effectiveStats, ownedRows } = await computeCreatureEffectiveStats(
				tx,
				userCreature
			);

			return {
				item,
				record: inserted,
				gold: updatedCreature.gold,
				autoEquipped,
				baseStats,
				effectiveStats,
				inventory: enrichOwnedRows(ownedRows)
			};
		},
		{ behavior: 'immediate' }
	));

	const analytics = buildEquipmentPurchasedEvent({
		itemId: item.id,
		slot: item.slot,
		tier: item.tier,
		price: item.price,
		remainingGold: outcome.gold,
		autoEquipped: outcome.autoEquipped
	});
	captureServerEvent(analytics.event, analytics.properties, userId);

	return outcome;
}

/**
 * Equip or unequip an owned item inside a single immediate transaction.
 * Unequips any prior item occupying the same slot before equipping the target
 * so `unique_creature_equipment_slot` (`WHERE equipped = 1`) is always honored.
 */
export async function setEquipmentEquipped(userId: string, itemId: string, equip: boolean) {
	const item = equipmentDefinitions[itemId];
	if (!item) {
		throw new EquipmentError('Item not found', 404, 'ITEM_NOT_FOUND');
	}

	const outcome = await withUserEquipmentLock(userId, () =>
		db.transaction(
			async (tx) => {
			const [userCreature] = await tx
				.select()
				.from(creature)
				.where(eq(creature.userId, userId))
				.limit(1);

			if (!userCreature) {
				throw new EquipmentError('Character not found', 404, 'CREATURE_NOT_FOUND');
			}

			const [ownedRow] = await tx
				.select()
				.from(creatureEquipment)
				.where(
					and(
						eq(creatureEquipment.creatureId, userCreature.id),
						eq(creatureEquipment.itemId, item.id)
					)
				)
				.limit(1);

			if (!ownedRow) {
				throw new EquipmentError('You do not own this item', 404, 'ITEM_NOT_OWNED');
			}

			const creatureClass = userCreature.class as CreatureClassType;
			if (equip && !isEquipmentEligibleForClass(item, creatureClass)) {
				throw new EquipmentError(
					`Your class cannot equip ${item.name}`,
					400,
					'CLASS_RESTRICTED'
				);
			}

			const wasEquipped = ownedRow.equipped === 1;
			let changed = false;

			if (equip && !wasEquipped) {
				// Clear any currently equipped item in the target slot first.
				await tx
					.update(creatureEquipment)
					.set({ equipped: 0 })
					.where(
						and(
							eq(creatureEquipment.creatureId, userCreature.id),
							eq(creatureEquipment.slot, item.slot),
							eq(creatureEquipment.equipped, 1)
						)
					);

				await tx
					.update(creatureEquipment)
					.set({ equipped: 1 })
					.where(eq(creatureEquipment.id, ownedRow.id));
				changed = true;
			} else if (!equip && wasEquipped) {
				await tx
					.update(creatureEquipment)
					.set({ equipped: 0 })
					.where(eq(creatureEquipment.id, ownedRow.id));
				changed = true;
			}

			const { baseStats, effectiveStats, ownedRows } = await computeCreatureEffectiveStats(
				tx,
				userCreature
			);

			return {
				item,
				equipped: equip,
				changed,
				baseStats,
				effectiveStats,
				inventory: enrichOwnedRows(ownedRows)
			};
		},
		{ behavior: 'immediate' }
	));

	if (outcome.changed) {
		const analytics = buildEquipmentEquippedEvent({
			itemId: item.id,
			slot: item.slot,
			tier: item.tier,
			action: equip ? 'equip' : 'unequip'
		});
		captureServerEvent(analytics.event, analytics.properties, userId);
	}

	return {
		item: outcome.item,
		equipped: outcome.equipped,
		baseStats: outcome.baseStats,
		effectiveStats: outcome.effectiveStats,
		inventory: outcome.inventory
	};
}
