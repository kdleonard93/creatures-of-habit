import { json } from '@sveltejs/kit';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { db } from '$lib/server/db';
import {
	dailyHabitTracker,
	habit,
	habitCompletion,
	habitFrequency,
	habitStreak
} from '$lib/server/db/schema';
import { requireDevUser } from '$lib/server/devGuard';
import {
	addDays,
	getDateOnlyInTimeZone,
	getPreviousScheduledDate,
	type HabitFrequencyName,
	type HabitSchedule
} from '$lib/shared/streaks/schedule';
import { logger } from '$lib/utils/logger';

const simulateMissedDaySchema = z.object({
	days: z.number().int().min(1).max(14).default(2),
	habitId: z.string().min(1).optional()
});

function parseCustomDays(raw: string | null): number[] | null {
	if (!raw) return null;
	try {
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed) ? parsed.filter((d): d is number => typeof d === 'number') : null;
	} catch {
		return null;
	}
}

/**
 * Shift a YYYY-MM-DD date backwards by `occurrences` scheduled slots so daily,
 * weekly, and custom-weekday habits all remain aligned with their schedule.
 */
function shiftDateByScheduledOccurrences(
	dateStr: string,
	schedule: HabitSchedule,
	occurrences: number
): string | null {
	if (schedule.frequency === 'daily') {
		return addDays(dateStr, -occurrences);
	}
	if (schedule.frequency === 'weekly') {
		return addDays(dateStr, -7 * occurrences);
	}
	let cursor = dateStr;
	for (let step = 0; step < occurrences; step++) {
		const prev = getPreviousScheduledDate(cursor, schedule);
		if (!prev) return null;
		cursor = prev;
	}
	return cursor;
}

export const POST: RequestHandler = async (event) => {
	const guard = await requireDevUser(event);
	if (!guard.ok) return guard.response;

	let rawBody: unknown = {};
	try {
		const text = await event.request.text();
		if (text.trim().length > 0) {
			rawBody = JSON.parse(text);
		}
	} catch {
		return json({ error: 'Invalid JSON body' }, { status: 400 });
	}

	const parsed = simulateMissedDaySchema.safeParse(rawBody);
	if (!parsed.success) {
		return json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 });
	}

	const { days, habitId } = parsed.data;
	const timeZone = guard.user.timezone ?? 'UTC';
	const today = getDateOnlyInTimeZone(new Date(), timeZone);

	try {
		const result = await db.transaction(async (tx) => {
			const conditions = [
				eq(habit.userId, guard.user.id),
				eq(habit.isArchived, false),
				eq(habit.isActive, true)
			];
			if (habitId) {
				conditions.push(eq(habit.id, habitId));
			}

			const targetHabits = await tx
				.select({
					id: habit.id,
					startDate: habit.startDate,
					frequencyName: habitFrequency.name,
					frequencyDays: habitFrequency.days
				})
				.from(habit)
				.leftJoin(habitFrequency, eq(habit.frequencyId, habitFrequency.id))
				.where(and(...conditions));

			if (targetHabits.length === 0) {
				return { habitsUpdated: 0, completionsShifted: 0, trackersShifted: 0 };
			}

			let habitsUpdated = 0;
			let completionsShifted = 0;
			let trackersShifted = 0;

			for (const row of targetHabits) {
				const frequency = (row.frequencyName as HabitFrequencyName | null) ?? 'daily';
				const schedule: HabitSchedule = {
					frequency,
					days: frequency === 'custom' ? parseCustomDays(row.frequencyDays) : null,
					startDate: row.startDate.slice(0, 10)
				};

				const minStartTarget = shiftDateByScheduledOccurrences(today, schedule, days);
				if (!minStartTarget) {
					// Skip custom habits with no configured weekdays.
					continue;
				}
				habitsUpdated++;

				// 1. Shift startDate back when needed while preserving weekly assigned weekday.
				const currentStart = row.startDate.slice(0, 10);
				if (currentStart > minStartTarget) {
					const nextStart =
						frequency === 'weekly'
							? shiftDateByScheduledOccurrences(currentStart, schedule, days)
							: minStartTarget;
					if (nextStart) {
						await tx
							.update(habit)
							.set({ startDate: nextStart })
							.where(and(eq(habit.id, row.id), eq(habit.userId, guard.user.id)));
					}
				}

				// 2. Shift habit_completion rows back in ascending date order along the habit's schedule.
				const completions = await tx
					.select({
						id: habitCompletion.id,
						completedAt: habitCompletion.completedAt
					})
					.from(habitCompletion)
					.where(
						and(
							eq(habitCompletion.userId, guard.user.id),
							eq(habitCompletion.habitId, row.id)
						)
					)
					.orderBy(asc(habitCompletion.completedAt));

				const usedCompletionDates = new Set<string>();
				for (const item of completions) {
					const shiftedDate = shiftDateByScheduledOccurrences(
						item.completedAt.slice(0, 10),
						schedule,
						days
					);
					if (!shiftedDate) continue;
					if (usedCompletionDates.has(shiftedDate)) {
						// Avoid unique collision if legacy unscheduled completion collapses onto an earlier slot.
						await tx.delete(habitCompletion).where(eq(habitCompletion.id, item.id));
						continue;
					}
					usedCompletionDates.add(shiftedDate);
					await tx
						.update(habitCompletion)
						.set({ completedAt: shiftedDate })
						.where(eq(habitCompletion.id, item.id));
					completionsShifted++;
				}

				// 3. Shift habit_streak.lastCompletedAt back along the habit's schedule.
				const streaks = await tx
					.select({
						id: habitStreak.id,
						lastCompletedAt: habitStreak.lastCompletedAt
					})
					.from(habitStreak)
					.where(and(eq(habitStreak.userId, guard.user.id), eq(habitStreak.habitId, row.id)));

				for (const item of streaks) {
					if (!item.lastCompletedAt) continue;
					const shiftedDate = shiftDateByScheduledOccurrences(
						item.lastCompletedAt.slice(0, 10),
						schedule,
						days
					);
					if (!shiftedDate) continue;
					await tx
						.update(habitStreak)
						.set({ lastCompletedAt: shiftedDate })
						.where(eq(habitStreak.id, item.id));
				}

				// 4. Shift daily_habit_tracker rows back in ascending date order along the habit's schedule.
				const trackers = await tx
					.select({
						id: dailyHabitTracker.id,
						date: dailyHabitTracker.date,
						completed: dailyHabitTracker.completed
					})
					.from(dailyHabitTracker)
					.where(
						and(
							eq(dailyHabitTracker.userId, guard.user.id),
							eq(dailyHabitTracker.habitId, row.id)
						)
					)
					.orderBy(asc(dailyHabitTracker.date));

				const usedTrackerByDate = new Map<string, { id: string; completed: boolean }>();
				for (const item of trackers) {
					const shiftedDate = shiftDateByScheduledOccurrences(
						item.date.slice(0, 10),
						schedule,
						days
					);
					if (!shiftedDate) continue;
					const existing = usedTrackerByDate.get(shiftedDate);
					if (existing) {
						// Merge colliding tracker states with logical OR so a completed row is never lost.
						if (item.completed && !existing.completed) {
							await tx
								.update(dailyHabitTracker)
								.set({ completed: true })
								.where(eq(dailyHabitTracker.id, existing.id));
							existing.completed = true;
						}
						await tx.delete(dailyHabitTracker).where(eq(dailyHabitTracker.id, item.id));
						continue;
					}
					usedTrackerByDate.set(shiftedDate, { id: item.id, completed: item.completed });
					await tx
						.update(dailyHabitTracker)
						.set({ date: shiftedDate })
						.where(eq(dailyHabitTracker.id, item.id));
					trackersShifted++;
				}
			}

			return {
				habitsUpdated,
				completionsShifted,
				trackersShifted
			};
		});

		if (result.habitsUpdated === 0) {
			return json(
				{
					ok: false,
					error: habitId ? 'Active habit not found' : 'No active habits found to shift'
				},
				{ status: 404 }
			);
		}

		const actionLabel =
			days === 1 ? 'Advanced 1 scheduled occurrence' : `Simulated missed day (-${days} occurrences)`;
		return json({
			ok: true,
			days,
			...result,
			message: `${actionLabel} across ${result.habitsUpdated} habit(s)`
		});
	} catch (error) {
		logger.error('Dev simulate-missed-day failed', {
			error: error instanceof Error ? error.message : String(error)
		});
		return json({ error: 'Failed to shift habit history' }, { status: 500 });
	}
};
