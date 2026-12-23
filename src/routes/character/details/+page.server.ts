import { error, isHttpError, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { db } from '$lib/server/db';
import {
	creature,
	creatureStats,
	creatureEquipment,
	user,
	userMilestone
} from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
import { captureServerException } from '$lib/server/observability';
import { logger } from '$lib/utils/logger';
import { DEFAULT_BASE_STATS } from '$lib/shared/stats';

export const load = (async ({ locals }) => {
	const session = await locals.auth();

	if (!session?.user) {
		throw redirect(302, '/login');
	}

	try {
		const [userCreature] = await db
			.select()
			.from(creature)
			.where(eq(creature.userId, session.user.id))
			.limit(1);

		if (!userCreature) {
			throw error(404, 'Character not found');
		}

		const [statsRows, ownedEquipment, userRows, unlockedMilestones] = await Promise.all([
			db
				.select()
				.from(creatureStats)
				.where(eq(creatureStats.creatureId, userCreature.id))
				.limit(1),
			db
				.select()
				.from(creatureEquipment)
				.where(eq(creatureEquipment.creatureId, userCreature.id)),
			db
				.select({ activeDays: user.activeDays })
				.from(user)
				.where(eq(user.id, session.user.id))
				.limit(1),
			db
				.select()
				.from(userMilestone)
				.where(eq(userMilestone.userId, session.user.id))
		]);

		const equipment = ownedEquipment.filter((row) => row.equipped === 1);

		return {
			creature: userCreature,
			stats: statsRows[0] ?? {
				...DEFAULT_BASE_STATS,
				statBoostPoints: 0,
				levelStatPointsSpent: 0
			},
			equipment,
			inventoryCount: ownedEquipment.length,
			activeDays: userRows[0]?.activeDays ?? 0,
			unlockedMilestones
		};
	} catch (e) {
		if (isHttpError(e)) {
			throw e;
		}
		logger.error('Error loading character data', {
			userId: session.user.id,
			error: e instanceof Error ? e.message : String(e)
		});
		captureServerException(e, { operation: 'character.details' });
		throw error(500, 'Error loading character data');
	}
}) satisfies PageServerLoad;
