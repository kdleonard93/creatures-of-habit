import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { eq } from 'drizzle-orm';

const envState = vi.hoisted(() => ({ dev: false }));
vi.mock('$app/environment', () => ({
	get dev() {
		return envState.dev;
	},
	building: false
}));

// Keep tests offline and isolated from PostHog/Resend/AI calls.
vi.mock('$lib/server/observability', () => ({
	captureServerEvent: vi.fn(),
	captureServerException: vi.fn()
}));

import { POST as postResetQuest } from '../../routes/api/dev/reset-quest/+server';
import { POST as postTriggerNudges } from '../../routes/api/dev/trigger-nudges/+server';
import { POST as postAddXp } from '../../routes/api/dev/add-xp/+server';
import { POST as postSimulateMissedDay } from '../../routes/api/dev/simulate-missed-day/+server';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedCreature, seedHabit, seedUser } from '../db/fixtures';
import { createRequestEvent } from '../helpers/requestEvent';
import {
	creature,
	creatureStats,
	dailyHabitTracker,
	habit,
	habitCompletion,
	habitFrequency,
	habitStreak,
	notification,
	questInstances,
	questTemplates
} from '$lib/server/db/schema';
import { addDays, getDateOnlyInTimeZone, getWeekday } from '$lib/shared/streaks/schedule';
import { getLevelFromXp } from '$lib/shared/xp/calculations';
import { getStaleHabitsForUser } from '$lib/server/services/staleHabitService';

describe('/api/dev/* endpoints (real handlers + real migrated DB)', () => {
	let testDb: TestDb;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
		envState.dev = false;
	});

	afterEach(() => {
		testDb.close();
		vi.restoreAllMocks();
	});

	it('returns 404 on every /api/dev/* endpoint when dev is false', async () => {
		envState.dev = false;
		const user = await seedUser(testDb.db, { emailVerified: true });

		const responses = await Promise.all([
			postResetQuest(
				createRequestEvent({ method: 'POST', url: '/api/dev/reset-quest', user })
			),
			postTriggerNudges(
				createRequestEvent({
					method: 'POST',
					url: '/api/dev/trigger-nudges',
					user,
					body: { force: false }
				})
			),
			postAddXp(
				createRequestEvent({
					method: 'POST',
					url: '/api/dev/add-xp',
					user,
					body: { amount: 100 }
				})
			),
			postSimulateMissedDay(
				createRequestEvent({
					method: 'POST',
					url: '/api/dev/simulate-missed-day',
					user,
					body: { days: 2 }
				})
			)
		]);

		for (const res of responses) {
			expect(res.status).toBe(404);
		}
	});

	it('returns 401 when unauthenticated and 403 when email is unverified in dev mode', async () => {
		envState.dev = true;

		const unauth = await postAddXp(
			createRequestEvent({
				method: 'POST',
				url: '/api/dev/add-xp',
				user: null,
				body: { amount: 50 }
			})
		);
		expect(unauth.status).toBe(401);

		const unverifiedUser = await seedUser(testDb.db, { emailVerified: false });
		const unverified = await postAddXp(
			createRequestEvent({
				method: 'POST',
				url: '/api/dev/add-xp',
				user: unverifiedUser,
				body: { amount: 50 }
			})
		);
		expect(unverified.status).toBe(403);
	});

	describe('POST /api/dev/add-xp', () => {
		it('updates creature XP, recalculates level, and adjusts stat boost points with bounds', async () => {
			envState.dev = true;
			const user = await seedUser(testDb.db, { emailVerified: true });
			const seededCreature = await seedCreature(testDb.db, user.id, {
				experience: 10,
				level: 1
			});
			await testDb.db.insert(creatureStats).values({
				creatureId: seededCreature.id,
				statBoostPoints: 0
			});

			const res = await postAddXp(
				createRequestEvent({
					method: 'POST',
					url: '/api/dev/add-xp',
					user,
					body: { amount: 250, boostPoints: 3 }
				})
			);
			expect(res.status).toBe(200);
			const payload = await res.json();
			expect(payload.experience).toBe(260);
			expect(payload.level).toBe(getLevelFromXp(260));
			expect(payload.statBoostPoints).toBe(3);

			const [updatedCreature] = await testDb.db
				.select()
				.from(creature)
				.where(eq(creature.id, seededCreature.id));
			expect(updatedCreature.experience).toBe(260);
			expect(updatedCreature.level).toBe(getLevelFromXp(260));

			const [updatedStats] = await testDb.db
				.select()
				.from(creatureStats)
				.where(eq(creatureStats.creatureId, seededCreature.id));
			expect(updatedStats.statBoostPoints).toBe(3);

			// Clamps negative XP at 0 and boostPoints at 20.
			const clampRes = await postAddXp(
				createRequestEvent({
					method: 'POST',
					url: '/api/dev/add-xp',
					user,
					body: { amount: -5000, boostPoints: 20 }
				})
			);
			expect(clampRes.status).toBe(200);
			const clamped = await clampRes.json();
			expect(clamped.experience).toBe(0);
			expect(clamped.level).toBe(1);
			expect(clamped.statBoostPoints).toBe(20);
		});

		it('rejects empty or zero delta payloads with 400', async () => {
			envState.dev = true;
			const user = await seedUser(testDb.db, { emailVerified: true });
			await seedCreature(testDb.db, user.id);

			const res = await postAddXp(
				createRequestEvent({
					method: 'POST',
					url: '/api/dev/add-xp',
					user,
					body: { amount: 0, boostPoints: 0 }
				})
			);
			expect(res.status).toBe(400);
		});
	});

	describe('POST /api/dev/reset-quest', () => {
		it('resets only the signed-in user quest for today', async () => {
			envState.dev = true;
			const userA = await seedUser(testDb.db, {
				email: 'usera@example.com',
				username: 'usera',
				emailVerified: true
			});
			const userB = await seedUser(testDb.db, {
				email: 'userb@example.com',
				username: 'userb',
				emailVerified: true
			});
			const today = getDateOnlyInTimeZone(new Date(), 'UTC');

			const [template] = await testDb.db
				.insert(questTemplates)
				.values({ title: 'Forest Trial', description: 'D', setting: 'forest', difficulty: 'easy' })
				.returning();

			await testDb.db.insert(questInstances).values([
				{
					userId: userA.id,
					templateId: template.id,
					questDate: today,
					title: 'A Quest',
					description: 'D',
					narrative: 'N',
					status: 'completed'
				},
				{
					userId: userB.id,
					templateId: template.id,
					questDate: today,
					title: 'B Quest',
					description: 'D',
					narrative: 'N',
					status: 'active'
				}
			]);

			const res = await postResetQuest(
				createRequestEvent({ method: 'POST', url: '/api/dev/reset-quest', user: userA })
			);
			expect(res.status).toBe(200);
			const body = await res.json();
			expect(body.reset).toBe(true);

			const remaining = await testDb.db.select().from(questInstances);
			expect(remaining).toHaveLength(1);
			expect(remaining[0].userId).toBe(userB.id);

			// Calling again when no quest exists returns 200 with reset: false.
			const second = await postResetQuest(
				createRequestEvent({ method: 'POST', url: '/api/dev/reset-quest', user: userA })
			);
			expect(second.status).toBe(200);
			expect((await second.json()).reset).toBe(false);
		});
	});

	describe('POST /api/dev/simulate-missed-day', () => {
		it('shifts completions, streaks, trackers, and startDate without unique collisions and makes habit stale', async () => {
			envState.dev = true;
			const user = await seedUser(testDb.db, {
				email: 'primary@example.com',
				username: 'primaryuser',
				emailVerified: true,
				timezone: 'UTC'
			});
			const otherUser = await seedUser(testDb.db, {
				email: 'other@example.com',
				username: 'otheruser',
				emailVerified: true,
				timezone: 'UTC'
			});
			const today = getDateOnlyInTimeZone(new Date(), 'UTC');
			const yesterday = addDays(today, -1);

			const dailyHabit = await seedHabit(testDb.db, user.id, {
				title: 'Morning Stretch',
				startDate: yesterday
			});
			const otherHabit = await seedHabit(testDb.db, otherUser.id, {
				title: 'Other User Habit',
				startDate: today
			});

			// Seed weekly habit to verify weekday preservation.
			const [weeklyFreq] = await testDb.db
				.insert(habitFrequency)
				.values({ name: 'weekly' })
				.returning();
			const weeklyHabit = await seedHabit(testDb.db, user.id, {
				title: 'Weekly Review',
				startDate: today,
				frequencyId: weeklyFreq.id
			});
			const originalWeeklyWeekday = getWeekday(today);

			// Consecutive completions (yesterday + today) test collision-free ascending shift.
			await testDb.db.insert(habitCompletion).values([
				{
					habitId: dailyHabit.id,
					userId: user.id,
					completedAt: yesterday,
					value: 100,
					experienceEarned: 20
				},
				{
					habitId: dailyHabit.id,
					userId: user.id,
					completedAt: today,
					value: 100,
					experienceEarned: 20
				}
			]);
			await testDb.db.insert(habitStreak).values({
				habitId: dailyHabit.id,
				userId: user.id,
				currentStreak: 2,
				longestStreak: 2,
				lastCompletedAt: today
			});
			await testDb.db.insert(dailyHabitTracker).values([
				{ userId: user.id, habitId: dailyHabit.id, date: yesterday, completed: true },
				{ userId: user.id, habitId: dailyHabit.id, date: today, completed: true }
			]);

			const res = await postSimulateMissedDay(
				createRequestEvent({
					method: 'POST',
					url: '/api/dev/simulate-missed-day',
					user,
					body: { days: 2 }
				})
			);
			expect(res.status).toBe(200);
			const payload = await res.json();
			expect(payload.habitsUpdated).toBe(2);
			expect(payload.completionsShifted).toBe(2);

			// Verify shifted completion dates.
			const completions = await testDb.db
				.select()
				.from(habitCompletion)
				.where(eq(habitCompletion.habitId, dailyHabit.id));
			expect(completions.map((c) => c.completedAt).sort()).toEqual([
				addDays(yesterday, -2),
				addDays(today, -2)
			]);

			// Verify streak lastCompletedAt shifted.
			const [streak] = await testDb.db
				.select()
				.from(habitStreak)
				.where(eq(habitStreak.habitId, dailyHabit.id));
			expect(streak.lastCompletedAt).toBe(addDays(today, -2));

			// Verify weekly habit preserved its weekday.
			const [shiftedWeekly] = await testDb.db
				.select()
				.from(habit)
				.where(eq(habit.id, weeklyHabit.id));
			expect(getWeekday(shiftedWeekly.startDate)).toBe(originalWeeklyWeekday);

			// Verify other user's habit was untouched.
			const [untouchedOther] = await testDb.db
				.select()
				.from(habit)
				.where(eq(habit.id, otherHabit.id));
			expect(untouchedOther.startDate).toBe(today);

			// Verify dailyHabit is now genuinely stale (yesterday was missed).
			const stale = await getStaleHabitsForUser(user.id, { timeZone: 'UTC' });
			expect(stale.some((item) => item.habitId === dailyHabit.id)).toBe(true);
		});
	});

	describe('POST /api/dev/trigger-nudges', () => {
		it('runs nudges only for the signed-in user and supports force re-delivery', async () => {
			envState.dev = true;
			// Ensure fallback path (no live OpenRouter key needed in tests).
			vi.stubEnv('OPENROUTER_API_KEY', '');

			const userA = await seedUser(testDb.db, {
				email: 'nudgea@example.com',
				username: 'nudgea',
				emailVerified: true,
				timezone: 'UTC'
			});
			const userB = await seedUser(testDb.db, {
				email: 'nudgeb@example.com',
				username: 'nudgeb',
				emailVerified: true,
				timezone: 'UTC'
			});
			await seedCreature(testDb.db, userA.id);
			await seedCreature(testDb.db, userB.id);

			const threeDaysAgo = addDays(getDateOnlyInTimeZone(new Date(), 'UTC'), -3);
			await seedHabit(testDb.db, userA.id, { title: 'Drink Water', startDate: threeDaysAgo });
			await seedHabit(testDb.db, userB.id, { title: 'Other Stale Habit', startDate: threeDaysAgo });

			// First run: nudges only userA.
			const firstRes = await postTriggerNudges(
				createRequestEvent({
					method: 'POST',
					url: '/api/dev/trigger-nudges',
					user: userA,
					body: { force: false }
				})
			);
			expect(firstRes.status).toBe(200);
			const firstBody = await firstRes.json();
			expect(firstBody.summary.usersEvaluated).toBe(1);
			expect(firstBody.summary.notificationsCreated).toBe(1);

			const allNotifs = await testDb.db.select().from(notification);
			expect(allNotifs).toHaveLength(1);
			expect(allNotifs[0].userId).toBe(userA.id);

			// Second run without force: deduped (0 created).
			const dedupedRes = await postTriggerNudges(
				createRequestEvent({
					method: 'POST',
					url: '/api/dev/trigger-nudges',
					user: userA,
					body: { force: false }
				})
			);
			expect(dedupedRes.status).toBe(200);
			expect((await dedupedRes.json()).summary.notificationsCreated).toBe(0);

			// Third run with force: true clears today's dedupe and re-delivers.
			const forcedRes = await postTriggerNudges(
				createRequestEvent({
					method: 'POST',
					url: '/api/dev/trigger-nudges',
					user: userA,
					body: { force: true }
				})
			);
			expect(forcedRes.status).toBe(200);
			expect((await forcedRes.json()).summary.notificationsCreated).toBe(1);
		});
	});
});
