import { db } from '../server/db';
import { dailyHabitTracker, habit, habitFrequency, user } from '../server/db/schema';
import { eq, and, lt, inArray } from 'drizzle-orm';
import { formatSqliteTimestamp } from './date';
import { getDateOnlyInTimeZone } from '$lib/shared/streaks/schedule';
import { isHabitActiveToday } from './habitStatus';
import type { HabitFrequency } from '$lib/types';

/**
 * Custom error class for daily tracker operations
 */
export class DailyTrackerError extends Error {
	constructor(
		message: string,
		public code: string,
		public statusCode = 500
	) {
		super(message);
		this.name = 'DailyTrackerError';
	}
}

/**
 * Verify that the user exists and has permission to access the data
 * @throws DailyTrackerError if user doesn't exist
 */
async function verifyUserExists(userId: string): Promise<void> {
	try {
		const userExists = await db
			.select({ id: user.id })
			.from(user)
			.where(eq(user.id, userId))
			.then((rows) => rows.length > 0);

		if (!userExists) {
			throw new DailyTrackerError('User not found', 'USER_NOT_FOUND', 404);
		}
	} catch (error) {
		if (error instanceof DailyTrackerError) throw error;
		throw new DailyTrackerError('Failed to verify user', 'DATABASE_ERROR', 500);
	}
}

/**
 * Verify that the habit belongs to the user
 * @throws DailyTrackerError if habit doesn't exist or doesn't belong to user
 */
async function verifyHabitBelongsToUser(userId: string, habitId: string): Promise<void> {
	try {
		const habitBelongsToUser = await db
			.select({ id: habit.id })
			.from(habit)
			.where(and(eq(habit.id, habitId), eq(habit.userId, userId)))
			.then((rows) => rows.length > 0);

		if (!habitBelongsToUser) {
			throw new DailyTrackerError(
				'Habit not found or does not belong to user',
				'UNAUTHORIZED_ACCESS',
				403
			);
		}
	} catch (error) {
		if (error instanceof DailyTrackerError) throw error;
		throw new DailyTrackerError('Failed to verify habit ownership', 'DATABASE_ERROR', 500);
	}
}

/**
 * Get the current date in YYYY-MM-DD format for the user's time zone.
 *
 * Defaults to UTC so existing callers keep the previous behavior. See C-3.
 */
function getCurrentDate(timeZone = 'UTC', now: Date = new Date()): string {
	return getDateOnlyInTimeZone(now, timeZone);
}

function parseCustomDays(raw: string | null): { days: number[] } | undefined {
	if (!raw) return undefined;
	try {
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed) ? { days: parsed } : undefined;
	} catch {
		return undefined;
	}
}

/**
 * Ensures that habits scheduled (due) for the current day have tracker entries,
 * and prunes any stale uncompleted tracker rows for habits not due today (for
 * example weekly/custom habits scheduled on other weekdays, future start dates,
 * past end dates, or recently edited/deactivated habits).
 *
 * @param timeZone The user's IANA time zone; defaults to UTC.
 * @throws DailyTrackerError if operation fails
 */
export async function ensureDailyTrackerEntries(userId: string, timeZone = 'UTC'): Promise<void> {
	try {
		await verifyUserExists(userId);

		const now = new Date();
		const today = getCurrentDate(timeZone, now);

		await db.transaction(async (tx) => {
			const [activeHabits, existingEntries] = await Promise.all([
				tx
					.select({
						id: habit.id,
						startDate: habit.startDate,
						endDate: habit.endDate,
						isActive: habit.isActive,
						createdAt: habit.createdAt,
						frequency: habitFrequency.name,
						customDays: habitFrequency.days
					})
					.from(habit)
					.leftJoin(habitFrequency, eq(habit.frequencyId, habitFrequency.id))
					.where(
						and(eq(habit.userId, userId), eq(habit.isArchived, false), eq(habit.isActive, true))
					),
				tx
					.select({
						id: dailyHabitTracker.id,
						habitId: dailyHabitTracker.habitId,
						completed: dailyHabitTracker.completed
					})
					.from(dailyHabitTracker)
					.where(and(eq(dailyHabitTracker.userId, userId), eq(dailyHabitTracker.date, today)))
			]);

			const dueHabits = activeHabits.filter((h) =>
				isHabitActiveToday(
					{
						frequency: (h.frequency ?? 'daily') as HabitFrequency,
						customFrequency: parseCustomDays(h.customDays),
						createdAt: h.createdAt,
						startDate: h.startDate,
						endDate: h.endDate,
						isActive: h.isActive
					},
					null,
					now,
					timeZone
				)
			);

			const dueHabitIds = new Set(dueHabits.map((h) => h.id));

			// Remove stale uncompleted entries for habits not scheduled today so
			// today's progress total matches only habits that can be completed today.
			const staleEntryIds = existingEntries
				.filter((entry) => !entry.completed && !dueHabitIds.has(entry.habitId))
				.map((entry) => entry.id);

			if (staleEntryIds.length > 0) {
				await tx
					.delete(dailyHabitTracker)
					.where(inArray(dailyHabitTracker.id, staleEntryIds));
			}

			const trackedHabitIds = new Set(existingEntries.map((entry) => entry.habitId));

			const entriesToCreate = dueHabits
				.filter((h) => !trackedHabitIds.has(h.id))
				.map((h) => ({
					userId,
					habitId: h.id,
					date: today,
					completed: false
				}));

			if (entriesToCreate.length > 0) {
				await tx.insert(dailyHabitTracker).values(entriesToCreate);
			}
		});
	} catch (error) {
		if (error instanceof DailyTrackerError) throw error;
		throw new DailyTrackerError(
			`Failed to ensure daily tracker entries: ${error instanceof Error ? error.message : 'Unknown error'}`,
			'TRACKER_ERROR',
			500
		);
	}
}

/**
 * Marks a habit as completed in the daily tracker
 * @param timeZone The user's IANA time zone; defaults to UTC.
 * @throws DailyTrackerError if operation fails or unauthorized
 */
export async function markHabitCompleted(
	userId: string,
	habitId: string,
	timeZone = 'UTC'
): Promise<boolean> {
	try {
		await verifyUserExists(userId);
		await verifyHabitBelongsToUser(userId, habitId);

		const today = getCurrentDate(timeZone);

		return await db.transaction(async (tx) => {
			const existingEntry = await tx
				.select()
				.from(dailyHabitTracker)
				.where(
					and(
						eq(dailyHabitTracker.userId, userId),
						eq(dailyHabitTracker.habitId, habitId),
						eq(dailyHabitTracker.date, today)
					)
				)
				.then((rows) => rows[0]);

			if (existingEntry) {
				await tx
					.update(dailyHabitTracker)
					.set({
						completed: true,
						updatedAt: formatSqliteTimestamp()
					})
					.where(eq(dailyHabitTracker.id, existingEntry.id));
			} else {
				await tx.insert(dailyHabitTracker).values({
					userId,
					habitId,
					date: today,
					completed: true
				});
			}

			return true;
		});
	} catch (error) {
		if (error instanceof DailyTrackerError) throw error;
		throw new DailyTrackerError(
			`Failed to mark habit as completed: ${error instanceof Error ? error.message : 'Unknown error'}`,
			'COMPLETION_ERROR',
			500
		);
	}
}

/**
 * Gets the daily progress stats for a user (counting only habits due today)
 * @param timeZone The user's IANA time zone; defaults to UTC.
 * @throws DailyTrackerError if operation fails or unauthorized
 */
export async function getDailyProgressStats(
	userId: string,
	timeZone = 'UTC'
): Promise<{
	total: number;
	completed: number;
	percentage: number;
}> {
	try {
		await verifyUserExists(userId);

		const today = getCurrentDate(timeZone);

		await ensureDailyTrackerEntries(userId, timeZone);

		const entries = await db
			.select({
				completed: dailyHabitTracker.completed
			})
			.from(dailyHabitTracker)
			.innerJoin(habit, eq(dailyHabitTracker.habitId, habit.id))
			.where(
				and(
					eq(dailyHabitTracker.userId, userId),
					eq(dailyHabitTracker.date, today),
					eq(habit.isArchived, false)
				)
			);

		const total = entries.length;
		const completed = entries.filter((entry) => entry.completed).length;
		const percentage = total > 0 ? Math.round((completed / total) * 100) : 0;

		return { total, completed, percentage };
	} catch (error) {
		if (error instanceof DailyTrackerError) throw error;
		throw new DailyTrackerError(
			`Failed to get daily progress stats: ${error instanceof Error ? error.message : 'Unknown error'}`,
			'STATS_ERROR',
			500
		);
	}
}

/**
 * Cleans up old tracker entries to prevent database bloat
 * @param daysToKeep Number of days of history to retain
 * @throws DailyTrackerError if operation fails
 */
export async function cleanupOldTrackerEntries(daysToKeep = 30): Promise<number> {
	try {
		const cutoffDate = new Date();
		cutoffDate.setDate(cutoffDate.getDate() - daysToKeep);
		const cutoffDateString = cutoffDate.toISOString().split('T')[0];

		const result = await db
			.delete(dailyHabitTracker)
			.where(lt(dailyHabitTracker.date, cutoffDateString));

		return result.rowsAffected || 0;
	} catch (error) {
		throw new DailyTrackerError(
			`Failed to clean up old tracker entries: ${error instanceof Error ? error.message : 'Unknown error'}`,
			'CLEANUP_ERROR',
			500
		);
	}
}
