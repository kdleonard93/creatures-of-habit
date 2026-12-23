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
	bossEncounter,
	bossEncounterDay,
	creature,
	creatureStats,
	habit,
	habitCompletion,
	habitFrequency,
	habitStreak,
	notification,
	questInstances,
	questTemplates,
	user,
	userPreferences
} from '$lib/server/db/schema';
import {
	addDays,
	getDateOnlyInTimeZone,
	getEffectiveCurrentStreak,
	getWeekday
} from '$lib/shared/streaks/schedule';
import { getBossWeekStart } from '$lib/shared/boss';
import { getBossOverview } from '$lib/server/services/bossService';
import { getLevelFromXp } from '$lib/shared/xp/calculations';
import { getStaleHabitsForUser } from '$lib/server/services/staleHabitService';
import { ResendEmailProvider } from '$lib/server/services/email/ResendEmailProvider';

describe('/api/dev/* endpoints (real handlers + real migrated DB)', () => {
	let testDb: TestDb;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
		envState.dev = false;
	});

	afterEach(() => {
		vi.useRealTimers();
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

			// Clamps negative XP at 0 and boostPoints at 20, reporting actual applied deltas.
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
			expect(clamped.message).toContain('-260 XP');
			expect(clamped.message).toContain('+17 Boost Pt');

			// Requesting more when already clamped reports unchanged rather than the requested delta.
			const unchangedRes = await postAddXp(
				createRequestEvent({
					method: 'POST',
					url: '/api/dev/add-xp',
					user,
					body: { amount: -50, boostPoints: 1 }
				})
			);
			expect(unchangedRes.status).toBe(200);
			const unchanged = await unchangedRes.json();
			expect(unchanged.message).toContain('XP unchanged at 0');
			expect(unchanged.message).toContain('Boost Pts unchanged (total 20/20)');
		});

		it('adds and clamps Gold deltas via /api/dev/add-xp', async () => {
			envState.dev = true;
			const user = await seedUser(testDb.db, { emailVerified: true });
			const seededCreature = await seedCreature(testDb.db, user.id, { gold: 25 });

			const addRes = await postAddXp(
				createRequestEvent({
					method: 'POST',
					url: '/api/dev/add-xp',
					user,
					body: { gold: 250 }
				})
			);
			expect(addRes.status).toBe(200);
			const added = await addRes.json();
			expect(added.gold).toBe(275);
			expect(added.message).toContain('+250 Gold');

			const clampRes = await postAddXp(
				createRequestEvent({
					method: 'POST',
					url: '/api/dev/add-xp',
					user,
					body: { gold: -1000 }
				})
			);
			expect(clampRes.status).toBe(200);
			const clamped = await clampRes.json();
			expect(clamped.gold).toBe(0);

			const [dbCreature] = await testDb.db
				.select()
				.from(creature)
				.where(eq(creature.id, seededCreature.id));
			expect(dbCreature.gold).toBe(0);
		});

		it('lazily initializes missing creatureStats when adding boost points', async () => {
			envState.dev = true;
			const user = await seedUser(testDb.db, { emailVerified: true });
			const seededCreature = await seedCreature(testDb.db, user.id);

			const res = await postAddXp(
				createRequestEvent({
					method: 'POST',
					url: '/api/dev/add-xp',
					user,
					body: { boostPoints: 2 }
				})
			);
			expect(res.status).toBe(200);
			const payload = await res.json();
			expect(payload.statBoostPoints).toBe(2);
			expect(payload.message).toBe('+2 Boost Pt (total 2)');

			const [createdStats] = await testDb.db
				.select()
				.from(creatureStats)
				.where(eq(creatureStats.creatureId, seededCreature.id));
			expect(createdStats).toBeDefined();
			expect(createdStats.statBoostPoints).toBe(2);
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

			// Verify shifted completion dates and startDate alignment (completions never predate startDate).
			const [shiftedDaily] = await testDb.db
				.select()
				.from(habit)
				.where(eq(habit.id, dailyHabit.id));
			const completions = await testDb.db
				.select()
				.from(habitCompletion)
				.where(eq(habitCompletion.habitId, dailyHabit.id));
			expect(completions.map((c) => c.completedAt).sort()).toEqual([
				addDays(yesterday, -2),
				addDays(today, -2)
			]);
			expect(shiftedDaily.startDate <= addDays(yesterday, -2)).toBe(true);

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

		it('keeps weekly and custom habit completions and streaks schedule-aligned on Next Day (-1)', async () => {
			envState.dev = true;
			const user = await seedUser(testDb.db, {
				email: 'sched@example.com',
				username: 'scheduser',
				emailVerified: true,
				timezone: 'UTC'
			});
			const today = getDateOnlyInTimeZone(new Date(), 'UTC');
			const todayWeekday = getWeekday(today);
			const altWeekday = (todayWeekday + 3) % 7;

			const [weeklyFreq] = await testDb.db
				.insert(habitFrequency)
				.values({ name: 'weekly' })
				.returning();
			const weeklyHabit = await seedHabit(testDb.db, user.id, {
				title: 'Weekly Sync',
				startDate: today,
				frequencyId: weeklyFreq.id
			});

			const [customFreq] = await testDb.db
				.insert(habitFrequency)
				.values({ name: 'custom', days: JSON.stringify([todayWeekday, altWeekday]) })
				.returning();
			const customHabit = await seedHabit(testDb.db, user.id, {
				title: 'Twice Weekly Gym',
				startDate: today,
				frequencyId: customFreq.id
			});

			await testDb.db.insert(habitCompletion).values([
				{
					habitId: weeklyHabit.id,
					userId: user.id,
					completedAt: today,
					value: 100,
					experienceEarned: 20
				},
				{
					habitId: customHabit.id,
					userId: user.id,
					completedAt: today,
					value: 100,
					experienceEarned: 20
				}
			]);
			await testDb.db.insert(habitStreak).values([
				{
					habitId: weeklyHabit.id,
					userId: user.id,
					currentStreak: 3,
					longestStreak: 3,
					lastCompletedAt: today
				},
				{
					habitId: customHabit.id,
					userId: user.id,
					currentStreak: 4,
					longestStreak: 4,
					lastCompletedAt: today
				}
			]);

			const res = await postSimulateMissedDay(
				createRequestEvent({
					method: 'POST',
					url: '/api/dev/simulate-missed-day',
					user,
					body: { days: 1 }
				})
			);
			expect(res.status).toBe(200);

			// Weekly habit moved back 7 days -> still on same weekday, effective streak stays 3!
			const [weeklyCompletion] = await testDb.db
				.select()
				.from(habitCompletion)
				.where(eq(habitCompletion.habitId, weeklyHabit.id));
			expect(weeklyCompletion.completedAt).toBe(addDays(today, -7));

			const [weeklyStreak] = await testDb.db
				.select()
				.from(habitStreak)
				.where(eq(habitStreak.habitId, weeklyHabit.id));
			expect(weeklyStreak.lastCompletedAt).toBe(addDays(today, -7));
			expect(
				getEffectiveCurrentStreak(
					weeklyStreak.currentStreak,
					weeklyStreak.lastCompletedAt,
					{ frequency: 'weekly', startDate: addDays(today, -7) },
					today
				)
			).toBe(3);

			// Custom habit moved to its previous scheduled weekday -> effective streak stays 4!
			const [customStreak] = await testDb.db
				.select()
				.from(habitStreak)
				.where(eq(habitStreak.habitId, customHabit.id));
			expect([todayWeekday, altWeekday]).toContain(getWeekday(customStreak.lastCompletedAt!));
			expect(
				getEffectiveCurrentStreak(
					customStreak.currentStreak,
					customStreak.lastCompletedAt,
					{
						frequency: 'custom',
						days: [todayWeekday, altWeekday],
						startDate: customStreak.lastCompletedAt!
					},
					today
				)
			).toBe(4);
		});

		it('moves last_active_date and reward_date back by the same number of calendar days', async () => {
			envState.dev = true;
			const today = getDateOnlyInTimeZone(new Date(), 'UTC');
			const userRecord = await seedUser(testDb.db, {
				email: 'active-day@example.com',
				username: 'activeday',
				emailVerified: true,
				timezone: 'UTC',
				activeDays: 5,
				lastActiveDate: today,
				rewardDate: today,
				rewardedCompletions: 4
			});
			await seedCreature(testDb.db, userRecord.id);
			await seedHabit(testDb.db, userRecord.id, { startDate: addDays(today, -1) });

			const res = await postSimulateMissedDay(
				createRequestEvent({
					method: 'POST',
					url: '/api/dev/simulate-missed-day',
					user: userRecord,
					body: { days: 2 }
				})
			);
			expect(res.status).toBe(200);

			const [updated] = await testDb.db
				.select()
				.from(user)
				.where(eq(user.id, userRecord.id));
			expect(updated.lastActiveDate).toBe(addDays(today, -2));
			expect(updated.rewardDate).toBe(addDays(today, -2));
			expect(updated.rewardedCompletions).toBe(4);
			expect(updated.activeDays).toBe(5);
		});

		it('leaves last_active_date and reward_date alone when no habit could be shifted', async () => {
			envState.dev = true;
			const today = getDateOnlyInTimeZone(new Date(), 'UTC');
			const userRecord = await seedUser(testDb.db, {
				timezone: 'UTC',
				activeDays: 5,
				lastActiveDate: today,
				rewardDate: today,
				rewardedCompletions: 4
			});
			const [noDays] = await testDb.db
				.insert(habitFrequency)
				.values({ name: 'custom', days: '[]' })
				.returning();
			await seedHabit(testDb.db, userRecord.id, { frequencyId: noDays.id });

			const res = await postSimulateMissedDay(
				createRequestEvent({
					method: 'POST',
					url: '/api/dev/simulate-missed-day',
					user: userRecord,
					body: { days: 2 }
				})
			);
			expect(res.status).toBe(404);

			const [updated] = await testDb.db
				.select()
				.from(user)
				.where(eq(user.id, userRecord.id));
			expect(updated.lastActiveDate).toBe(today);
			expect(updated.rewardDate).toBe(today);
			expect(updated.rewardedCompletions).toBe(4);
		});

		it('moves the player boss fights and their days back by the same calendar days only when a habit was shifted', async () => {
			envState.dev = true;
			vi.useFakeTimers({ toFake: ['Date'] });
			vi.setSystemTime(new Date('2026-01-07T12:00:00Z'));
			const today = getDateOnlyInTimeZone(new Date(), 'UTC');
			const weekStart = getBossWeekStart(today);
			const userA = await seedUser(testDb.db, {
				email: 'boss-shift@example.com',
				username: 'bossshift',
				emailVerified: true,
				timezone: 'UTC'
			});
			const userB = await seedUser(testDb.db, {
				email: 'boss-other@example.com',
				username: 'bossother',
				emailVerified: true,
				timezone: 'UTC'
			});
			await seedHabit(testDb.db, userA.id, {
				title: 'Active habit',
				startDate: addDays(today, -1)
			});

			const baseEncounter = {
				weekStart,
				bossKey: 'ironhorn',
				storyIntro: 'Long enough intro text for the boss.',
				storyWin: 'Long enough win text.',
				storyLoss: 'Long enough loss text.',
				totalPlannedHits: 5,
				bossHealth: 350,
				bossHealthMax: 350,
				hearts: 3,
				heartsMax: 3,
				status: 'active' as const
			};
			const [encounterA] = await testDb.db
				.insert(bossEncounter)
				.values({ ...baseEncounter, userId: userA.id })
				.returning();
			const [encounterB] = await testDb.db
				.insert(bossEncounter)
				.values({ ...baseEncounter, userId: userB.id })
				.returning();
			await testDb.db.insert(bossEncounterDay).values([
				{
					encounterId: encounterA.id,
					day: today,
					plannedHabitIds: '[]',
					plannedHits: 1
				},
				{
					encounterId: encounterA.id,
					day: addDays(today, 1),
					plannedHabitIds: '[]',
					plannedHits: 1
				},
				{
					encounterId: encounterB.id,
					day: today,
					plannedHabitIds: '[]',
					plannedHits: 1
				}
			]);

			const res = await postSimulateMissedDay(
				createRequestEvent({
					method: 'POST',
					url: '/api/dev/simulate-missed-day',
					user: userA,
					body: { days: 2 }
				})
			);
			expect(res.status).toBe(200);
			expect((await res.json()).bossEncountersShifted).toBe(1);

			const [shiftedEncounter] = await testDb.db
				.select()
				.from(bossEncounter)
				.where(eq(bossEncounter.id, encounterA.id));
			expect(shiftedEncounter.weekStart).toBe(addDays(weekStart, -2));
			const shiftedDays = await testDb.db
				.select()
				.from(bossEncounterDay)
				.where(eq(bossEncounterDay.encounterId, encounterA.id));
			expect(shiftedDays.map((day) => day.day).sort()).toEqual([
				addDays(today, -2),
				addDays(today, -1)
			]);

			const overview = await getBossOverview(userA.id, { timeZone: 'UTC' });
			expect(overview.state).toBe('active');
			expect(overview.encounter).toMatchObject({
				weekStart: addDays(weekStart, -2),
				status: 'active'
			});

			const [otherEncounter] = await testDb.db
				.select()
				.from(bossEncounter)
				.where(eq(bossEncounter.id, encounterB.id));
			expect(otherEncounter.weekStart).toBe(weekStart);
			const otherDays = await testDb.db
				.select()
				.from(bossEncounterDay)
				.where(eq(bossEncounterDay.encounterId, encounterB.id));
			expect(otherDays[0].day).toBe(today);

			const noHabitRes = await postSimulateMissedDay(
				createRequestEvent({
					method: 'POST',
					url: '/api/dev/simulate-missed-day',
					user: userB,
					body: { days: 2 }
				})
			);
			expect(noHabitRes.status).toBe(404);
			const [stillThere] = await testDb.db
				.select()
				.from(bossEncounter)
				.where(eq(bossEncounter.id, encounterB.id));
			expect(stillThere.weekStart).toBe(weekStart);
		});
	});

	describe('POST /api/dev/trigger-nudges', () => {
		it('runs nudges only for the signed-in user and supports force re-delivery', async () => {
			envState.dev = true;
			// Even when OPENROUTER_API_KEY is set in .env, dev mode uses premade fallback copy by default.
			vi.stubEnv('OPENROUTER_API_KEY', 'sk-or-dev-should-not-be-called');
			const fetchSpy = vi.spyOn(globalThis, 'fetch');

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
			expect(firstBody.summary.aiSuccessCount).toBe(0);
			expect(firstBody.summary.fallbackCount).toBe(1);
			expect(fetchSpy).not.toHaveBeenCalled();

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

			// Third run with force: true clears cooldown dedupe and re-delivers.
			const forcedRes = await postTriggerNudges(
				createRequestEvent({
					method: 'POST',
					url: '/api/dev/trigger-nudges',
					user: userA,
					body: { force: true }
				})
			);
			expect(forcedRes.status).toBe(200);
			const forcedBody = await forcedRes.json();
			expect(forcedBody.summary.notificationsCreated).toBe(1);
			expect(forcedBody.message).toContain('1 in-app nudge(s)');

			// Also verify force: true clears legacy rows without dedupeKey from yesterday.
			await testDb.db.delete(notification);
			await testDb.db.insert(notification).values({
				userId: userA.id,
				type: 'habit_nudge',
				dedupeKey: null,
				title: 'Yesterday legacy nudge',
				body: 'Should be cleared by force'
			});
			const forcedLegacyRes = await postTriggerNudges(
				createRequestEvent({
					method: 'POST',
					url: '/api/dev/trigger-nudges',
					user: userA,
					body: { force: true }
				})
			);
			expect(forcedLegacyRes.status).toBe(200);
			expect((await forcedLegacyRes.json()).summary.notificationsCreated).toBe(1);
		});

		it('reports email delivery in the message when only email notifications are enabled', async () => {
			envState.dev = true;
			vi.stubEnv('OPENROUTER_API_KEY', '');
			const sendEmailSpy = vi
				.spyOn(ResendEmailProvider.prototype, 'sendEmail')
				.mockResolvedValue({ success: true });

			const user = await seedUser(testDb.db, {
				email: 'emailonly@example.com',
				username: 'emailonlyuser',
				emailVerified: true,
				timezone: 'UTC'
			});
			await seedCreature(testDb.db, user.id);
			await testDb.db.insert(userPreferences).values({
				userId: user.id,
				emailNotifications: 1,
				inAppNotifications: 0,
				reminderNotifications: 1
			});
			const threeDaysAgo = addDays(getDateOnlyInTimeZone(new Date(), 'UTC'), -3);
			await seedHabit(testDb.db, user.id, { title: 'Evening Read', startDate: threeDaysAgo });

			const res = await postTriggerNudges(
				createRequestEvent({
					method: 'POST',
					url: '/api/dev/trigger-nudges',
					user,
					body: { force: false }
				})
			);
			expect(res.status).toBe(200);
			const body = await res.json();
			expect(sendEmailSpy).toHaveBeenCalledOnce();
			expect(body.summary.notificationsCreated).toBe(0);
			expect(body.summary.emailsSent).toBe(1);
			expect(body.message).toContain('1 email digest(s)');
			expect(body.message).not.toContain('No stale habits');
		});
	});
});
