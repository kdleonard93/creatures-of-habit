import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '$lib/server/db';
import { creatureStats, creature, creatureEquipment } from '$lib/server/db/schema';
import { and, eq } from 'drizzle-orm';
import {
	DEFAULT_BASE_STATS,
	getAvailableLevelPoints,
	getBaseStatCap,
	getEffectiveStats,
	getLevelStatPoints,
	getTotalAvailableStatPoints,
	pickCoreStats
} from '$lib/shared/stats';
import { getLevelFromXp } from '$lib/shared/xp/calculations';
import { getEquipmentBonuses } from '$lib/data/equipment';
import type { CreatureRaceType, CreatureClassType } from '$lib/types';
import { captureServerException } from '$lib/server/observability';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';
import { logger } from '$lib/utils/logger';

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

		const baseStats = pickCoreStats(statData ?? DEFAULT_BASE_STATS);

		const effectiveStats = getEffectiveStats(
			baseStats,
			userCreature.race as CreatureRaceType,
			userCreature.class as CreatureClassType,
			getEquipmentBonuses(equipment)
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
			...effectiveStats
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
