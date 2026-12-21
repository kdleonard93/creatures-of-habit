import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '$lib/server/db';
import { creatureStats, creature, creatureEquipment } from '$lib/server/db/schema';
import { and, eq } from 'drizzle-orm';
import {
	getAvailableLevelPoints,
	getBaseStatCap,
	getEffectiveStats,
	getLevelStatPoints,
	getTotalAvailableStatPoints
} from '$lib/shared/stats';
import { getLevelFromXp } from '$lib/shared/xp/calculations';
import { equipmentDefinitions } from '$lib/data/equipment';
import type { CreatureRaceType, CreatureClassType, CreatureStats } from '$lib/types';
import { captureServerException } from '$lib/server/observability';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';
import { logger } from '$lib/utils/logger';

const DEFAULT_BASE_STATS: CreatureStats = {
	strength: 10,
	dexterity: 10,
	constitution: 10,
	intelligence: 10,
	wisdom: 10,
	charisma: 10
};

export const GET: RequestHandler = async (event) => {
	const session = await event.locals.auth();
	if (!session?.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	await rateLimit(event, RateLimitPresets.API, perUserKey('stat-boost-points'));

	try {
		const [userCreature] = await db
			.select()
			.from(creature)
			.where(eq(creature.userId, session.user.id))
			.limit(1);

		if (!userCreature) {
			return json({ error: 'User creature not found' }, { status: 404 });
		}

		// Read stats and equipped gear in parallel without mutating DB on GET.
		const [statsRows, equipment] = await Promise.all([
			db
				.select()
				.from(creatureStats)
				.where(eq(creatureStats.creatureId, userCreature.id))
				.limit(1),
			db
				.select()
				.from(creatureEquipment)
				.where(
					and(
						eq(creatureEquipment.creatureId, userCreature.id),
						eq(creatureEquipment.equipped, 1)
					)
				)
		]);

		let statData = statsRows[0];
		if (!statData) {
			// Race-safe lazy repair for legacy creatures missing a creature_stats row so
			// subsequent quest answers and stat spends do not fail with 500.
			await db
				.insert(creatureStats)
				.values({
					creatureId: userCreature.id,
					...DEFAULT_BASE_STATS,
					statBoostPoints: 0
				})
				.onConflictDoNothing();
			const [repaired] = await db
				.select()
				.from(creatureStats)
				.where(eq(creatureStats.creatureId, userCreature.id))
				.limit(1);
			statData = repaired;
		}

		const baseStats: CreatureStats = statData
			? {
					strength: statData.strength,
					dexterity: statData.dexterity,
					constitution: statData.constitution,
					intelligence: statData.intelligence,
					wisdom: statData.wisdom,
					charisma: statData.charisma
				}
			: { ...DEFAULT_BASE_STATS };

		const equipmentWithBonuses = equipment.map((item) => ({
			slot: item.slot,
			bonuses: equipmentDefinitions[item.itemId]?.bonuses
		}));

		const effectiveStats = getEffectiveStats(
			baseStats,
			userCreature.race as CreatureRaceType,
			userCreature.class as CreatureClassType,
			equipmentWithBonuses
		);

		const level = userCreature.level ?? getLevelFromXp(userCreature.experience ?? 0);
		const statBoostPoints = statData?.statBoostPoints || 0;
		const levelStatPointsSpent = statData?.levelStatPointsSpent || 0;
		const availableLevelPoints = getAvailableLevelPoints(level, levelStatPointsSpent);
		const totalAvailablePoints = getTotalAvailableStatPoints(
			statBoostPoints,
			level,
			levelStatPointsSpent
		);
		const baseStatCap = getBaseStatCap(level);

		return json({
			statBoostPoints,
			level,
			baseStatCap,
			levelStatPointsEarned: getLevelStatPoints(level),
			levelStatPointsSpent,
			availableLevelPoints,
			totalAvailablePoints,
			baseStats,
			strength: effectiveStats.strength,
			dexterity: effectiveStats.dexterity,
			constitution: effectiveStats.constitution,
			intelligence: effectiveStats.intelligence,
			wisdom: effectiveStats.wisdom,
			charisma: effectiveStats.charisma
		});
	} catch (error) {
		logger.error('Error getting stat boost points', {
			userId: session.user.id,
			error: error instanceof Error ? error.message : String(error)
		});
		captureServerException(error, { operation: 'character.stat_boost_points' });
		return json({ error: 'Internal server error' }, { status: 500 });
	}
};
