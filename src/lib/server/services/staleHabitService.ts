import { db } from '$lib/server/db';
import { habit, habitCompletion, habitFrequency } from '$lib/server/db/schema';
import { and, eq, inArray, sql } from 'drizzle-orm';
import {
	addDays,
	getDateOnlyInTimeZone,
	getNextScheduledDate,
	getPreviousScheduledDate,
	isScheduledOn,
	type HabitFrequencyName,
	type HabitSchedule
} from '$lib/shared/streaks/schedule';
import { logger } from '$lib/utils/logger';

export interface StaleHabitEvaluation {
	isStale: boolean;
	missedOccurrences: number;
	previousScheduledDate: string | null;
}

export interface StaleHabit {
	habitId: string;
	title: string;
	difficulty: 'easy' | 'medium' | 'hard';
	frequency: HabitFrequencyName;
	missedOccurrences: number;
	lastCompletedAt: string | null;
	previousScheduledDate: string;
	isScheduledToday: boolean;
	nextScheduledDate: string | null;
}

const DEFAULT_MAX_LOOKBACK_DAYS = 60;
const DIFFICULTY_RANK: Record<'easy' | 'medium' | 'hard', number> = {
	hard: 3,
	medium: 2,
	easy: 1
};

/**
 * Resolve the current hour (0 to 23) in the given IANA time zone, falling back
 * to UTC if the time zone is missing or invalid.
 */
export function getLocalHourInTimeZone(date: Date, timeZone?: string | null): number {
	if (!timeZone) {
		return date.getUTCHours();
	}
	try {
		const formatted = new Intl.DateTimeFormat('en-US', {
			timeZone,
			hour: 'numeric',
			hourCycle: 'h23'
		}).format(date);
		const parsed = Number.parseInt(formatted, 10);
		if (!Number.isFinite(parsed)) {
			return date.getUTCHours();
		}
		return parsed === 24 ? 0 : parsed;
	} catch {
		return date.getUTCHours();
	}
}

/**
 * Pure staleness check for a single habit on `today` (YYYY-MM-DD in user tz).
 *
 * A habit is stale when its last completion is strictly before
 * `getPreviousScheduledDate(today, schedule)` (or it has never been completed
 * and at least one scheduled occurrence on or after `startDate` has passed).
 * Severity is the number of missed scheduled occurrences within the lookback window.
 */
export function evaluateHabitStaleness(params: {
	schedule: HabitSchedule;
	today: string;
	lastCompletedAt: string | null | undefined;
	endDate?: string | null;
	maxLookbackDays?: number;
}): StaleHabitEvaluation {
	const {
		schedule,
		today,
		lastCompletedAt,
		endDate,
		maxLookbackDays = DEFAULT_MAX_LOOKBACK_DAYS
	} = params;

	const startDate = schedule.startDate.slice(0, 10);
	if (today < startDate) {
		return { isStale: false, missedOccurrences: 0, previousScheduledDate: null };
	}
	if (endDate && today > endDate.slice(0, 10)) {
		return { isStale: false, missedOccurrences: 0, previousScheduledDate: null };
	}

	const previousScheduled = getPreviousScheduledDate(today, schedule);
	if (!previousScheduled || previousScheduled < startDate) {
		return { isStale: false, missedOccurrences: 0, previousScheduledDate: previousScheduled };
	}

	const lastDate = lastCompletedAt ? lastCompletedAt.slice(0, 10) : null;
	if (lastDate && lastDate >= previousScheduled) {
		return { isStale: false, missedOccurrences: 0, previousScheduledDate: previousScheduled };
	}

	const lookbackFloor = addDays(today, -maxLookbackDays);
	const stopFloor = startDate > lookbackFloor ? startDate : lookbackFloor;

	let missedOccurrences = 0;
	let cursor: string | null = previousScheduled;
	// Guard against pathological loops even if schedule logic changes later.
	const maxSteps = maxLookbackDays + 2;

	for (let step = 0; step < maxSteps && cursor !== null; step++) {
		if (cursor < stopFloor) break;
		if (lastDate && cursor <= lastDate) break;
		missedOccurrences++;
		cursor = getPreviousScheduledDate(cursor, schedule);
	}

	if (missedOccurrences === 0) {
		// Edge case: habit started or was last completed beyond lookbackFloor,
		// yet previousScheduled is still strictly after lastDate and >= startDate.
		missedOccurrences = 1;
	}

	return {
		isStale: true,
		missedOccurrences,
		previousScheduledDate: previousScheduled
	};
}

/**
 * Find up to `limit` stale active habits for a user, ordered by severity
 * (most missed scheduled occurrences first).
 */
export async function getStaleHabitsForUser(
	userId: string,
	options: { timeZone?: string | null; now?: Date; limit?: number } = {}
): Promise<StaleHabit[]> {
	const now = options.now ?? new Date();
	const timeZone = options.timeZone ?? 'UTC';
	const limit = options.limit ?? 3;
	const today = getDateOnlyInTimeZone(now, timeZone);

	const activeHabits = await db
		.select({
			id: habit.id,
			title: habit.title,
			difficulty: habit.difficulty,
			startDate: habit.startDate,
			endDate: habit.endDate,
			createdAt: habit.createdAt,
			frequencyName: habitFrequency.name,
			frequencyDays: habitFrequency.days
		})
		.from(habit)
		.leftJoin(habitFrequency, eq(habit.frequencyId, habitFrequency.id))
		.where(
			and(
				eq(habit.userId, userId),
				eq(habit.isActive, true),
				eq(habit.isArchived, false)
			)
		);

	if (activeHabits.length === 0) {
		return [];
	}

	const habitIds = activeHabits.map((h) => h.id);
	const lastCompletionRows = await db
		.select({
			habitId: habitCompletion.habitId,
			lastCompletedAt: sql<string>`MAX(${habitCompletion.completedAt})`
		})
		.from(habitCompletion)
		.where(and(eq(habitCompletion.userId, userId), inArray(habitCompletion.habitId, habitIds)))
		.groupBy(habitCompletion.habitId);

	const lastCompletionMap = new Map<string, string>();
	for (const row of lastCompletionRows) {
		if (row.lastCompletedAt) {
			lastCompletionMap.set(row.habitId, row.lastCompletedAt);
		}
	}

	const staleHabits: StaleHabit[] = [];

	for (const h of activeHabits) {
		const frequency: HabitFrequencyName =
			h.frequencyName === 'weekly' || h.frequencyName === 'custom' ? h.frequencyName : 'daily';

		let parsedDays: number[] | null = null;
		if (h.frequencyDays) {
			try {
				const parsed = JSON.parse(h.frequencyDays);
				parsedDays = Array.isArray(parsed) ? parsed : null;
			} catch {
				logger.warn('Invalid custom frequency JSON in staleHabitService', { habitId: h.id });
				parsedDays = null;
			}
		}

		const schedule: HabitSchedule = {
			frequency,
			days: parsedDays,
			startDate: (h.startDate ?? h.createdAt ?? today).slice(0, 10)
		};

		const lastCompletedAt = lastCompletionMap.get(h.id) ?? null;
		const evaluation = evaluateHabitStaleness({
			schedule,
			today,
			lastCompletedAt,
			endDate: h.endDate
		});

		if (evaluation.isStale && evaluation.previousScheduledDate) {
			const scheduledToday = isScheduledOn(today, schedule);
			const nextScheduledDate = scheduledToday ? today : getNextScheduledDate(today, schedule);
			const boundedNextScheduled =
				nextScheduledDate && h.endDate && nextScheduledDate > h.endDate.slice(0, 10)
					? null
					: nextScheduledDate;

			staleHabits.push({
				habitId: h.id,
				title: h.title,
				difficulty: h.difficulty,
				frequency,
				missedOccurrences: evaluation.missedOccurrences,
				lastCompletedAt,
				previousScheduledDate: evaluation.previousScheduledDate,
				isScheduledToday: scheduledToday,
				nextScheduledDate: boundedNextScheduled
			});
		}
	}

	staleHabits.sort((a, b) => {
		if (b.missedOccurrences !== a.missedOccurrences) {
			return b.missedOccurrences - a.missedOccurrences;
		}
		const diffDelta = DIFFICULTY_RANK[b.difficulty] - DIFFICULTY_RANK[a.difficulty];
		if (diffDelta !== 0) {
			return diffDelta;
		}
		return a.title.localeCompare(b.title);
	});

	return staleHabits.slice(0, limit);
}
