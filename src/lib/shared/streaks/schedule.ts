/**
 * Shared habit schedule and streak rules (YYYY-MM-DD dates, 0 = Sunday).
 * See Developer Runbook, "Habits, schedules, and streaks".
 */

export type HabitFrequencyName = 'daily' | 'weekly' | 'custom';

export interface HabitSchedule {
	frequency: HabitFrequencyName;
	/** Custom weekdays (0 = Sunday). Ignored for daily and weekly. */
	days?: number[] | null;
	/** The habit start date, used to derive the weekly assigned weekday. */
	startDate: string;
}

export interface StreakState {
	currentStreak: number;
	longestStreak: number;
}

const MAX_CACHED_FORMATTERS = 64;
const dateOnlyFormatterCache = new Map<string, Intl.DateTimeFormat>();

function getDateOnlyFormatter(timeZone: string): Intl.DateTimeFormat {
	let formatter = dateOnlyFormatterCache.get(timeZone);
	if (!formatter) {
		formatter = new Intl.DateTimeFormat('en-CA', {
			timeZone,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit'
		});
		if (dateOnlyFormatterCache.size >= MAX_CACHED_FORMATTERS) {
			const oldestKey = dateOnlyFormatterCache.keys().next().value;
			if (oldestKey !== undefined) {
				dateOnlyFormatterCache.delete(oldestKey);
			}
		}
		dateOnlyFormatterCache.set(timeZone, formatter);
	}
	return formatter;
}

/**
 * Parse a JSON-encoded custom weekday array from DB storage into a sorted,
 * deduplicated list of weekday numbers (0 = Sunday .. 6 = Saturday).
 */
export function parseCustomDays(raw: string | null | undefined): number[] | null {
	if (!raw) return null;
	try {
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return null;
		const normalized = Array.from(
			new Set(
				parsed.filter(
					(value): value is number =>
						typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 6
				)
			)
		).sort((a, b) => a - b);
		return normalized;
	} catch {
		return null;
	}
}

export function toUtcDate(dateStr: string): Date {
	const [year, month, day] = dateStr.slice(0, 10).split('-').map(Number);
	return new Date(Date.UTC(year, month - 1, day));
}

export function toDateOnly(date: Date): string {
	return date.toISOString().slice(0, 10);
}

/** Returns `YYYY-MM-DD` for `date` in an IANA timezone, falling back to UTC. See Developer Runbook, "Timezone day keys via en-CA". */
export function getDateOnlyInTimeZone(date: Date, timeZone?: string): string {
	if (!timeZone) {
		return toDateOnly(date);
	}
	try {
		return getDateOnlyFormatter(timeZone).format(date);
	} catch {
		return toDateOnly(date);
	}
}

/** Returns 24-hour `HH:MM` for `date` in an IANA timezone, falling back to UTC. */
export function getTimeInTimeZone(date: Date, timeZone: string): string {
	try {
		return new Intl.DateTimeFormat('en-GB', {
			timeZone,
			hour: '2-digit',
			minute: '2-digit',
			hourCycle: 'h23'
		}).format(date);
	} catch {
		return date.toISOString().slice(11, 16);
	}
}

export function addDays(dateStr: string, days: number): string {
	const date = toUtcDate(dateStr);
	date.setUTCDate(date.getUTCDate() + days);
	return toDateOnly(date);
}

export function getWeekday(dateStr: string): number {
	return toUtcDate(dateStr).getUTCDay();
}

export function getAssignedWeekday(schedule: HabitSchedule): number {
	return getWeekday(schedule.startDate);
}

/** Whether the habit is scheduled (due) on the given date. */
export function isScheduledOn(dateStr: string, schedule: HabitSchedule): boolean {
	switch (schedule.frequency) {
		case 'daily':
			return true;
		case 'weekly':
			return getWeekday(dateStr) === getAssignedWeekday(schedule);
		case 'custom':
			return (schedule.days ?? []).includes(getWeekday(dateStr));
		default:
			return true;
	}
}

/** The most recent scheduled date strictly before `dateStr`, or null. */
export function getPreviousScheduledDate(
	dateStr: string,
	schedule: HabitSchedule
): string | null {
	switch (schedule.frequency) {
		case 'daily':
			return addDays(dateStr, -1);
		case 'weekly': {
			const assigned = getAssignedWeekday(schedule);
			let delta = (getWeekday(dateStr) - assigned + 7) % 7;
			if (delta === 0) delta = 7;
			return addDays(dateStr, -delta);
		}
		case 'custom': {
			const days = schedule.days ?? [];
			if (days.length === 0) return null;
			for (let i = 1; i <= 7; i++) {
				const candidate = addDays(dateStr, -i);
				if (days.includes(getWeekday(candidate))) return candidate;
			}
			return null;
		}
		default:
			return null;
	}
}

/** The next scheduled date strictly after `dateStr`, or null. */
export function getNextScheduledDate(dateStr: string, schedule: HabitSchedule): string | null {
	switch (schedule.frequency) {
		case 'daily':
			return addDays(dateStr, 1);
		case 'weekly': {
			const assigned = getAssignedWeekday(schedule);
			let delta = (assigned - getWeekday(dateStr) + 7) % 7;
			if (delta === 0) delta = 7;
			return addDays(dateStr, delta);
		}
		case 'custom': {
			const days = schedule.days ?? [];
			if (days.length === 0) return null;
			for (let i = 1; i <= 7; i++) {
				const candidate = addDays(dateStr, i);
				if (days.includes(getWeekday(candidate))) return candidate;
			}
			return null;
		}
		default:
			return null;
	}
}

/**
 * Compute the streak after completing a habit today.
 *
 * The streak advances only when the previous completion landed on the previous
 * scheduled occurrence. Any gap (a missed scheduled day) resets it to 1.
 */
export function computeStreakUpdate(input: {
	schedule: HabitSchedule;
	today: string;
	lastCompletedDate: string | null;
	state: StreakState;
}): StreakState {
	const { schedule, today, lastCompletedDate, state } = input;

	let currentStreak: number;
	if (!lastCompletedDate) {
		currentStreak = 1;
	} else if (lastCompletedDate > today) {
		// Traveling west can move "today" back a day. Keep the streak, but do not extend it.
		currentStreak = Math.max(1, state.currentStreak);
	} else {
		const previous = getPreviousScheduledDate(today, schedule);
		currentStreak = previous && lastCompletedDate === previous ? state.currentStreak + 1 : 1;
	}

	return {
		currentStreak,
		longestStreak: Math.max(state.longestStreak, currentStreak)
	};
}

/**
 * Derive the effective active streak for display without mutating storage.
 *
 * A stored streak remains active only if the habit was completed today (or later,
 * after traveling west) or on
 * the most recent scheduled date before today. Once a scheduled occurrence is
 * missed, the effective streak is 0 (matching the reset that computeStreakUpdate
 * will apply on the next completion).
 */
export function getEffectiveCurrentStreak(
	storedStreak: number,
	lastCompletedAt: string | null | undefined,
	schedule: HabitSchedule,
	today: string
): number {
	if (storedStreak <= 0 || !lastCompletedAt) {
		return 0;
	}

	const lastDate = lastCompletedAt.slice(0, 10);
	// Later than today happens when the user travels west across a date boundary.
	if (lastDate >= today) {
		return storedStreak;
	}

	const previous = getPreviousScheduledDate(today, schedule);
	return previous !== null && lastDate === previous ? storedStreak : 0;
}
