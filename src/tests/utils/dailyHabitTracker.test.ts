import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
	ensureDailyTrackerEntries,
	getDailyProgressStats,
	markHabitCompleted
} from '$lib/utils/dailyHabitTracker';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedUser, seedHabit } from '../db/fixtures';
import { dailyHabitTracker, habitFrequency } from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';

/**
 * The daily tracker keys its rows on the user's local day and counts only
 * habits scheduled (due) on that day. These tests run the real service against
 * the real schema and pin the clock to a UTC instant that falls on the previous
 * day in America/Chicago. See C-3.
 */
describe('dailyHabitTracker time zone & due-today filtering', () => {
	let testDb: TestDb;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
		// 2026-01-06T02:00:00Z is Monday 2026-01-05 in America/Chicago (UTC-6),
		// and Tuesday 2026-01-06 in UTC.
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-01-06T02:00:00Z'));
	});

	afterEach(() => {
		vi.useRealTimers();
		testDb.close();
	});

	async function trackerRows(habitId: string) {
		return testDb.db
			.select()
			.from(dailyHabitTracker)
			.where(eq(dailyHabitTracker.habitId, habitId));
	}

	it('marks the tracker entry on the user local day', async () => {
		const user = await seedUser(testDb.db, { timezone: 'America/Chicago' });
		const habit = await seedHabit(testDb.db, user.id);

		await markHabitCompleted(user.id, habit.id, 'America/Chicago');

		const rows = await trackerRows(habit.id);
		expect(rows).toHaveLength(1);
		expect(rows[0].date).toBe('2026-01-05');
	});

	it('keeps the UTC day when no time zone is given', async () => {
		const user = await seedUser(testDb.db, { timezone: 'America/Chicago' });
		const habit = await seedHabit(testDb.db, user.id);

		await markHabitCompleted(user.id, habit.id);

		const rows = await trackerRows(habit.id);
		expect(rows).toHaveLength(1);
		expect(rows[0].date).toBe('2026-01-06');
	});

	it('creates the daily entry on the user local day', async () => {
		const user = await seedUser(testDb.db, { timezone: 'America/Chicago' });
		const habit = await seedHabit(testDb.db, user.id);

		await ensureDailyTrackerEntries(user.id, 'America/Chicago');

		const rows = await trackerRows(habit.id);
		expect(rows).toHaveLength(1);
		expect(rows[0].date).toBe('2026-01-05');
	});

	it('counts only habits due today (excluding non-matching custom/weekly, future, and ended habits)', async () => {
		const user = await seedUser(testDb.db, { timezone: 'America/Chicago' });
		// Today in America/Chicago is Monday 2026-01-05 (weekday 1).

		const [dailyFreq] = await testDb.db
			.insert(habitFrequency)
			.values({ name: 'daily' })
			.returning();
		const [weeklyFreq] = await testDb.db
			.insert(habitFrequency)
			.values({ name: 'weekly' })
			.returning();
		const [customMonFreq] = await testDb.db
			.insert(habitFrequency)
			.values({ name: 'custom', days: JSON.stringify([1, 3, 5]) }) // Mon, Wed, Fri
			.returning();
		const [customTueThuFreq] = await testDb.db
			.insert(habitFrequency)
			.values({ name: 'custom', days: JSON.stringify([2, 4]) }) // Tue, Thu
			.returning();

		// Due today (2 habits)
		const dueDaily = await seedHabit(testDb.db, user.id, {
			title: 'Daily Walk',
			frequencyId: dailyFreq.id,
			startDate: '2026-01-01'
		});
		const dueCustom = await seedHabit(testDb.db, user.id, {
			title: 'MWF Lift',
			frequencyId: customMonFreq.id,
			startDate: '2026-01-01'
		});

		// NOT due today (4 habits)
		const notDueCustom = await seedHabit(testDb.db, user.id, {
			title: 'Tue/Thu Yoga',
			frequencyId: customTueThuFreq.id,
			startDate: '2026-01-01'
		});
		// 2026-01-01 is Thursday, so weekly habit is due Thursdays (not Monday)
		await seedHabit(testDb.db, user.id, {
			title: 'Thursday Weekly',
			frequencyId: weeklyFreq.id,
			startDate: '2026-01-01'
		});
		await seedHabit(testDb.db, user.id, {
			title: 'Starts Tomorrow',
			frequencyId: dailyFreq.id,
			startDate: '2026-01-06'
		});
		await seedHabit(testDb.db, user.id, {
			title: 'Ended Yesterday',
			frequencyId: dailyFreq.id,
			startDate: '2026-01-01',
			endDate: '2026-01-04'
		});

		// Seed a stale uncompleted tracker row for a non-due habit to verify self-healing
		await testDb.db.insert(dailyHabitTracker).values({
			userId: user.id,
			habitId: notDueCustom.id,
			date: '2026-01-05',
			completed: false
		});

		await markHabitCompleted(user.id, dueDaily.id, 'America/Chicago');
		await markHabitCompleted(user.id, dueCustom.id, 'America/Chicago');

		const stats = await getDailyProgressStats(user.id, 'America/Chicago');
		expect(stats).toEqual({ total: 2, completed: 2, percentage: 100 });
		expect(await trackerRows(notDueCustom.id)).toHaveLength(0);
	});
});
