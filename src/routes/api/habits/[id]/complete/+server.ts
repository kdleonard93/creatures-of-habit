import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '$lib/server/db';
import {
	habit,
	habitCompletion,
	creature,
	habitStreak,
	habitFrequency,
	notification
} from '$lib/server/db/schema';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { calculateHabitXp, getLevelFromXp } from '$lib/shared/xp/calculations';
import { buildGoldEarnedEvent, calculateHabitGold } from '$lib/shared/economy';
import {
	computeStreakUpdate,
	getDateOnlyInTimeZone,
	isScheduledOn,
	parseCustomDays,
	type HabitFrequencyName,
	type HabitSchedule
} from '$lib/shared/streaks/schedule';
import { HabitServiceError } from '$lib/server/services/habitService';
import { logger } from '$lib/utils/logger';
import { formatSqliteTimestamp, parseSqliteUtcTimestamp } from '$lib/utils/date';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';
import { captureServerEvent, captureServerException } from '$lib/server/observability';

export const POST: RequestHandler = async (event) => {
	const session = await event.locals.auth();
	if (!session?.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	await rateLimit(event, RateLimitPresets.API, perUserKey('habits-complete'));

	const userId = session.user.id;
	const habitId = event.params.id;
	const timeZone = session.user.timezone ?? 'UTC';
	const today = getDateOnlyInTimeZone(new Date(), timeZone);

	try {
		// Atomic unit of work: read habit, verify schedule/eligibility, insert
		// completion (unique index on (habit_id, completed_at)), update streak & XP.
		const result = await db.transaction(
			async (tx) => {
				const [habitData] = await tx
					.select()
					.from(habit)
					.where(and(eq(habit.id, habitId), eq(habit.userId, userId)));

				if (!habitData) {
					throw new HabitServiceError('Habit not found', 'NOT_FOUND', 404);
				}
				if (habitData.isArchived) {
					throw new HabitServiceError('Archived habits cannot be completed', 'ARCHIVED', 400);
				}
				if (!habitData.isActive) {
					throw new HabitServiceError('Habit is not active', 'INACTIVE', 400);
				}

				const startDate = habitData.startDate.slice(0, 10);
				if (today < startDate) {
					throw new HabitServiceError('Habit has not started yet', 'NOT_STARTED', 400);
				}
				if (habitData.endDate && today > habitData.endDate.slice(0, 10)) {
					throw new HabitServiceError('Habit has ended', 'ENDED', 400);
				}

				const [frequency] = habitData.frequencyId
					? await tx
							.select()
							.from(habitFrequency)
							.where(eq(habitFrequency.id, habitData.frequencyId))
					: [];

				const schedule: HabitSchedule = {
					frequency: (frequency?.name as HabitFrequencyName) ?? 'daily',
					days: parseCustomDays(frequency?.days),
					startDate
				};

				if (!isScheduledOn(today, schedule)) {
					throw new HabitServiceError('Habit is not scheduled for today', 'NOT_SCHEDULED', 400);
				}

				const [existingStreak] = await tx
					.select()
					.from(habitStreak)
					.where(eq(habitStreak.habitId, habitData.id));

				const lastCompletedDate = existingStreak?.lastCompletedAt?.slice(0, 10) ?? null;
				const nextStreak = computeStreakUpdate({
					schedule,
					today,
					lastCompletedDate,
					state: {
						currentStreak: existingStreak?.currentStreak ?? 0,
						longestStreak: existingStreak?.longestStreak ?? 0
					}
				});

				// Only award a streak bonus when the streak actually continues; a broken
				// streak resets to 1, so the prior streak for XP and Gold is 0. Completing an
				// earlier day after traveling west keeps the streak but earns no bonus.
				const isEarlierDay = lastCompletedDate !== null && lastCompletedDate > today;
				const effectivePriorStreak = isEarlierDay ? 0 : nextStreak.currentStreak - 1;
				const experienceEarned = calculateHabitXp(habitData.difficulty, effectivePriorStreak);
				const goldEarned = calculateHabitGold(habitData.difficulty, effectivePriorStreak);

				const [completion] = await tx
					.insert(habitCompletion)
					.values({
						habitId: habitData.id,
						userId,
						completedAt: today,
						experienceEarned,
						value: 100
					})
					.onConflictDoNothing()
					.returning();

				if (!completion) {
					throw new HabitServiceError('Habit already completed today', 'ALREADY_COMPLETED', 400);
				}

				if (existingStreak) {
					await tx
						.update(habitStreak)
						.set({
							currentStreak: nextStreak.currentStreak,
							longestStreak: nextStreak.longestStreak,
							// Never move backwards when the user has traveled west since completing.
							lastCompletedAt: isEarlierDay ? lastCompletedDate : today,
							updatedAt: formatSqliteTimestamp()
						})
						.where(eq(habitStreak.habitId, habitData.id));
				} else {
					await tx.insert(habitStreak).values({
						habitId: habitData.id,
						userId,
						currentStreak: nextStreak.currentStreak,
						longestStreak: nextStreak.longestStreak,
						lastCompletedAt: today
					});
				}

				const [currentCreature] = await tx
					.select()
					.from(creature)
					.where(eq(creature.userId, userId));

				if (!currentCreature) {
					throw new Error('Creature not found for user');
				}

				const previousLevel = currentCreature.level || 1;
				const newExperience = (currentCreature.experience || 0) + experienceEarned;
				const newLevel = getLevelFromXp(newExperience);

				const [updatedCreature] = await tx
					.update(creature)
					.set({
						experience: newExperience,
						level: newLevel,
						gold: sql`${creature.gold} + ${goldEarned}`
					})
					.where(eq(creature.id, currentCreature.id))
					.returning({ gold: creature.gold });

				const newGold = updatedCreature?.gold ?? (currentCreature.gold || 0) + goldEarned;

				return {
					habitDifficulty: habitData.difficulty,
					completion,
					experienceEarned,
					goldEarned,
					newGold,
					newLevel,
					previousLevel
				};
			},
			{ behavior: 'immediate' }
		);

		// Best-effort 24h nudge funnel attribution so analytics never block completion.
		try {
			const recentNudges = await db
				.select({
					id: notification.id,
					type: notification.type,
					habitId: notification.habitId,
					body: notification.body,
					createdAt: notification.createdAt
				})
				.from(notification)
				.where(
					and(
						eq(notification.userId, userId),
						inArray(notification.type, ['habit_nudge', 'habit_nudge_email'])
					)
				)
				.orderBy(desc(notification.createdAt))
				.limit(15);

			let matchedNudgeId: string | undefined;
			let hoursSinceNudge: number | undefined;
			for (const row of recentNudges) {
				const nudgeTime = parseSqliteUtcTimestamp(row.createdAt);
				if (!nudgeTime) continue;
				const diffHours = (Date.now() - nudgeTime.getTime()) / (1000 * 60 * 60);
				if (diffHours < 0 || diffHours > 24) continue;

				let matchesHabit = false;
				if (row.type === 'habit_nudge' && row.habitId === habitId) {
					matchesHabit = true;
				} else if (row.type === 'habit_nudge_email') {
					try {
						const meta = JSON.parse(row.body) as { status?: unknown; habitIds?: unknown };
						if (
							meta.status === 'sent' &&
							Array.isArray(meta.habitIds) &&
							meta.habitIds.includes(habitId)
						) {
							matchesHabit = true;
						}
					} catch {
						// Ignore non-JSON marker body.
					}
				}

				if (matchesHabit) {
					matchedNudgeId = row.id;
					hoursSinceNudge = Number(diffHours.toFixed(1));
					break;
				}
			}

			const nudgedWithin24h = Boolean(matchedNudgeId);
			captureServerEvent(
				'habit_completed',
				{
					habit_id: habitId,
					difficulty: result.habitDifficulty,
					experience_earned: result.experienceEarned,
					gold_earned: result.goldEarned,
					new_level: result.newLevel,
					leveled_up: result.newLevel > result.previousLevel,
					nudged_within_24h: nudgedWithin24h,
					...(nudgedWithin24h && matchedNudgeId
						? { nudge_id: matchedNudgeId, hours_since_nudge: hoursSinceNudge }
						: {})
				},
				userId
			);
			const goldEvent = buildGoldEarnedEvent({
				source: 'habit',
				amount: result.goldEarned,
				totalGold: result.newGold,
				difficulty: result.habitDifficulty,
				habitId
			});
			captureServerEvent(goldEvent.event, goldEvent.properties, userId);
		} catch (analyticsError) {
			logger.warn('Failed to capture habit completion analytics', {
				habitId,
				error: analyticsError instanceof Error ? analyticsError.message : String(analyticsError)
			});
		}

		return json({
			success: true,
			completion: result.completion,
			experienceEarned: result.experienceEarned,
			goldEarned: result.goldEarned,
			newGold: result.newGold,
			newLevel: result.newLevel,
			previousLevel: result.previousLevel,
			leveledUp: result.newLevel > result.previousLevel
		});
	} catch (error) {
		if (error instanceof HabitServiceError) {
			return json({ error: error.message }, { status: error.statusCode });
		}

		logger.error('Error completing habit', {
			error: error instanceof Error ? error.message : String(error),
			habitId,
			userId
		});
		captureServerException(error, { operation: 'habits.complete' });
		return json({ error: 'Failed to complete habit' }, { status: 500 });
	}
};
