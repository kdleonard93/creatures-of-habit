import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { GET as getEquipment } from '../../routes/api/character/equipment/+server';
import { POST as postBuy } from '../../routes/api/character/equipment/buy/+server';
import { POST as postEquip } from '../../routes/api/character/equipment/equip/+server';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedCreature, seedUser } from '../db/fixtures';
import { createRequestEvent } from '../helpers/requestEvent';
import { clearRateLimitStore } from '$lib/server/rateLimit';
import { creature, creatureEquipment, creatureStats } from '$lib/server/db/schema';
import { equipmentDefinitions } from '$lib/data/equipment';

describe('character equipment shop & inventory API handlers (real DB)', () => {
	let testDb: TestDb;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
		clearRateLimitStore();
	});

	afterEach(() => {
		testDb.close();
	});

	async function seedWarriorWithGold(gold: number) {
		const user = await seedUser(testDb.db, {
			email: 'warrior@example.com',
			username: 'warriorhero'
		});
		const created = await seedCreature(testDb.db, user.id, {
			name: 'Ironclad',
			class: 'warrior',
			race: 'human',
			level: 3,
			experience: 120,
			gold
		});
		await testDb.db.insert(creatureStats).values({
			creatureId: created.id,
			strength: 12,
			dexterity: 10,
			constitution: 12,
			intelligence: 10,
			wisdom: 10,
			charisma: 10,
			statBoostPoints: 0
		});
		return { user, creature: created };
	}

	describe('GET /api/character/equipment', () => {
		it('returns 401 when unauthenticated', async () => {
			const res = await getEquipment(
				createRequestEvent({ url: '/api/character/equipment', user: null }) as never
			);
			expect(res.status).toBe(401);
		});

		it('loads while another request holds the write lock', async () => {
			const { user, creature: created } = await seedWarriorWithGold(200);

			// Clear the lock before asserting so a failure cannot leak it into other tests.
			const writer = await testDb.client.transaction('write');
			let status: number;
			try {
				await writer.execute({
					sql: 'UPDATE creature SET gold = 1 WHERE id = ?',
					args: [created.id]
				});
				const res = await getEquipment(
					createRequestEvent({ url: '/api/character/equipment', user }) as never
				);
				status = res.status;
			} finally {
				writer.close();
			}

			expect(status).toBe(200);
		});

		it('returns creature gold, baseStats, effectiveStats, inventory, and shop catalog', async () => {
			const { user, creature: created } = await seedWarriorWithGold(200);
			await testDb.db.insert(creatureEquipment).values({
				creatureId: created.id,
				slot: 'weapon',
				itemId: 'common-sword',
				equipped: 1
			});

			const res = await getEquipment(
				createRequestEvent({ url: '/api/character/equipment', user }) as never
			);
			expect(res.status).toBe(200);
			const body = await res.json();

			expect(body.creature.gold).toBe(200);
			// Human (+1) + Warrior (+1) + Training Sword (+1) = base 12 + 3 = 15 strength.
			expect(body.baseStats.strength).toBe(12);
			expect(body.effectiveStats.strength).toBe(15);
			expect(body.inventory).toHaveLength(1);
			expect(body.inventory[0].itemId).toBe('common-sword');

			const ownedEntry = body.catalog.find((i: { id: string }) => i.id === 'common-sword');
			expect(ownedEntry).toMatchObject({ owned: true, equipped: true, canAfford: false });

			const wizardItem = body.catalog.find((i: { id: string }) => i.id === 'uncommon-runed-staff');
			expect(wizardItem).toMatchObject({ classEligible: false, canAfford: false });
		});
	});

	describe('POST /api/character/equipment/buy', () => {
		it('purchases an item, deducts Gold, auto-equips empty slot, and updates effectiveStats', async () => {
			const item = equipmentDefinitions['uncommon-steel-blade'];
			const { user, creature: created } = await seedWarriorWithGold(item.price + 50);

			const res = await postBuy(
				createRequestEvent({
					method: 'POST',
					url: '/api/character/equipment/buy',
					user,
					body: { itemId: item.id }
				}) as never
			);
			expect(res.status).toBe(200);
			const body = await res.json();

			expect(body.success).toBe(true);
			expect(body.gold).toBe(50);
			expect(body.autoEquipped).toBe(true);
			// Base 12 + Human 1 + Warrior 1 + Steel Blade 2 = 16
			expect(body.effectiveStats.strength).toBe(16);

			const [dbCreature] = await testDb.db
				.select()
				.from(creature)
				.where(eq(creature.id, created.id));
			expect(dbCreature.gold).toBe(50);

			const owned = await testDb.db
				.select()
				.from(creatureEquipment)
				.where(eq(creatureEquipment.creatureId, created.id));
			expect(owned).toHaveLength(1);
			expect(owned[0].equipped).toBe(1);
			expect(owned[0].acquiredAt).toBeTruthy();
		});

		it('does not auto-equip when the target slot already has an equipped item', async () => {
			const upgrade = equipmentDefinitions['uncommon-steel-blade'];
			const { user, creature: created } = await seedWarriorWithGold(upgrade.price);
			await testDb.db.insert(creatureEquipment).values({
				creatureId: created.id,
				slot: 'weapon',
				itemId: 'common-sword',
				equipped: 1
			});

			const res = await postBuy(
				createRequestEvent({
					method: 'POST',
					url: '/api/character/equipment/buy',
					user,
					body: { itemId: upgrade.id }
				}) as never
			);
			expect(res.status).toBe(200);
			const body = await res.json();
			expect(body.autoEquipped).toBe(false);
			expect(body.gold).toBe(0);

			const owned = await testDb.db
				.select()
				.from(creatureEquipment)
				.where(eq(creatureEquipment.creatureId, created.id));
			expect(owned).toHaveLength(2);
			expect(owned.find((r) => r.itemId === 'common-sword')?.equipped).toBe(1);
			expect(owned.find((r) => r.itemId === upgrade.id)?.equipped).toBe(0);
		});

		it('rejects insufficient Gold, wrong class, unknown item, and duplicate purchase', async () => {
			const { user } = await seedWarriorWithGold(50);

			const tooExpensive = await postBuy(
				createRequestEvent({
					method: 'POST',
					url: '/api/character/equipment/buy',
					user,
					body: { itemId: 'uncommon-steel-blade' }
				}) as never
			);
			expect(tooExpensive.status).toBe(400);

			const wrongClass = await postBuy(
				createRequestEvent({
					method: 'POST',
					url: '/api/character/equipment/buy',
					user,
					body: { itemId: 'common-staff' }
				}) as never
			);
			expect(wrongClass.status).toBe(400);

			const unknown = await postBuy(
				createRequestEvent({
					method: 'POST',
					url: '/api/character/equipment/buy',
					user,
					body: { itemId: 'does-not-exist' }
				}) as never
			);
			expect(unknown.status).toBe(404);

			const buy1 = await postBuy(
				createRequestEvent({
					method: 'POST',
					url: '/api/character/equipment/buy',
					user,
					body: { itemId: 'common-sword' }
				}) as never
			);
			expect(buy1.status).toBe(200);

			const buyAgain = await postBuy(
				createRequestEvent({
					method: 'POST',
					url: '/api/character/equipment/buy',
					user,
					body: { itemId: 'common-sword' }
				}) as never
			);
			expect(buyAgain.status).toBe(409);
		});

		it('prevents double-spend and duplicate ownership under concurrent buy requests', async () => {
			const charmA = equipmentDefinitions['common-vitality-charm']; // 60g
			const charmB = equipmentDefinitions['common-focus-band']; // 60g
			const { user, creature: created } = await seedWarriorWithGold(60);

			// Two different 60g items with only 60g available: only ONE may succeed.
			const [resA, resB] = await Promise.all([
				postBuy(
					createRequestEvent({
						method: 'POST',
						url: '/api/character/equipment/buy',
						user,
						body: { itemId: charmA.id }
					}) as never
				),
				postBuy(
					createRequestEvent({
						method: 'POST',
						url: '/api/character/equipment/buy',
						user,
						body: { itemId: charmB.id }
					}) as never
				)
			]);

			const statuses = [resA.status, resB.status].sort();
			expect(statuses).toEqual([200, 400]);

			const [dbCreature] = await testDb.db
				.select()
				.from(creature)
				.where(eq(creature.id, created.id));
			expect(dbCreature.gold).toBe(0);

			const owned = await testDb.db
				.select()
				.from(creatureEquipment)
				.where(eq(creatureEquipment.creatureId, created.id));
			expect(owned).toHaveLength(1);
		});
	});

	describe('POST /api/character/equipment/equip', () => {
		it('atomically swaps the equipped item in a slot and allows unequipping', async () => {
			const { user, creature: created } = await seedWarriorWithGold(0);
			await testDb.db.insert(creatureEquipment).values([
				{ creatureId: created.id, slot: 'weapon', itemId: 'common-sword', equipped: 1 },
				{ creatureId: created.id, slot: 'weapon', itemId: 'uncommon-steel-blade', equipped: 0 }
			]);

			// Swap to uncommon-steel-blade (+2 strength vs +1 strength).
			const equipRes = await postEquip(
				createRequestEvent({
					method: 'POST',
					url: '/api/character/equipment/equip',
					user,
					body: { itemId: 'uncommon-steel-blade', equipped: true }
				}) as never
			);
			expect(equipRes.status).toBe(200);
			const equipBody = await equipRes.json();
			expect(equipBody.equipped).toBe(true);
			expect(equipBody.effectiveStats.strength).toBe(16);

			const afterSwap = await testDb.db
				.select()
				.from(creatureEquipment)
				.where(eq(creatureEquipment.creatureId, created.id));
			expect(afterSwap.find((r) => r.itemId === 'common-sword')?.equipped).toBe(0);
			expect(afterSwap.find((r) => r.itemId === 'uncommon-steel-blade')?.equipped).toBe(1);

			// Unequip it.
			const unequipRes = await postEquip(
				createRequestEvent({
					method: 'POST',
					url: '/api/character/equipment/equip',
					user,
					body: { itemId: 'uncommon-steel-blade', equipped: false }
				}) as never
			);
			expect(unequipRes.status).toBe(200);
			const unequipBody = await unequipRes.json();
			expect(unequipBody.equipped).toBe(false);
			expect(unequipBody.effectiveStats.strength).toBe(14); // base 12 + human 1 + warrior 1
		});

		it('handles concurrent equip swaps in the same slot without double-equipping', async () => {
			const { user, creature: created } = await seedWarriorWithGold(0);
			await testDb.db.insert(creatureEquipment).values([
				{ creatureId: created.id, slot: 'weapon', itemId: 'common-sword', equipped: 0 },
				{ creatureId: created.id, slot: 'weapon', itemId: 'uncommon-steel-blade', equipped: 0 }
			]);

			const [res1, res2] = await Promise.all([
				postEquip(
					createRequestEvent({
						method: 'POST',
						url: '/api/character/equipment/equip',
						user,
						body: { itemId: 'common-sword', equipped: true }
					}) as never
				),
				postEquip(
					createRequestEvent({
						method: 'POST',
						url: '/api/character/equipment/equip',
						user,
						body: { itemId: 'uncommon-steel-blade', equipped: true }
					}) as never
				)
			]);

			expect(res1.status).toBe(200);
			expect(res2.status).toBe(200);

			const equippedRows = await testDb.db
				.select()
				.from(creatureEquipment)
				.where(eq(creatureEquipment.creatureId, created.id));
			expect(equippedRows.filter((row) => row.equipped === 1)).toHaveLength(1);
		});

		it('prevents equipping an item owned by another user', async () => {
			const { creature: aliceCreature } = await seedWarriorWithGold(0);
			await testDb.db.insert(creatureEquipment).values({
				creatureId: aliceCreature.id,
				slot: 'weapon',
				itemId: 'common-sword',
				equipped: 0
			});

			const bob = await seedUser(testDb.db, { email: 'bob@example.com', username: 'bobhero' });
			await seedCreature(testDb.db, bob.id, { name: 'BobPet', class: 'warrior', race: 'human' });

			const res = await postEquip(
				createRequestEvent({
					method: 'POST',
					url: '/api/character/equipment/equip',
					user: bob,
					body: { itemId: 'common-sword', equipped: true }
				}) as never
			);
			expect(res.status).toBe(404);
		});
	});
});
