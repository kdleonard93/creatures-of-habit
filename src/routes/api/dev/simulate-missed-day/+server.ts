import { json } from '@sveltejs/kit';
import { and, asc, eq, inArray } from 'drizzle-orm';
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
import { addDays, getDateOnlyInTimeZone } from '$lib/shared/streaks/schedule';
import { logger } from '$lib/utils/logger';

const simulateMissedDaySchema = z.object({
	days: z.number().int().min(1).max(14).default(2),
	habitId: z.string().min(1).optional()
});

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
	const minStartTarget = addDays(today, -days);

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
					frequencyName: habitFrequency.name
				})
				.from(habit)
				.leftJoin(habitFrequency, eq(habit.frequencyId, habitFrequency.id))
				.where(and(...conditions));

			if (targetHabits.length === 0) {
				return { habitsUpdated: 0, completionsShifted: 0, trackersShifted: 0 };
			}

			const targetHabitIds = targetHabits.map((row) => row.id);

			// 1. Shift startDate back when needed so the simulated missed occurrence falls on or after startDate.
			// For weekly habits, shift by multiples of 7 days so the assigned weekday never changes.
			for (const row of targetHabits) {
				const currentStart = row.startDate.slice(0, 10);
				if (currentStart > minStartTarget) {
					const shiftBy =
						row.frequencyName === 'weekly' ? Math.ceil(days / 7) * 7 : days;
					await tx
						.update(habit)
						.set({ startDate: addDays(currentStart, -shiftBy) })
						.where(and(eq(habit.id, row.id), eq(habit.userId, guard.user.id)));
				}
			}

			// 2. Shift habit_completion rows back in ascending date order to avoid unique(habit_id, completed_at) collisions.
			const completions = await tx
				.select({
					id: habitCompletion.id,
					completedAt: habitCompletion.completedAt
				})
				.from(habitCompletion)
				.where(
					and(
						eq(habitCompletion.userId, guard.user.id),
						inArray(habitCompletion.habitId, targetHabitIds)
					)
				)
				.orderBy(asc(habitCompletion.completedAt));

			for (const row of completions) {
				const shiftedDate = addDays(row.completedAt.slice(0, 10), -days);
				await tx
					.update(habitCompletion)
					.set({ completedAt: shiftedDate })
					.where(eq(habitCompletion.id, row.id));
			}

			// 3. Shift habit_streak.lastCompletedAt back by `days`.
			const streaks = await tx
				.select({
					id: habitStreak.id,
					lastCompletedAt: habitStreak.lastCompletedAt
				})
				.from(habitStreak)
				.where(
					and(
						eq(habitStreak.userId, guard.user.id),
						inArray(habitStreak.habitId, targetHabitIds)
					)
				);

			for (const row of streaks) {
				if (!row.lastCompletedAt) continue;
				const shiftedDate = addDays(row.lastCompletedAt.slice(0, 10), -days);
				await tx
					.update(habitStreak)
					.set({ lastCompletedAt: shiftedDate })
					.where(eq(habitStreak.id, row.id));
			}

			// 4. Shift daily_habit_tracker rows back in ascending date order to avoid unique(user_id, habit_id, date) collisions.
			const trackers = await tx
				.select({
					id: dailyHabitTracker.id,
					date: dailyHabitTracker.date
				})
				.from(dailyHabitTracker)
				.where(
					and(
						eq(dailyHabitTracker.userId, guard.user.id),
						inArray(dailyHabitTracker.habitId, targetHabitIds)
					)
				)
				.orderBy(asc(dailyHabitTracker.date));

			for (const row of trackers) {
				const shiftedDate = addDays(row.date.slice(0, 10), -days);
				await tx
					.update(dailyHabitTracker)
					.set({ date: shiftedDate })
					.where(eq(dailyHabitTracker.id, row.id));
			}

			return {
				habitsUpdated: targetHabits.length,
				completionsShifted: completions.length,
				trackersShifted: trackers.length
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

		const actionLabel = days === 1 ? 'Advanced 1 day' : `Simulated missed day (shifted -${days}d)`;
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
