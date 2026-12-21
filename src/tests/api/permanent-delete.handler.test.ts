import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { DELETE } from '../../routes/api/habits/[id]/permanent-delete/+server';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedUser, seedHabit } from '../db/fixtures';
import { createRequestEvent } from '../helpers/requestEvent';
import { clearRateLimitStore } from '$lib/server/rateLimit';
import { habit, habitCompletion, habitFrequency, habitStreak } from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';

describe('DELETE /api/habits/[id]/permanent-delete (real handler)', () => {
	let testDb: TestDb;
	let owner: Awaited<ReturnType<typeof seedUser>>;
	let other: Awaited<ReturnType<typeof seedUser>>;
	let archivedHabit: Awaited<ReturnType<typeof seedHabit>>;
	let activeHabit: Awaited<ReturnType<typeof seedHabit>>;
	let frequencyId: string;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
		clearRateLimitStore();
		owner = await seedUser(testDb.db);
		other = await seedUser(testDb.db, { email: 'other@example.com', username: 'otheruser' });
		const [freq] = await testDb.db
			.insert(habitFrequency)
			.values({ name: 'weekly', days: null })
			.returning();
		frequencyId = freq.id;
		archivedHabit = await seedHabit(testDb.db, owner.id, {
			isArchived: true,
			frequencyId
		});
		activeHabit = await seedHabit(testDb.db, owner.id, { isArchived: false });
	});

	afterEach(() => {
		testDb.close();
	});

	function event(user: typeof owner | null, id?: string) {
		const habitId = id ?? archivedHabit.id;
		return createRequestEvent({
			method: 'DELETE',
			url: `/api/habits/${habitId}/permanent-delete`,
			params: { id: habitId },
			user
		});
	}

	async function seedCompletionAndStreak(habitId: string) {
		await testDb.db.insert(habitCompletion).values({
			habitId,
			userId: owner.id,
			completedAt: '2026-06-01',
			experienceEarned: 10
		});
		await testDb.db.insert(habitStreak).values({
			habitId,
			userId: owner.id,
			currentStreak: 3,
			longestStreak: 3
		});
	}

	it('returns 401 without a session', async () => {
		const response = await DELETE(event(null));
		expect(response.status).toBe(401);
		expect(await response.json()).toEqual({ error: 'Unauthorized' });
	});

	it('rejects permanent deletion of an active (unarchived) habit with 400', async () => {
		const response = await DELETE(event(owner, activeHabit.id));
		expect(response.status).toBe(400);
		expect((await response.json()).error).toMatch(/archive/i);

		const remaining = await testDb.db.select().from(habit).where(eq(habit.id, activeHabit.id));
		expect(remaining).toHaveLength(1);
	});

	it('deletes an archived habit, cascades completions/streaks, and cleans up habit_frequency', async () => {
		await seedCompletionAndStreak(archivedHabit.id);

		const response = await DELETE(event(owner));
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ success: true });

		expect(
			await testDb.db.select().from(habit).where(eq(habit.id, archivedHabit.id))
		).toHaveLength(0);
		expect(
			await testDb.db
				.select()
				.from(habitCompletion)
				.where(eq(habitCompletion.habitId, archivedHabit.id))
		).toHaveLength(0);
		expect(
			await testDb.db.select().from(habitStreak).where(eq(habitStreak.habitId, archivedHabit.id))
		).toHaveLength(0);
		expect(
			await testDb.db.select().from(habitFrequency).where(eq(habitFrequency.id, frequencyId))
		).toHaveLength(0);
	});

	it('returns 404 and does not delete another user habit (ownership isolation)', async () => {
		await seedCompletionAndStreak(archivedHabit.id);

		const response = await DELETE(event(other));
		expect(response.status).toBe(404);

		expect(
			await testDb.db.select().from(habit).where(eq(habit.id, archivedHabit.id))
		).toHaveLength(1);
		expect(
			await testDb.db
				.select()
				.from(habitCompletion)
				.where(eq(habitCompletion.habitId, archivedHabit.id))
		).toHaveLength(1);
	});

	it('returns 404 for a missing habit', async () => {
		const response = await DELETE(event(owner, 'missing-habit'));
		expect(response.status).toBe(404);
		expect(await response.json()).toEqual({ error: 'Habit not found' });
	});
});
