/** Habit active-status helpers backed by `$lib/shared/streaks/schedule`. See Developer Runbook, "Habits, schedules, and streaks". */

import type { HabitFrequency } from '$lib/types';
import {
	isScheduledOn,
	getNextScheduledDate,
	getDateOnlyInTimeZone,
	type HabitSchedule,
	type HabitFrequencyName
} from '$lib/shared/streaks/schedule';

export interface HabitStatusInfo {
	isActiveToday: boolean;
	completedToday: boolean;
	nextActiveDate: string | null;
	daysUntilActive: number;
	availabilityMessage: string;
}

interface HabitData {
	frequency: HabitFrequency | null;
	customFrequency?: { days: number[] } | null;
	createdAt?: string;
	startDate?: string;
	endDate?: string | null;
	isActive?: boolean;
}

interface CompletionData {
	completedAt: string;
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MS_PER_DAY = 1000 * 60 * 60 * 24;

function toSchedule(habit: HabitData): HabitSchedule {
	const frequency = (habit.frequency ?? 'daily') as HabitFrequencyName;
	const days = Array.isArray(habit.customFrequency?.days) ? habit.customFrequency.days : null;
	const startDate = (habit.startDate ?? habit.createdAt ?? '1970-01-01').slice(0, 10);
	return { frequency, days, startDate };
}

function getStartDateOnly(habit: HabitData): string | null {
	return habit.startDate ? habit.startDate.slice(0, 10) : null;
}

function getEndDateOnly(habit: HabitData): string | null {
	return habit.endDate ? habit.endDate.slice(0, 10) : null;
}

function completedOn(lastCompletion: CompletionData | null, dateStr: string): boolean {
	return Boolean(lastCompletion && lastCompletion.completedAt.slice(0, 10) === dateStr);
}

function computeNextActiveDateForDay(
	habit: HabitData,
	schedule: HabitSchedule,
	today: string,
	isCompletedToday: boolean
): string | null {
	if (habit.isActive === false) {
		return null;
	}

	const startDate = getStartDateOnly(habit);
	const endDate = getEndDateOnly(habit);

	if (endDate && today > endDate) {
		return null;
	}

	if (startDate && today < startDate) {
		const firstDue = isScheduledOn(startDate, schedule)
			? startDate
			: getNextScheduledDate(startDate, schedule);
		if (!firstDue || (endDate && firstDue > endDate)) {
			return null;
		}
		return firstDue;
	}

	if (!isScheduledOn(today, schedule) || isCompletedToday) {
		const next = getNextScheduledDate(today, schedule);
		if (!next || (endDate && next > endDate)) {
			return null;
		}
		return next;
	}

	return null;
}

function computeDaysBetween(today: string, nextDateString: string | null): number {
	if (nextDateString === null) {
		return -1;
	}
	const nextMs = new Date(`${nextDateString}T00:00:00Z`).getTime();
	const todayMs = new Date(`${today}T00:00:00Z`).getTime();
	return Math.max(0, Math.round((nextMs - todayMs) / MS_PER_DAY));
}

function computeAvailabilityMessage(
	habit: HabitData,
	schedule: HabitSchedule,
	today: string,
	isScheduledToday: boolean,
	isCompletedToday: boolean,
	daysUntil: number
): string {
	if (habit.isActive === false) {
		return 'Habit is inactive';
	}

	const endDate = getEndDateOnly(habit);
	if (endDate && today > endDate) {
		return 'Habit has ended';
	}

	if (isScheduledToday && !isCompletedToday) {
		return '';
	}

	if (daysUntil === -1) {
		return endDate ? 'No upcoming dates' : '';
	}

	const startDate = getStartDateOnly(habit);
	if (!startDate || today >= startDate) {
		if (schedule.frequency === 'custom' && schedule.days && schedule.days.length > 0) {
			const names = [...schedule.days].sort((a, b) => a - b).map((day) => DAY_NAMES[day]);
			return `Available on: ${names.join(', ')}`;
		}
	}

	if (daysUntil <= 1) {
		return 'Available in 1 day';
	}
	return `Available in ${daysUntil} days`;
}

function isScheduledForDay(habit: HabitData, schedule: HabitSchedule, today: string): boolean {
	if (habit.isActive === false) {
		return false;
	}

	const startDate = getStartDateOnly(habit);
	if (startDate && today < startDate) {
		return false;
	}

	const endDate = getEndDateOnly(habit);
	if (endDate && today > endDate) {
		return false;
	}

	return isScheduledOn(today, schedule);
}

/** Whether the habit is eligible and scheduled (due) on the given day. */
export function isHabitActiveToday(
	habit: HabitData,
	_lastCompletion: CompletionData | null,
	currentDate: Date = new Date(),
	timeZone = 'UTC'
): boolean {
	const today = getDateOnlyInTimeZone(currentDate, timeZone);
	return isScheduledForDay(habit, toSchedule(habit), today);
}

/**
 * The next date the habit is due, or null when it is due now (scheduled today
 * and not yet completed) or has no upcoming eligible date.
 */
export function getNextActiveDate(
	habit: HabitData,
	lastCompletion: CompletionData | null,
	currentDate: Date = new Date(),
	timeZone = 'UTC'
): string | null {
	const today = getDateOnlyInTimeZone(currentDate, timeZone);
	return computeNextActiveDateForDay(
		habit,
		toSchedule(habit),
		today,
		completedOn(lastCompletion, today)
	);
}

export function getDaysUntilActive(
	habit: HabitData,
	lastCompletion: CompletionData | null,
	currentDate: Date = new Date(),
	timeZone = 'UTC'
): number {
	const today = getDateOnlyInTimeZone(currentDate, timeZone);
	const nextDateString = computeNextActiveDateForDay(
		habit,
		toSchedule(habit),
		today,
		completedOn(lastCompletion, today)
	);
	return computeDaysBetween(today, nextDateString);
}

export function formatAvailabilityMessage(
	habit: HabitData,
	lastCompletion: CompletionData | null,
	currentDate: Date = new Date(),
	timeZone = 'UTC'
): string {
	const today = getDateOnlyInTimeZone(currentDate, timeZone);
	const schedule = toSchedule(habit);
	const isCompletedToday = completedOn(lastCompletion, today);
	const isScheduledToday = isScheduledForDay(habit, schedule, today);
	const nextActiveDate = computeNextActiveDateForDay(habit, schedule, today, isCompletedToday);
	const daysUntil = computeDaysBetween(today, nextActiveDate);
	return computeAvailabilityMessage(
		habit,
		schedule,
		today,
		isScheduledToday,
		isCompletedToday,
		daysUntil
	);
}

export function getHabitStatus(
	habit: HabitData,
	lastCompletion: CompletionData | null,
	completedToday: boolean,
	currentDate: Date = new Date(),
	timeZone = 'UTC'
): HabitStatusInfo {
	const today = getDateOnlyInTimeZone(currentDate, timeZone);
	const schedule = toSchedule(habit);
	const isScheduledToday = isScheduledForDay(habit, schedule, today);
	const isCompletedToday = completedToday || completedOn(lastCompletion, today);
	const nextActiveDate = computeNextActiveDateForDay(habit, schedule, today, isCompletedToday);
	const daysUntilActive = computeDaysBetween(today, nextActiveDate);
	const availabilityMessage = computeAvailabilityMessage(
		habit,
		schedule,
		today,
		isScheduledToday,
		isCompletedToday,
		daysUntilActive
	);

	return {
		isActiveToday: isScheduledToday && !completedToday,
		completedToday,
		nextActiveDate,
		daysUntilActive,
		availabilityMessage
	};
}
