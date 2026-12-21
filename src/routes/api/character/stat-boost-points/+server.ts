import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '$lib/server/db';
import { creatureStats, creature, creatureEquipment } from '$lib/server/db/schema';
import { and, eq } from 'drizzle-orm';
import { getEffectiveStats } from '$lib/server/xp';
import {
	getAvailableLevelPoints,
	getBaseStatCap,
	getLevelStatPoints,
	getTotalAvailableStatPoints
} from '$lib/shared/stats';
import { equipmentDefinitions } from '$lib/data/equipment';
import type { CreatureRaceType, CreatureClassType, CreatureStats } from '$lib/types';
import { captureServerException } from '$lib/server/observability';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';

export const GET: RequestHandler = async (event) => {
    const session = await event.locals.auth();
    if (!session?.user) {
        return json({ error: 'Unauthorized' }, { status: 401 });
    }

    await rateLimit(event, RateLimitPresets.API, perUserKey('stat-boost-points'));

    try {

        // Get user's creature
        const userCreature = await db
            .select()
            .from(creature)
            .where(eq(creature.userId, session.user.id))
            .limit(1);

        if (userCreature.length === 0) {
            return json({ error: 'User creature not found' }, { status: 404 });
        }

        // Get or create creature stats
        let stats = await db
            .select()
            .from(creatureStats)
            .where(eq(creatureStats.creatureId, userCreature[0].id))
            .limit(1);
        
        // Get equipped creature equipment only so unequipped inventory never inflates stats.
        const equipment = await db
            .select()
            .from(creatureEquipment)
            .where(
                and(
                    eq(creatureEquipment.creatureId, userCreature[0].id),
                    eq(creatureEquipment.equipped, 1)
                )
            );

        if (stats.length === 0) {
            // Create default stats for existing users
            const [newStats] = await db
                .insert(creatureStats)
                .values({
                    creatureId: userCreature[0].id,
                    strength: 10,
                    dexterity: 10,
                    constitution: 10,
                    intelligence: 10,
                    wisdom: 10,
                    charisma: 10,
                    statBoostPoints: 0
                })
                .returning();
            stats = [newStats];
        }

        const statData = stats[0];
        const baseStats: CreatureStats = {
            strength: statData.strength,
            dexterity: statData.dexterity,
            constitution: statData.constitution,
            intelligence: statData.intelligence,
            wisdom: statData.wisdom,
            charisma: statData.charisma
        };

        // Map equipment to include bonuses
        const equipmentWithBonuses = equipment.map(item => ({
            slot: item.slot,
            bonuses: equipmentDefinitions[item.itemId]?.bonuses
        }));

        // Calculate effective stats with all bonuses
        const effectiveStats = getEffectiveStats(
            baseStats,
            userCreature[0].race as CreatureRaceType,
            userCreature[0].class as CreatureClassType,
            equipmentWithBonuses
        );

        const level = (userCreature[0].level as number) || 1;
        const statBoostPoints = statData.statBoostPoints || 0;
        const levelStatPointsSpent = statData.levelStatPointsSpent || 0;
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
            // Base (pre-bonus) stats are returned so the UI can show progress toward
            // the level-scaled base cap. Top-level fields stay effective (race, class,
            // and equipped gear applied) for display and quest stat checks.
            baseStats,
            strength: effectiveStats.strength,
            dexterity: effectiveStats.dexterity,
            constitution: effectiveStats.constitution,
            intelligence: effectiveStats.intelligence,
            wisdom: effectiveStats.wisdom,
            charisma: effectiveStats.charisma
        });
    } catch (error) {
        console.error('Error getting stat boost points:', error);
        captureServerException(error, { operation: 'character.stat_boost_points' });
        return json({ error: 'Internal server error' }, { status: 500 });
    }
};
