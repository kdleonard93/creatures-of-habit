import { json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { db } from '$lib/server/db';
import { creature, creatureStats } from '$lib/server/db/schema';
import { requireDevUser } from '$lib/server/devGuard';
import { getLevelFromXp } from '$lib/shared/xp/calculations';
import { STAT_BOOST_POINT_CAP } from '$lib/shared/stats';
import { logger } from '$lib/utils/logger';

const addXpSchema = z
	.object({
		amount: z.number().int().min(-10000).max(100000).default(0),
		boostPoints: z.number().int().min(-STAT_BOOST_POINT_CAP).max(STAT_BOOST_POINT_CAP).default(0),
		gold: z.number().int().min(-100000).max(100000).default(0)
	})
	.refine((data) => data.amount !== 0 || data.boostPoints !== 0 || data.gold !== 0, {
		message: 'Provide a non-zero XP amount, boostPoints, or gold delta'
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
			const previousGold = userCreature.gold ?? 0;
			const nextGold = Math.max(0, previousGold + parsed.data.gold);

			if (parsed.data.amount !== 0 || parsed.data.gold !== 0) {
				await tx
					.update(creature)
					.set({
						...(parsed.data.amount !== 0
							? { experience: nextExperience, level: nextLevel }
							: {}),
						...(parsed.data.gold !== 0 ? { gold: nextGold } : {})
					})
					.where(eq(creature.id, userCreature.id));
			}

			let previousBoostPoints: number | null = null;
			let nextBoostPoints: number | null = null;
			if (parsed.data.boostPoints !== 0) {
				const [statsRow] = await tx
					.select()
					.from(creatureStats)
					.where(eq(creatureStats.creatureId, userCreature.id))
					.limit(1);

				if (statsRow) {
					previousBoostPoints = statsRow.statBoostPoints;
					nextBoostPoints = Math.max(
						0,
						Math.min(STAT_BOOST_POINT_CAP, previousBoostPoints + parsed.data.boostPoints)
					);
					await tx
						.update(creatureStats)
						.set({ statBoostPoints: nextBoostPoints })
						.where(eq(creatureStats.id, statsRow.id));
				} else {
					// Match /api/character/stat-boost-points: lazily initialize missing stats rows for existing users.
					previousBoostPoints = 0;
					nextBoostPoints = Math.max(0, Math.min(STAT_BOOST_POINT_CAP, parsed.data.boostPoints));
					await tx.insert(creatureStats).values({
						creatureId: userCreature.id,
						strength: 10,
						dexterity: 10,
						constitution: 10,
						intelligence: 10,
						wisdom: 10,
						charisma: 10,
						statBoostPoints: nextBoostPoints
					});
				}
			}

			return {
				previousExperience,
				experience: nextExperience,
				previousLevel,
				level: nextLevel,
				previousGold,
				gold: nextGold,
				previousBoostPoints,
				statBoostPoints: nextBoostPoints
			};
		});

		if (!outcome) {
			return json({ error: 'No creature found for current user' }, { status: 404 });
		}

		const parts: string[] = [];
		if (parsed.data.amount !== 0) {
			const appliedXp = outcome.experience - outcome.previousExperience;
			if (appliedXp === 0) {
				parts.push(`XP unchanged at ${outcome.experience} (Lvl ${outcome.level})`);
			} else {
				const sign = appliedXp > 0 ? '+' : '';
				const levelNote =
					outcome.level !== outcome.previousLevel
						? ` (Lvl ${outcome.previousLevel} -> Lvl ${outcome.level})`
						: ` (Lvl ${outcome.level})`;
				parts.push(`${sign}${appliedXp} XP${levelNote}`);
			}
		}
		if (
			parsed.data.boostPoints !== 0 &&
			outcome.statBoostPoints !== null &&
			outcome.previousBoostPoints !== null
		) {
			const appliedBoost = outcome.statBoostPoints - outcome.previousBoostPoints;
			if (appliedBoost === 0) {
				parts.push(`Boost Pts unchanged (total ${outcome.statBoostPoints}/${STAT_BOOST_POINT_CAP})`);
			} else {
				const sign = appliedBoost > 0 ? '+' : '';
				parts.push(`${sign}${appliedBoost} Boost Pt (total ${outcome.statBoostPoints})`);
			}
		}

		if (parsed.data.gold !== 0) {
			const appliedGold = outcome.gold - outcome.previousGold;
			if (appliedGold === 0) {
				parts.push(`Gold unchanged (${outcome.gold}g)`);
			} else {
				const sign = appliedGold > 0 ? '+' : '';
				parts.push(`${sign}${appliedGold} Gold (total ${outcome.gold}g)`);
			}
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
