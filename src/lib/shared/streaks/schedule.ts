/**
 * Habit scheduling and streak logic.
 *
 * Confirmed rules (see docs/domain-rules.md):
 * - A streak is per habit and resets to 0 when a scheduled occurrence is missed.
 * - daily: every day. weekly: the same weekday each week (derived from the
 *   habit start date). custom: every assigned weekday.
 * - Completing a habit on a non-scheduled day does not advance the streak and
 *   is rejected by the completion endpoint.
 *
 * Dates are UTC calendar dates in `YYYY-MM-DD` form, matching storage. Weekday
 * numbers use JavaScript convention (0 = Sunday).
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

export function toUtcDate(dateStr: string): Date {
	const [year, month, day] = dateStr.split('-').map(Number);
	return new Date(Date.UTC(year, month - 1, day));
}

export function toDateOnly(date: Date): string {
	return date.toISOString().slice(0, 10);
}

/**
 * The calendar date (`YYYY-MM-DD`) of `date` in the given IANA time zone.
 *
 * Uses `Intl.DateTimeFormat('en-CA', ...)`, whose output is in ISO order, so a
 * user's local day is computed without any manual offset math. Falls back to the
 * UTC date when the zone is missing or not a valid IANA zone, which keeps the
 * previous UTC behavior for callers that have no user zone. See C-3.
 */
export function getDateOnlyInTimeZone(date: Date, timeZone?: string): string {
	if (!timeZone) {
		return toDateOnly(date);
	}
	try {
		return new Intl.DateTimeFormat('en-CA', {
			timeZone,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit'
		}).format(date);
	} catch {
		return toDateOnly(date);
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
 * A stored streak remains active only if the habit was completed today or on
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
	if (lastDate === today) {
		return storedStreak;
	}

	const previous = getPreviousScheduledDate(today, schedule);
	return previous !== null && lastDate === previous ? storedStreak : 0;
}
