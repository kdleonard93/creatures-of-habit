import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { POST as completeHabit } from '../../routes/api/habits/[id]/complete/+server';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedUser, seedCreature, seedHabit } from '../db/fixtures';
import { createRequestEvent } from '../helpers/requestEvent';
import { clearRateLimitStore } from '$lib/server/rateLimit';
import { habitCompletion, habitStreak } from '$lib/server/db/schema';
import { calculateHabitXp } from '$lib/shared/xp/calculations';
import { calculateHabitGold } from '$lib/shared/economy';
import { eq } from 'drizzle-orm';

/**
 * The completion endpoint keys the completion and streak on the user's local day.
 * The clock is pinned to a UTC instant that is the next day in America/Chicago,
 * so the local and UTC days disagree.
 */
describe('habit completion uses the user time zone', () => {
	let testDb: TestDb;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
		clearRateLimitStore();
		// 2026-01-06T02:00:00Z is still 2026-01-05 in America/Chicago (UTC-6).
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-01-06T02:00:00Z'));
	});

	afterEach(() => {
		vi.useRealTimers();
		testDb.close();
	});

	async function completeAndRead(habitId: string, user: { id: string; timezone?: string | null }) {
		const response = await completeHabit(
			createRequestEvent({
				method: 'POST',
				url: `/api/habits/${habitId}/complete`,
				params: { id: habitId },
				user
			})
		);
		const [completion] = await testDb.db
			.select()
			.from(habitCompletion)
			.where(eq(habitCompletion.habitId, habitId));
		const [streak] = await testDb.db
			.select()
			.from(habitStreak)
			.where(eq(habitStreak.habitId, habitId));
		return { response, completion, streak };
	}

	it('stores the completion and streak on the local day', async () => {
		const user = await seedUser(testDb.db, { timezone: 'America/Chicago' });
		await seedCreature(testDb.db, user.id);
		const habit = await seedHabit(testDb.db, user.id, { startDate: '2026-01-01' });

		const { response, completion, streak } = await completeAndRead(habit.id, user);

		expect(response.status).toBe(200);
		expect(completion.completedAt).toBe('2026-01-05');
		expect(streak.lastCompletedAt).toBe('2026-01-05');
	});

	it('falls back to the UTC day for a user without a time zone', async () => {
		const user = await seedUser(testDb.db); // timezone null
		await seedCreature(testDb.db, user.id);
		const habit = await seedHabit(testDb.db, user.id, { startDate: '2026-01-01' });

		const { response, completion, streak } = await completeAndRead(habit.id, user);

		expect(response.status).toBe(200);
		expect(completion.completedAt).toBe('2026-01-06');
		expect(streak.lastCompletedAt).toBe('2026-01-06');
	});

	it('keeps the streak without a bonus when completing an earlier day after traveling west', async () => {
		const user = await seedUser(testDb.db, { timezone: 'America/Chicago' });
		await seedCreature(testDb.db, user.id);
		const habit = await seedHabit(testDb.db, user.id, { startDate: '2026-01-01' });
		await testDb.db.insert(habitStreak).values({
			habitId: habit.id,
			userId: user.id,
			currentStreak: 7,
			longestStreak: 7,
			lastCompletedAt: '2026-01-06'
		});

		const { response, completion, streak } = await completeAndRead(habit.id, user);

		expect(response.status).toBe(200);
		expect(completion.completedAt).toBe('2026-01-05');
		expect(streak.currentStreak).toBe(7);
		expect(await response.json()).toMatchObject({
			experienceEarned: calculateHabitXp(habit.difficulty, 0),
			goldEarned: calculateHabitGold(habit.difficulty, 0)
		});
		expect(streak.lastCompletedAt).toBe('2026-01-06');
	});
});
