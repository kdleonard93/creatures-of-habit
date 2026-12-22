import { describe, it, expect } from 'vitest';
import { getHabitStatus } from '$lib/utils/habitStatus';

// 2026-01-05 is a Monday, 2026-01-06 a Tuesday, 2026-01-09 a Friday.
const MONDAY = new Date('2026-01-05T12:00:00Z');
const TUESDAY = new Date('2026-01-06T12:00:00Z');
const FRIDAY = new Date('2026-01-09T12:00:00Z');
const SATURDAY = new Date('2026-01-10T12:00:00Z');

const dailyHabit = { frequency: 'daily' as const, startDate: '2026-01-01' };
const weeklyHabit = { frequency: 'weekly' as const, startDate: '2026-01-05' };
const customHabit = {
	frequency: 'custom' as const,
	customFrequency: { days: [1, 5] },
	startDate: '2026-01-01'
};

type HabitInput = Parameters<typeof getHabitStatus>[0];
type CompletionInput = Parameters<typeof getHabitStatus>[1];

const status = (habit: HabitInput, last: CompletionInput, now: Date, timeZone?: string) =>
	getHabitStatus(habit, last, false, now, timeZone);

describe('habit status (schedule based)', () => {
	describe('daily', () => {
		it('is active every day when not completed', () => {
			expect(status(dailyHabit, null, MONDAY).isActiveToday).toBe(true);
			expect(status(dailyHabit, null, TUESDAY).isActiveToday).toBe(true);
			expect(getHabitStatus(dailyHabit, null, false, MONDAY).isActiveToday).toBe(true);
		});

		it('is not active once completed today, and the next date is tomorrow', () => {
			const status = getHabitStatus(dailyHabit, null, true, MONDAY);
			expect(status.isActiveToday).toBe(false);
			expect(status.nextActiveDate).toBe('2026-01-06');
			expect(status.daysUntilActive).toBe(1);
		});
	});

	describe('missing frequency defaults to daily', () => {
		it('is active every day', () => {
			expect(status({ frequency: null }, null, TUESDAY).isActiveToday).toBe(true);
		});
	});

	describe('weekly', () => {
		it('is active only on the weekday derived from the start date', () => {
			expect(status(weeklyHabit, null, MONDAY).isActiveToday).toBe(true);
			expect(status(weeklyHabit, null, TUESDAY).isActiveToday).toBe(false);
		});

		it('points to the next assigned weekday when completed', () => {
			const status = getHabitStatus(weeklyHabit, null, true, MONDAY);
			expect(status.isActiveToday).toBe(false);
			expect(status.nextActiveDate).toBe('2026-01-12');
			expect(status.daysUntilActive).toBe(7);
		});

		it('points to the next assigned weekday when viewed off-schedule', () => {
			const status = getHabitStatus(weeklyHabit, null, false, TUESDAY);
			expect(status.isActiveToday).toBe(false);
			expect(status.nextActiveDate).toBe('2026-01-12');
		});
	});

	describe('custom', () => {
		it('is active only on the assigned weekdays', () => {
			expect(status(customHabit, null, MONDAY).isActiveToday).toBe(true);
			expect(status(customHabit, null, FRIDAY).isActiveToday).toBe(true);
			expect(status(customHabit, null, TUESDAY).isActiveToday).toBe(false);
			expect(status(customHabit, null, SATURDAY).isActiveToday).toBe(false);
		});

		it('points to the next assigned weekday', () => {
			expect(status(customHabit, null, TUESDAY).nextActiveDate).toBe('2026-01-09');
			expect(status(customHabit, null, TUESDAY).daysUntilActive).toBe(3);
			expect(status(customHabit, null, TUESDAY).availabilityMessage).toBe('Available on: Mon, Fri');
		});

		it('points to the next assigned weekday after completing on an assigned day', () => {
			const status = getHabitStatus(customHabit, null, true, MONDAY);
			expect(status.isActiveToday).toBe(false);
			expect(status.nextActiveDate).toBe('2026-01-09');
		});
	});

	describe('edge cases', () => {
		it('a custom habit with no days is never active', () => {
			const empty = { frequency: 'custom' as const, customFrequency: { days: [] }, startDate: '2026-01-01' };
			expect(status(empty, null, MONDAY).isActiveToday).toBe(false);
			expect(status(empty, null, MONDAY).nextActiveDate).toBeNull();
		});

		it('reports an availability message of one day for a future weekday', () => {
			const tuesday = { frequency: 'weekly' as const, startDate: '2026-01-06' };
			const message = status(tuesday, null, MONDAY).availabilityMessage;
			expect(message).toBe('Available in 1 day');
		});
	});

	describe('eligibility bounds (isActive, startDate, endDate)', () => {
		it('marks a habit starting in the future as inactive today with nextActiveDate on startDate', () => {
			const futureDaily = { frequency: 'daily' as const, startDate: '2026-01-06' };
			const status = getHabitStatus(futureDaily, null, false, MONDAY);
			expect(status.isActiveToday).toBe(false);
			expect(status.nextActiveDate).toBe('2026-01-06');
			expect(status.daysUntilActive).toBe(1);
			expect(status.availabilityMessage).toBe('Available in 1 day');
		});

		it('marks an inactive habit as unavailable with no next date', () => {
			const paused = { frequency: 'daily' as const, startDate: '2026-01-01', isActive: false };
			const status = getHabitStatus(paused, null, false, MONDAY);
			expect(status.isActiveToday).toBe(false);
			expect(status.nextActiveDate).toBeNull();
			expect(status.availabilityMessage).toBe('Habit is inactive');
		});

		it('marks an ended habit as unavailable with no next date', () => {
			const ended = {
				frequency: 'daily' as const,
				startDate: '2026-01-01',
				endDate: '2026-01-04'
			};
			const status = getHabitStatus(ended, null, false, MONDAY);
			expect(status.isActiveToday).toBe(false);
			expect(status.nextActiveDate).toBeNull();
			expect(status.availabilityMessage).toBe('Habit has ended');
		});

		it('returns no nextActiveDate after completing on endDate', () => {
			const endingToday = {
				frequency: 'daily' as const,
				startDate: '2026-01-01',
				endDate: '2026-01-05'
			};
			const status = getHabitStatus(endingToday, null, true, MONDAY);
			expect(status.isActiveToday).toBe(false);
			expect(status.nextActiveDate).toBeNull();
			expect(status.availabilityMessage).toBe('No upcoming dates');
		});

		it('returns no nextActiveDate and reports No upcoming dates when next scheduled date falls past endDate', () => {
			// Weekly Monday habit ending Thursday Jan 8: checked on Tuesday Jan 6 (before endDate),
			// next Monday Jan 12 is past endDate.
			const endingBeforeNext = {
				frequency: 'weekly' as const,
				startDate: '2026-01-05',
				endDate: '2026-01-08'
			};
			const status = getHabitStatus(endingBeforeNext, null, false, TUESDAY);
			expect(status.isActiveToday).toBe(false);
			expect(status.nextActiveDate).toBeNull();
			expect(status.availabilityMessage).toBe('No upcoming dates');
		});
	});

	describe('time zone', () => {
		// 2026-01-06T02:00:00Z is Tuesday in UTC but still Monday in America/Chicago.
		const boundary = new Date('2026-01-06T02:00:00Z');
		// A habit due on Tuesday: UTC sees it as due, the local zone does not yet.
		const customTuesday = {
			frequency: 'custom' as const,
			customFrequency: { days: [2] },
			startDate: '2026-01-01'
		};

		it('computes the scheduled day in the user time zone where it differs from UTC', () => {
			expect(status(customTuesday, null, boundary, 'UTC').isActiveToday).toBe(true);
			expect(status(customTuesday, null, boundary, 'America/Chicago').isActiveToday).toBe(false);
		});

		it('points to the next assigned day relative to the local date', () => {
			// Local Monday: the next Tuesday is 2026-01-06.
			expect(status(customTuesday, null, boundary, 'America/Chicago').nextActiveDate).toBe(
				'2026-01-06'
			);
			expect(status(customTuesday, null, boundary, 'America/Chicago').daysUntilActive).toBe(1);
			// UTC Tuesday with no completion is due now.
			expect(status(customTuesday, null, boundary, 'UTC').nextActiveDate).toBeNull();
		});

		it('reports an active status in UTC but not in the local zone', () => {
			expect(getHabitStatus(customTuesday, null, false, boundary, 'UTC').isActiveToday).toBe(true);
			expect(
				getHabitStatus(customTuesday, null, false, boundary, 'America/Chicago').isActiveToday
			).toBe(false);
		});
	});
});
