import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedUser, seedHabit } from '../db/fixtures';
import {
	evaluateHabitStaleness,
	getLocalHourInTimeZone,
	getStaleHabitsForUser
} from '$lib/server/services/staleHabitService';
import { habit, habitCompletion, habitFrequency } from '$lib/server/db/schema';

describe('staleHabitService', () => {
	describe('getLocalHourInTimeZone', () => {
		it('computes local hour across IANA zones and falls back to UTC on invalid/null zones', () => {
			// 2026-06-15T23:00:00Z => 19:00 America/New_York (EDT), 18:00 America/Chicago (CDT), 16:00 America/Los_Angeles (PDT)
			const instant = new Date('2026-06-15T23:00:00Z');
			expect(getLocalHourInTimeZone(instant, 'UTC')).toBe(23);
			expect(getLocalHourInTimeZone(instant, 'America/New_York')).toBe(19);
			expect(getLocalHourInTimeZone(instant, 'America/Chicago')).toBe(18);
			expect(getLocalHourInTimeZone(instant, 'America/Los_Angeles')).toBe(16);
			expect(getLocalHourInTimeZone(instant, null)).toBe(23);
			expect(getLocalHourInTimeZone(instant, 'Invalid/Zone')).toBe(23);
		});
	});

	describe('evaluateHabitStaleness (pure schedule math)', () => {
		it('evaluates daily habits accurately', () => {
			const schedule = { frequency: 'daily' as const, startDate: '2026-01-01' };

			// Completed today or yesterday -> not stale
			expect(
				evaluateHabitStaleness({ schedule, today: '2026-01-10', lastCompletedAt: '2026-01-10' })
			).toMatchObject({ isStale: false, missedOccurrences: 0 });
			expect(
				evaluateHabitStaleness({ schedule, today: '2026-01-10', lastCompletedAt: '2026-01-09' })
			).toMatchObject({ isStale: false, missedOccurrences: 0 });

			// Last completed Jan 6, today is Jan 10 -> missed Jan 7, 8, 9 (3 missed occurrences)
			expect(
				evaluateHabitStaleness({ schedule, today: '2026-01-10', lastCompletedAt: '2026-01-06' })
			).toEqual({
				isStale: true,
				missedOccurrences: 3,
				previousScheduledDate: '2026-01-09'
			});

			// Brand-new habit starting today -> not stale yet
			expect(
				evaluateHabitStaleness({
					schedule: { frequency: 'daily', startDate: '2026-01-10' },
					today: '2026-01-10',
					lastCompletedAt: null
				})
			).toMatchObject({ isStale: false, missedOccurrences: 0 });

			// Never completed, started 3 days ago (Jan 7, 8, 9 passed) -> 3 missed occurrences
			expect(
				evaluateHabitStaleness({
					schedule: { frequency: 'daily', startDate: '2026-01-07' },
					today: '2026-01-10',
					lastCompletedAt: null
				})
			).toEqual({
				isStale: true,
				missedOccurrences: 3,
				previousScheduledDate: '2026-01-09'
			});

			// Ended habit -> not stale
			expect(
				evaluateHabitStaleness({
					schedule,
					today: '2026-01-10',
					lastCompletedAt: '2026-01-01',
					endDate: '2026-01-05'
				})
			).toMatchObject({ isStale: false, missedOccurrences: 0 });
		});

		it('evaluates weekly habits on their assigned weekday without false positives mid-week', () => {
			// 2026-01-05 is Monday
			const schedule = { frequency: 'weekly' as const, startDate: '2026-01-05' };

			// Completed Mon Jan 5 -> Thu Jan 8 is NOT stale (previous scheduled was Mon Jan 5)
			expect(
				evaluateHabitStaleness({ schedule, today: '2026-01-08', lastCompletedAt: '2026-01-05' })
			).toMatchObject({ isStale: false, missedOccurrences: 0 });

			// On Mon Jan 12, previous scheduled is still Mon Jan 5 -> NOT stale yet
			expect(
				evaluateHabitStaleness({ schedule, today: '2026-01-12', lastCompletedAt: '2026-01-05' })
			).toMatchObject({ isStale: false, missedOccurrences: 0 });

			// Missed Mon Jan 12 and Mon Jan 19 -> checking Tue Jan 20 => 2 missed weeks
			expect(
				evaluateHabitStaleness({ schedule, today: '2026-01-20', lastCompletedAt: '2026-01-05' })
			).toEqual({
				isStale: true,
				missedOccurrences: 2,
				previousScheduledDate: '2026-01-19'
			});
		});

		it('evaluates custom weekday schedules accurately', () => {
			// Mon (1), Wed (3), Fri (5) starting Mon 2026-01-05
			const schedule = {
				frequency: 'custom' as const,
				days: [1, 3, 5],
				startDate: '2026-01-05'
			};

			// Completed Fri Jan 9 -> checking Sun Jan 11 -> previous scheduled was Fri Jan 9 -> not stale
			expect(
				evaluateHabitStaleness({ schedule, today: '2026-01-11', lastCompletedAt: '2026-01-09' })
			).toMatchObject({ isStale: false, missedOccurrences: 0 });

			// Missed Mon Jan 12 and Wed Jan 14 -> checking Thu Jan 15 -> 2 missed occurrences
			expect(
				evaluateHabitStaleness({ schedule, today: '2026-01-15', lastCompletedAt: '2026-01-09' })
			).toEqual({
				isStale: true,
				missedOccurrences: 2,
				previousScheduledDate: '2026-01-14'
			});
		});
	});

	describe('getStaleHabitsForUser (real DB)', () => {
		let testDb: TestDb;

		beforeEach(async () => {
			testDb = await createTestDb();
			await testDb.reset();
		});

		afterEach(() => {
			testDb.close();
		});

		it('skips a stale habit that has no scheduled day left before it ends', async () => {
			const owner = await seedUser(testDb.db);
			// Weekly on Mondays; the last Monday before the Thursday end date was missed.
			const weekly = await testDb.db
				.insert(habitFrequency)
				.values({ name: 'weekly' })
				.returning({ id: habitFrequency.id });
			await seedHabit(testDb.db, owner.id, {
				frequencyId: weekly[0].id,
				startDate: '2026-01-05',
				endDate: '2026-01-15'
			});

			const nudgesFor = (now: string) =>
				getStaleHabitsForUser(owner.id, { timeZone: 'UTC', now: new Date(now) });

			expect(await nudgesFor('2026-01-10T12:00:00Z')).toHaveLength(1);
			expect(await nudgesFor('2026-01-14T12:00:00Z')).toHaveLength(0);
		});

		it('ranks stale active habits by missed occurrences, caps at 3, ignores archived/inactive, and respects timezone', async () => {
			const owner = await seedUser(testDb.db, { emailVerified: true, timezone: 'America/Chicago' });

			// 2026-06-15T03:00:00Z is still 2026-06-14 in America/Chicago
			const now = new Date('2026-06-15T03:00:00Z');

			const freshHabit = await seedHabit(testDb.db, owner.id, {
				title: 'Fresh Stretch',
				startDate: '2026-06-01'
			});
			const stale1 = await seedHabit(testDb.db, owner.id, {
				title: 'Read 20 Pages',
				difficulty: 'easy',
				startDate: '2026-06-01'
			});
			const stale2 = await seedHabit(testDb.db, owner.id, {
				title: 'Strength Circuit',
				difficulty: 'hard',
				startDate: '2026-06-01'
			});
			const stale3 = await seedHabit(testDb.db, owner.id, {
				title: 'Journal',
				difficulty: 'medium',
				startDate: '2026-06-01'
			});
			const stale4 = await seedHabit(testDb.db, owner.id, {
				title: 'Hydrate',
				difficulty: 'easy',
				startDate: '2026-06-01'
			});

			// Inactive and archived habits should be ignored
			await testDb.db.insert(habit).values([
				{
					userId: owner.id,
					title: 'Paused Habit',
					difficulty: 'hard',
					baseExperience: 40,
					isActive: false,
					isArchived: false,
					startDate: '2026-05-01'
				},
				{
					userId: owner.id,
					title: 'Archived Habit',
					difficulty: 'hard',
					baseExperience: 40,
					isActive: true,
					isArchived: true,
					startDate: '2026-05-01'
				}
			]);

			// Weekly habit missed 1 week
			const [weeklyFreq] = await testDb.db
				.insert(habitFrequency)
				.values({ name: 'weekly' })
				.returning();
			await testDb.db.insert(habit).values({
				userId: owner.id,
				title: 'Weekly Review',
				difficulty: 'easy',
				baseExperience: 10,
				frequencyId: weeklyFreq.id,
				isActive: true,
				isArchived: false,
				startDate: '2026-06-01'
			});

			// Completions: freshHabit completed local yesterday (2026-06-13)
			await testDb.db.insert(habitCompletion).values([
				{ habitId: freshHabit.id, userId: owner.id, completedAt: '2026-06-13', experienceEarned: 10 },
				// stale2 missed 6 days (last completed Jun 7 -> missed Jun 8..13)
				{ habitId: stale2.id, userId: owner.id, completedAt: '2026-06-07', experienceEarned: 40 },
				// stale3 missed 4 days (last completed Jun 9 -> missed Jun 10..13)
				{ habitId: stale3.id, userId: owner.id, completedAt: '2026-06-09', experienceEarned: 20 },
				// stale1 missed 2 days (last completed Jun 11 -> missed Jun 12..13)
				{ habitId: stale1.id, userId: owner.id, completedAt: '2026-06-11', experienceEarned: 10 },
				// stale4 missed 1 day (last completed Jun 12 -> missed Jun 13)
				{ habitId: stale4.id, userId: owner.id, completedAt: '2026-06-12', experienceEarned: 10 }
			]);

			const stale = await getStaleHabitsForUser(owner.id, {
				timeZone: 'America/Chicago',
				now,
				limit: 3
			});

			expect(stale).toHaveLength(3);
			expect(stale.map((item) => item.title)).toEqual([
				'Strength Circuit',
				'Journal',
				'Read 20 Pages'
			]);
			expect(stale.map((item) => item.missedOccurrences)).toEqual([6, 4, 2]);
		});
	});
});
