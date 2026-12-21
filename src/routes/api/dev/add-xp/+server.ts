import { json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { db } from '$lib/server/db';
import { creature, creatureStats } from '$lib/server/db/schema';
import { requireDevUser } from '$lib/server/devGuard';
import { getLevelFromXp } from '$lib/server/xp';
import { STAT_BOOST_POINT_CAP } from '$lib/shared/stats';
import { logger } from '$lib/utils/logger';

const addXpSchema = z
	.object({
		amount: z.number().int().min(-10000).max(100000).default(0),
		boostPoints: z.number().int().min(-STAT_BOOST_POINT_CAP).max(STAT_BOOST_POINT_CAP).default(0)
	})
	.refine((data) => data.amount !== 0 || data.boostPoints !== 0, {
		message: 'Provide a non-zero XP amount or boostPoints delta'
	});

export const POST: RequestHandler = async (event) => {
	const guard = await requireDevUser(event);
	if (!guard.ok) return guard.response;

	let rawBody: unknown;
	try {
		rawBody = await event.request.json();
	} catch {
		return json({ error: 'Invalid JSON body' }, { status: 400 });
	}

	const parsed = addXpSchema.safeParse(rawBody);
	if (!parsed.success) {
		return json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 });
	}

	try {
		const outcome = await db.transaction(async (tx) => {
			const [userCreature] = await tx
				.select()
				.from(creature)
				.where(eq(creature.userId, guard.user.id))
				.limit(1);

			if (!userCreature) {
				return null;
			}

			const previousExperience = userCreature.experience;
			const previousLevel = userCreature.level ?? getLevelFromXp(previousExperience);
			const nextExperience = Math.max(0, previousExperience + parsed.data.amount);
			const nextLevel = getLevelFromXp(nextExperience);

			if (parsed.data.amount !== 0) {
				await tx
					.update(creature)
					.set({
						experience: nextExperience,
						level: nextLevel
					})
					.where(eq(creature.id, userCreature.id));
			}

			let nextBoostPoints: number | null = null;
			if (parsed.data.boostPoints !== 0) {
				const [statsRow] = await tx
					.select()
					.from(creatureStats)
					.where(eq(creatureStats.creatureId, userCreature.id))
					.limit(1);

				if (statsRow) {
					nextBoostPoints = Math.max(
						0,
						Math.min(STAT_BOOST_POINT_CAP, statsRow.statBoostPoints + parsed.data.boostPoints)
					);
					await tx
						.update(creatureStats)
						.set({ statBoostPoints: nextBoostPoints })
						.where(eq(creatureStats.id, statsRow.id));
				}
			}

			return {
				previousExperience,
				experience: nextExperience,
				previousLevel,
				level: nextLevel,
				statBoostPoints: nextBoostPoints
			};
		});

		if (!outcome) {
			return json({ error: 'No creature found for current user' }, { status: 404 });
		}

		const parts: string[] = [];
		if (parsed.data.amount !== 0) {
			const sign = parsed.data.amount > 0 ? '+' : '';
			const levelNote =
				outcome.level !== outcome.previousLevel
					? ` (Lvl ${outcome.previousLevel} -> Lvl ${outcome.level})`
					: ` (Lvl ${outcome.level})`;
			parts.push(`${sign}${parsed.data.amount} XP${levelNote}`);
		}
		if (parsed.data.boostPoints !== 0 && outcome.statBoostPoints !== null) {
			const sign = parsed.data.boostPoints > 0 ? '+' : '';
			parts.push(`${sign}${parsed.data.boostPoints} Boost Pt (total ${outcome.statBoostPoints})`);
		}

		return json({
			ok: true,
			...outcome,
			message: parts.join(', ')
		});
	} catch (error) {
		logger.error('Dev add-xp failed', {
			error: error instanceof Error ? error.message : String(error)
		});
		return json({ error: 'Failed to update creature progression' }, { status: 500 });
	}
};
