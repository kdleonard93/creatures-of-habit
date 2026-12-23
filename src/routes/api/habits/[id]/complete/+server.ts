import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '$lib/server/db';
import {
	habit,
	habitCompletion,
	creature,
	habitStreak,
	habitFrequency,
	notification,
	user,
	userMilestone,
	userPreferences
} from '$lib/server/db/schema';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { calculateHabitXp, getLevelFromXp } from '$lib/shared/xp/calculations';
import {
	buildGoldEarnedEvent,
	calculateHabitGold,
	DAILY_REWARDED_HABIT_LIMIT,
	formatGold
} from '$lib/shared/economy';
import {
	buildMilestoneUnlockedEvent,
	getNewMilestonesForActiveDays
} from '$lib/shared/milestones';
import { resolveNotificationPreferences } from '$lib/shared/notifications';
import {
	computeStreakUpdate,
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
import { withUserWriteLock } from '$lib/server/db/userLock';
import {
	captureBossCompletionAnalytics,
	reconcileAndSettleBossEncounters,
	resolveBossOnCompletion
} from '$lib/server/services/bossService';
import { getUserToday } from '$lib/server/services/userDay';

export const POST: RequestHandler = async (event) => {
	const session = await event.locals.auth();
	if (!session?.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	await rateLimit(event, RateLimitPresets.API, perUserKey('habits-complete'));

	const userId = session.user.id;
	const habitId = event.params.id;

	try {
		// Atomic unit of work: read habit, verify schedule/eligibility, insert
		// completion (unique index on (habit_id, completed_at)), update streak & XP.
		const result = await withUserWriteLock(userId, () =>
			db.transaction(
			async (tx) => {
				const today = await getUserToday(tx, userId);
				const settled = await reconcileAndSettleBossEncounters(tx, userId, today);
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

				const [progress] = await tx
					.select({
						activeDays: user.activeDays,
						lastActiveDate: user.lastActiveDate,
						rewardDate: user.rewardDate,
						rewardedCompletions: user.rewardedCompletions
					})
					.from(user)
					.where(eq(user.id, userId));

				if (!progress) {
					throw new Error('User not found');
				}

				// A later local day resets the daily reward counter; same or earlier days
				// (after traveling west) keep the saved date and keep counting.
				const rewardDayResets = !progress.rewardDate || today > progress.rewardDate.slice(0, 10);
				const priorRewardedCompletions = rewardDayResets ? 0 : progress.rewardedCompletions;
				const rewardLimitReached = priorRewardedCompletions >= DAILY_REWARDED_HABIT_LIMIT;

				// Only award a streak bonus when the streak actually continues; a broken
				// streak resets to 1, so the prior streak for XP and Gold is 0. Completing an
				// earlier day after traveling west keeps the streak but earns no bonus.
				const isEarlierDay = lastCompletedDate !== null && lastCompletedDate > today;
				const effectivePriorStreak = isEarlierDay ? 0 : nextStreak.currentStreak - 1;
				const experienceEarned = rewardLimitReached
					? 0
					: calculateHabitXp(habitData.difficulty, effectivePriorStreak);
				const goldEarned = rewardLimitReached
					? 0
					: calculateHabitGold(habitData.difficulty, effectivePriorStreak);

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

				await tx
					.update(user)
					.set({
						rewardDate: rewardDayResets ? today : progress.rewardDate,
						rewardedCompletions: priorRewardedCompletions + 1
					})
					.where(eq(user.id, userId));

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

				// A later local day counts once; same or earlier days (after traveling west) do not.
				const isNewActiveDay =
					!progress.lastActiveDate || today > progress.lastActiveDate.slice(0, 10);
				let newActiveDays = progress.activeDays;
				const unlockedMilestones: ReturnType<typeof getNewMilestonesForActiveDays> = [];
				let milestoneGold = 0;

				if (isNewActiveDay) {
					newActiveDays = progress.activeDays + 1;
					await tx
						.update(user)
						.set({ activeDays: newActiveDays, lastActiveDate: today })
						.where(eq(user.id, userId));

					const ownedRows = await tx
						.select({ milestoneKey: userMilestone.milestoneKey })
						.from(userMilestone)
						.where(eq(userMilestone.userId, userId));
					const pending = getNewMilestonesForActiveDays(
						newActiveDays,
						ownedRows.map((row) => row.milestoneKey)
					);

					for (const milestone of pending) {
						const [inserted] = await tx
							.insert(userMilestone)
							.values({
								userId,
								milestoneKey: milestone.key,
								unlockedAt: formatSqliteTimestamp()
							})
							.onConflictDoNothing()
							.returning();
						if (inserted) {
							unlockedMilestones.push(milestone);
							milestoneGold += milestone.gold;
						}
					}

					if (unlockedMilestones.length > 0) {
						const [prefs] = await tx
							.select({ inAppNotifications: userPreferences.inAppNotifications })
							.from(userPreferences)
							.where(eq(userPreferences.userId, userId))
							.limit(1);
						const { inAppNotifications } = resolveNotificationPreferences(prefs);
						if (inAppNotifications) {
							const lines = unlockedMilestones
								.map((m) => `${m.name} (${m.days} active days): +${formatGold(m.gold)} Gold`)
								.join('; ');
							await tx.insert(notification).values({
								userId,
								type: 'achievement',
								title:
									unlockedMilestones.length === 1
										? `Milestone unlocked: ${unlockedMilestones[0].name}`
										: `${unlockedMilestones.length} milestones unlocked`,
								body:
									unlockedMilestones.length === 1
										? lines
										: `Earned ${formatGold(milestoneGold)} Gold: ${lines}`
							});
						}
					}
				}

				const bossOutcome = await resolveBossOnCompletion(tx, { userId, today, habitId: habitData.id, settled });

				const [currentCreature] = await tx
					.select()
					.from(creature)
					.where(eq(creature.userId, userId));

				if (!currentCreature) {
					throw new Error('Creature not found for user');
				}

				const previousLevel = currentCreature.level || 1;
				const habitXp = rewardLimitReached ? 0 : experienceEarned;
				const totalXpGained = habitXp + bossOutcome.xp;
				const newExperience = (currentCreature.experience || 0) + totalXpGained;
				const shouldUpdateExperience = totalXpGained > 0;
				const newLevel = shouldUpdateExperience ? getLevelFromXp(newExperience) : previousLevel;
				const totalGoldEarned = goldEarned + milestoneGold + bossOutcome.gold;

				const [updatedCreature] = await tx
					.update(creature)
					.set({
						...(shouldUpdateExperience ? { experience: newExperience, level: newLevel } : {}),
						gold: sql`${creature.gold} + ${totalGoldEarned}`
					})
					.where(eq(creature.id, currentCreature.id))
					.returning({ gold: creature.gold });

				const newGold =
					updatedCreature?.gold ?? (currentCreature.gold || 0) + totalGoldEarned;

				return {
					habitDifficulty: habitData.difficulty,
					completion,
					experienceEarned,
					goldEarned,
					rewardLimitReached,
					milestoneGoldEarned: milestoneGold,
					unlockedMilestones,
					activeDays: newActiveDays,
					bossOutcome,
					newGold,
					newLevel,
					previousLevel
				};
			},
			{ behavior: 'immediate' }
			)
		);

		captureBossCompletionAnalytics(userId, result.bossOutcome.ended, result.newGold);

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
					reward_limited: result.rewardLimitReached,
					new_level: result.newLevel,
					leveled_up: result.newLevel > result.previousLevel,
					nudged_within_24h: nudgedWithin24h,
					...(nudgedWithin24h && matchedNudgeId
						? { nudge_id: matchedNudgeId, hours_since_nudge: hoursSinceNudge }
						: {})
				},
				userId
			);
			if (result.goldEarned > 0) {
				const goldEvent = buildGoldEarnedEvent({
					source: 'habit',
					amount: result.goldEarned,
					totalGold: result.newGold,
					difficulty: result.habitDifficulty,
					habitId
				});
				captureServerEvent(goldEvent.event, goldEvent.properties, userId);
			}

			for (const milestone of result.unlockedMilestones) {
				const milestoneEvent = buildMilestoneUnlockedEvent(milestone);
				captureServerEvent(milestoneEvent.event, milestoneEvent.properties, userId);
			}
			if (result.milestoneGoldEarned > 0) {
				const milestoneGoldEvent = buildGoldEarnedEvent({
					source: 'milestone',
					amount: result.milestoneGoldEarned,
					totalGold: result.newGold
				});
				captureServerEvent(milestoneGoldEvent.event, milestoneGoldEvent.properties, userId);
			}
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
			rewardLimitReached: result.rewardLimitReached,
			milestoneGoldEarned: result.milestoneGoldEarned,
			unlockedMilestones: result.unlockedMilestones,
			activeDays: result.activeDays,
			boss: result.bossOutcome.boss,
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
