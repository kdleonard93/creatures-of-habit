import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { POST as completeHabit } from '../../routes/api/habits/[id]/complete/+server';
import { POST as createHabit } from '../../routes/api/habits/+server';
import { DELETE as archiveHabit } from '../../routes/api/habits/[id]/+server';
import { DELETE as permanentlyDeleteHabit } from '../../routes/api/habits/[id]/permanent-delete/+server';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedUser, seedCreature, seedHabit } from '../db/fixtures';
import { createRequestEvent } from '../helpers/requestEvent';
import { clearRateLimitStore } from '$lib/server/rateLimit';
import {
	creature,
	habitCompletion,
	habitFrequency,
	habitStreak,
	user
} from '$lib/server/db/schema';

const TODAY = '2026-01-10';

function setUtcMidday(day: string) {
	vi.setSystemTime(new Date(`${day}T12:00:00Z`));
}

describe('daily habit reward limit', () => {
	let testDb: TestDb;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
		clearRateLimitStore();
		vi.useFakeTimers({ toFake: ['Date'] });
		setUtcMidday(TODAY);
	});

	afterEach(() => {
		vi.useRealTimers();
		testDb.close();
	});

	async function complete(
		habitId: string,
		userRecord: { id: string; timezone?: string | null }
	) {
		return completeHabit(
			createRequestEvent({
				method: 'POST',
				url: `/api/habits/${habitId}/complete`,
				params: { id: habitId },
				user: userRecord
			})
		);
	}

	async function readUser(userId: string) {
		const [row] = await testDb.db.select().from(user).where(eq(user.id, userId));
		return row;
	}

	async function readCreature(userId: string) {
		const [row] = await testDb.db.select().from(creature).where(eq(creature.userId, userId));
		return row;
	}

	it('pays for exactly 10 of 12 habits created, completed, archived, and permanently deleted in one day', async () => {
		const userRecord = await seedUser(testDb.db, { timezone: 'UTC' });
		await seedCreature(testDb.db, userRecord.id, { gold: 0 });

		const bodies: Array<Record<string, unknown>> = [];
		for (let i = 0; i < 12; i++) {
			const createResponse = await createHabit(
				createRequestEvent({
					method: 'POST',
					url: '/api/habits',
					user: userRecord,
					body: {
						title: `Temporary ${i}`,
						difficulty: 'hard',
						frequency: 'daily',
						startDate: TODAY
					}
				})
			);
			expect(createResponse.status).toBe(200);
			const { habit: created } = (await createResponse.json()) as { habit: { id: string } };

			const completeResponse = await complete(created.id, userRecord);
			expect(completeResponse.status).toBe(200);
			bodies.push(await completeResponse.json());

			const archiveResponse = await archiveHabit(
				createRequestEvent({
					method: 'DELETE',
					url: `/api/habits/${created.id}`,
					params: { id: created.id },
					user: userRecord
				})
			);
			expect(archiveResponse.status).toBe(200);

			const deleteResponse = await permanentlyDeleteHabit(
				createRequestEvent({
					method: 'DELETE',
					url: `/api/habits/${created.id}/permanent-delete`,
					params: { id: created.id },
					user: userRecord
				})
			);
			expect(deleteResponse.status).toBe(200);
		}

		expect(bodies.slice(0, 10).every((body) => body.rewardLimitReached === false)).toBe(true);
		expect(bodies.slice(10).every((body) => body.rewardLimitReached === true)).toBe(true);
		expect(bodies.slice(0, 10).every((body) => body.experienceEarned === 40)).toBe(true);
		expect(bodies.slice(10).every((body) => body.experienceEarned === 0)).toBe(true);
		expect(bodies.slice(0, 10).every((body) => body.goldEarned === 20)).toBe(true);
		expect(bodies.slice(10).every((body) => body.goldEarned === 0)).toBe(true);

		const updatedCreature = await readCreature(userRecord.id);
		expect(updatedCreature.experience).toBe(10 * 40);
		expect(updatedCreature.gold).toBe(10 * 20);
		const updatedUser = await readUser(userRecord.id);
		expect(updatedUser.rewardDate).toBe(TODAY);
		expect(updatedUser.rewardedCompletions).toBe(12);
	});

	it('pays for exactly 10 of 12 habits completed on one day without deleting any', async () => {
		const userRecord = await seedUser(testDb.db, { timezone: 'UTC' });
		await seedCreature(testDb.db, userRecord.id, { gold: 0 });
		const habits = [];
		for (let i = 0; i < 12; i++) {
			habits.push(
				await seedHabit(testDb.db, userRecord.id, {
					title: `Habit ${i}`,
					difficulty: 'medium',
					startDate: '2026-01-01'
				})
			);
		}

		const bodies = [];
		for (const habit of habits) {
			const response = await complete(habit.id, userRecord);
			expect(response.status).toBe(200);
			bodies.push(await response.json());
		}

		expect(bodies.slice(0, 10).every((body) => body.rewardLimitReached === false)).toBe(true);
		expect(bodies.slice(10).every((body) => body.rewardLimitReached === true)).toBe(true);
		expect(bodies.reduce((sum, body) => sum + body.experienceEarned, 0)).toBe(10 * 20);
		expect(bodies.reduce((sum, body) => sum + body.goldEarned, 0)).toBe(10 * 10);

		const updatedCreature = await readCreature(userRecord.id);
		expect(updatedCreature.experience).toBe(200);
		expect(updatedCreature.gold).toBe(100);
	});

	it('still saves completions 11 and later, updates streak and active days, and leaves creature rewards unchanged', async () => {
		const userRecord = await seedUser(testDb.db, { timezone: 'UTC' });
		await seedCreature(testDb.db, userRecord.id, { gold: 0 });
		const habits = [];
		for (let i = 0; i < 12; i++) {
			habits.push(
				await seedHabit(testDb.db, userRecord.id, {
					title: `Habit ${i}`,
					difficulty: 'easy',
					startDate: '2026-01-01'
				})
			);
		}
		for (const habit of habits.slice(0, 10)) {
			expect((await complete(habit.id, userRecord)).status).toBe(200);
		}

		const beforeUser = await readUser(userRecord.id);
		const beforeCreature = await readCreature(userRecord.id);
		expect(beforeCreature.experience).toBe(100);
		expect(beforeCreature.level).toBeGreaterThan(1);
		expect(beforeCreature.gold).toBe(50);
		expect(beforeUser.activeDays).toBe(1);

		for (const habit of habits.slice(10)) {
			const response = await complete(habit.id, userRecord);
			expect(response.status).toBe(200);
			const body = await response.json();
			expect(body).toMatchObject({
				rewardLimitReached: true,
				experienceEarned: 0,
				goldEarned: 0
			});

			const [completion] = await testDb.db
				.select()
				.from(habitCompletion)
				.where(
					and(
						eq(habitCompletion.habitId, habit.id),
						eq(habitCompletion.completedAt, TODAY)
					)
				);
			expect(completion).toBeDefined();
			expect(completion.experienceEarned).toBe(0);

			const [streak] = await testDb.db
				.select()
				.from(habitStreak)
				.where(eq(habitStreak.habitId, habit.id));
			expect(streak).toMatchObject({
				currentStreak: 1,
				longestStreak: 1,
				lastCompletedAt: TODAY
			});

			const afterUser = await readUser(userRecord.id);
			expect(afterUser.activeDays).toBe(1);
			expect(afterUser.lastActiveDate).toBe(TODAY);

			const afterCreature = await readCreature(userRecord.id);
			expect(afterCreature.experience).toBe(beforeCreature.experience);
			expect(afterCreature.level).toBe(beforeCreature.level);
			expect(afterCreature.gold).toBe(beforeCreature.gold);
		}
	});

	it('leaves a mismatched stored level unchanged when a completion is over the limit', async () => {
		const userRecord = await seedUser(testDb.db, {
			timezone: 'UTC',
			activeDays: 1,
			lastActiveDate: TODAY,
			rewardDate: TODAY,
			rewardedCompletions: 10
		});
		await seedCreature(testDb.db, userRecord.id, {
			experience: 100,
			level: 2,
			gold: 7
		});
		const habit = await seedHabit(testDb.db, userRecord.id, {
			difficulty: 'easy',
			startDate: '2026-01-01'
		});

		const response = await complete(habit.id, userRecord);
		expect(response.status).toBe(200);
		const body = await response.json();
		expect(body).toMatchObject({
			rewardLimitReached: true,
			experienceEarned: 0,
			goldEarned: 0,
			previousLevel: 2,
			newLevel: 2,
			leveledUp: false
		});

		const updatedCreature = await readCreature(userRecord.id);
		expect(updatedCreature.experience).toBe(100);
		expect(updatedCreature.level).toBe(2);
		expect(updatedCreature.gold).toBe(7);
	});

	it('still pays a milestone unlocked by a completion over the limit in full', async () => {
		const userRecord = await seedUser(testDb.db, {
			timezone: 'UTC',
			activeDays: 2,
			lastActiveDate: '2026-01-09',
			rewardDate: TODAY,
			rewardedCompletions: 10
		});
		await seedCreature(testDb.db, userRecord.id, {
			experience: 100,
			level: 3,
			gold: 7
		});
		const habit = await seedHabit(testDb.db, userRecord.id, {
			difficulty: 'easy',
			startDate: '2026-01-01'
		});

		const response = await complete(habit.id, userRecord);
		expect(response.status).toBe(200);
		const body = await response.json();

		expect(body).toMatchObject({
			rewardLimitReached: true,
			experienceEarned: 0,
			goldEarned: 0,
			milestoneGoldEarned: 25,
			newGold: 32
		});
		expect(body.unlockedMilestones).toMatchObject([{ key: 'active_days_3' }]);

		const updatedCreature = await readCreature(userRecord.id);
		expect(updatedCreature.experience).toBe(100);
		expect(updatedCreature.level).toBe(3);
		expect(updatedCreature.gold).toBe(32);
		const updatedUser = await readUser(userRecord.id);
		expect(updatedUser.activeDays).toBe(3);
		expect(updatedUser.lastActiveDate).toBe(TODAY);
		expect(updatedUser.rewardDate).toBe(TODAY);
		expect(updatedUser.rewardedCompletions).toBe(11);
	});

	it('does not use up the limit for rejected or failed completions', async () => {
		const userRecord = await seedUser(testDb.db, {
			timezone: 'UTC',
			rewardDate: TODAY,
			rewardedCompletions: 9
		});
		await seedCreature(testDb.db, userRecord.id, { gold: 0 });
		const archived = await seedHabit(testDb.db, userRecord.id, {
			isArchived: true,
			startDate: '2026-01-01'
		});
		const [mondayOnly] = await testDb.db
			.insert(habitFrequency)
			.values({ name: 'custom', days: JSON.stringify([1]) })
			.returning();
		const notScheduled = await seedHabit(testDb.db, userRecord.id, {
			frequencyId: mondayOnly.id,
			startDate: '2026-01-01'
		});
		const alreadyCompleted = await seedHabit(testDb.db, userRecord.id, {
			startDate: '2026-01-01'
		});
		await testDb.db.insert(habitCompletion).values({
			habitId: alreadyCompleted.id,
			userId: userRecord.id,
			completedAt: TODAY,
			experienceEarned: 20
		});
		const fresh = await seedHabit(testDb.db, userRecord.id, {
			difficulty: 'medium',
			startDate: '2026-01-01'
		});

		expect((await complete(archived.id, userRecord)).status).toBe(400);
		expect((await complete(notScheduled.id, userRecord)).status).toBe(400);
		expect((await complete(alreadyCompleted.id, userRecord)).status).toBe(400);

		let updatedUser = await readUser(userRecord.id);
		expect(updatedUser.rewardDate).toBe(TODAY);
		expect(updatedUser.rewardedCompletions).toBe(9);
		expect((await readCreature(userRecord.id)).gold).toBe(0);

		const success = await complete(fresh.id, userRecord);
		expect(success.status).toBe(200);
		const body = await success.json();
		expect(body).toMatchObject({
			rewardLimitReached: false,
			experienceEarned: 20,
			goldEarned: 10
		});
		updatedUser = await readUser(userRecord.id);
		expect(updatedUser.rewardDate).toBe(TODAY);
		expect(updatedUser.rewardedCompletions).toBe(10);

		const incompleteUser = await seedUser(testDb.db, {
			email: 'broken@example.com',
			username: 'brokenuser',
			timezone: 'UTC'
		});
		const orphanHabit = await seedHabit(testDb.db, incompleteUser.id, {
			startDate: '2026-01-01'
		});
		const failedResponse = await complete(orphanHabit.id, incompleteUser);
		expect(failedResponse.status).toBe(500);

		const brokenUser = await readUser(incompleteUser.id);
		expect(brokenUser.rewardDate).toBeNull();
		expect(brokenUser.rewardedCompletions).toBe(0);
	});

	it('pays exactly once when two completions arrive at the same moment with 9 used', async () => {
		const userRecord = await seedUser(testDb.db, {
			timezone: 'UTC',
			rewardDate: TODAY,
			rewardedCompletions: 9
		});
		await seedCreature(testDb.db, userRecord.id, { gold: 0 });
		const first = await seedHabit(testDb.db, userRecord.id, {
			difficulty: 'medium',
			startDate: '2026-01-01'
		});
		const second = await seedHabit(testDb.db, userRecord.id, {
			difficulty: 'medium',
			startDate: '2026-01-01'
		});

		const responses = await Promise.all([
			complete(first.id, userRecord),
			complete(second.id, userRecord)
		]);
		const bodies = await Promise.all(responses.map((response) => response.json()));

		expect(responses.map((response) => response.status)).toEqual([200, 200]);
		expect(bodies.filter((body) => body.rewardLimitReached === false)).toHaveLength(1);
		expect(bodies.filter((body) => body.rewardLimitReached === true)).toHaveLength(1);
		expect(bodies.reduce((sum, body) => sum + body.experienceEarned, 0)).toBe(20);
		expect(bodies.reduce((sum, body) => sum + body.goldEarned, 0)).toBe(10);

		const completions = await testDb.db
			.select()
			.from(habitCompletion)
			.where(eq(habitCompletion.userId, userRecord.id));
		expect(completions.map((row) => row.experienceEarned).sort((a, b) => a - b)).toEqual([
			0, 20
		]);

		const updatedCreature = await readCreature(userRecord.id);
		expect(updatedCreature.experience).toBe(20);
		expect(updatedCreature.gold).toBe(10);
		const updatedUser = await readUser(userRecord.id);
		expect(updatedUser.rewardedCompletions).toBe(11);
		expect(updatedUser.rewardDate).toBe(TODAY);
	});

	it('resets on the next local day in the saved time zone and does not reset when traveling west', async () => {
		const chicagoUser = await seedUser(testDb.db, {
			timezone: 'America/Chicago',
			rewardDate: '2026-01-10',
			rewardedCompletions: 10
		});
		await seedCreature(testDb.db, chicagoUser.id, { gold: 0 });
		const chicagoFirst = await seedHabit(testDb.db, chicagoUser.id, {
			startDate: '2026-01-01'
		});
		const chicagoSecond = await seedHabit(testDb.db, chicagoUser.id, {
			startDate: '2026-01-01'
		});

		// 2026-01-11T02:00Z is still 2026-01-10 in America/Chicago.
		vi.setSystemTime(new Date('2026-01-11T02:00:00Z'));
		const sameDayResponse = await complete(chicagoFirst.id, chicagoUser);
		expect(sameDayResponse.status).toBe(200);
		expect(await sameDayResponse.json()).toMatchObject({
			rewardLimitReached: true,
			experienceEarned: 0,
			goldEarned: 0
		});
		let updatedChicago = await readUser(chicagoUser.id);
		expect(updatedChicago.rewardDate).toBe('2026-01-10');
		expect(updatedChicago.rewardedCompletions).toBe(11);

		// 2026-01-12T02:00Z is 2026-01-11 in America/Chicago, a new local day.
		vi.setSystemTime(new Date('2026-01-12T02:00:00Z'));
		const nextDayResponse = await complete(chicagoSecond.id, chicagoUser);
		expect(nextDayResponse.status).toBe(200);
		expect(await nextDayResponse.json()).toMatchObject({
			rewardLimitReached: false,
			experienceEarned: 20,
			goldEarned: 10
		});
		updatedChicago = await readUser(chicagoUser.id);
		expect(updatedChicago.rewardDate).toBe('2026-01-11');
		expect(updatedChicago.rewardedCompletions).toBe(1);

		const westUser = await seedUser(testDb.db, {
			email: 'west@example.com',
			username: 'westuser',
			timezone: 'America/Los_Angeles',
			rewardDate: '2026-01-10',
			rewardedCompletions: 10
		});
		await seedCreature(testDb.db, westUser.id, { gold: 0 });
		const westFirst = await seedHabit(testDb.db, westUser.id, { startDate: '2026-01-01' });
		const westSecond = await seedHabit(testDb.db, westUser.id, { startDate: '2026-01-01' });

		// 2026-01-10T03:00Z is 2026-01-09 in America/Los_Angeles, earlier than reward_date.
		vi.setSystemTime(new Date('2026-01-10T03:00:00Z'));
		const westResponse = await complete(westFirst.id, westUser);
		expect(westResponse.status).toBe(200);
		const westBody = await westResponse.json();
		expect(westBody.completion.completedAt).toBe('2026-01-09');
		expect(westBody).toMatchObject({
			rewardLimitReached: true,
			experienceEarned: 0,
			goldEarned: 0
		});
		let updatedWest = await readUser(westUser.id);
		expect(updatedWest.rewardDate).toBe('2026-01-10');
		expect(updatedWest.rewardedCompletions).toBe(11);

		// 2026-01-11T20:00Z is 2026-01-11 in America/Los_Angeles, a new local day.
		vi.setSystemTime(new Date('2026-01-11T20:00:00Z'));
		const westNextDay = await complete(westSecond.id, westUser);
		expect(westNextDay.status).toBe(200);
		expect(await westNextDay.json()).toMatchObject({
			rewardLimitReached: false,
			experienceEarned: 20,
			goldEarned: 10
		});
		updatedWest = await readUser(westUser.id);
		expect(updatedWest.rewardDate).toBe('2026-01-11');
		expect(updatedWest.rewardedCompletions).toBe(1);
	});

	it('never affects another user', async () => {
		const limitedUser = await seedUser(testDb.db, {
			timezone: 'UTC',
			rewardDate: TODAY,
			rewardedCompletions: 10
		});
		const otherUser = await seedUser(testDb.db, {
			email: 'other@example.com',
			username: 'otheruser',
			timezone: 'UTC'
		});
		await seedCreature(testDb.db, limitedUser.id, { gold: 0 });
		await seedCreature(testDb.db, otherUser.id, { gold: 0 });
		const limitedHabit = await seedHabit(testDb.db, limitedUser.id, { startDate: '2026-01-01' });
		const otherHabit = await seedHabit(testDb.db, otherUser.id, { startDate: '2026-01-01' });

		const limitedResponse = await complete(limitedHabit.id, limitedUser);
		expect(limitedResponse.status).toBe(200);
		expect(await limitedResponse.json()).toMatchObject({
			rewardLimitReached: true,
			experienceEarned: 0,
			goldEarned: 0
		});

		const otherResponse = await complete(otherHabit.id, otherUser);
		expect(otherResponse.status).toBe(200);
		expect(await otherResponse.json()).toMatchObject({
			rewardLimitReached: false,
			experienceEarned: 20,
			goldEarned: 10
		});

		expect((await readCreature(limitedUser.id)).gold).toBe(0);
		expect((await readCreature(otherUser.id)).gold).toBe(10);
		const updatedOther = await readUser(otherUser.id);
		expect(updatedOther.rewardDate).toBe(TODAY);
		expect(updatedOther.rewardedCompletions).toBe(1);
	});
});
