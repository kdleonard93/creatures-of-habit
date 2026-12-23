import { json } from '@sveltejs/kit';
import { and, asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { db } from '$lib/server/db';
import {
	bossEncounter,
	bossEncounterDay,
	habit,
	habitCompletion,
	habitFrequency,
	habitStreak,
	user
} from '$lib/server/db/schema';
import { requireDevUser } from '$lib/server/devGuard';
import {
	addDays,
	getDateOnlyInTimeZone,
	getPreviousScheduledDate,
	parseCustomDays,
	type HabitFrequencyName,
	type HabitSchedule
} from '$lib/shared/streaks/schedule';
import { logger } from '$lib/utils/logger';

const simulateMissedDaySchema = z.object({
	days: z.number().int().min(1).max(14).default(2),
	habitId: z.string().min(1).optional()
});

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
				return { habitsUpdated: 0, completionsShifted: 0, bossEncountersShifted: 0 };
			}

			let habitsUpdated = 0;
			let completionsShifted = 0;
			let bossEncountersShifted = 0;

			for (const row of targetHabits) {
				const frequency = (row.frequencyName as HabitFrequencyName | null) ?? 'daily';
				const currentStart = row.startDate.slice(0, 10);
				const schedule: HabitSchedule = {
					frequency,
					days: frequency === 'custom' ? parseCustomDays(row.frequencyDays) : null,
					startDate: currentStart
				};

				const minStartTarget = shiftDateByScheduledOccurrences(today, schedule, days);
				if (!minStartTarget) {
					// Skip custom habits with no configured weekdays.
					continue;
				}
				habitsUpdated++;

				// 1. Shift startDate back along the schedule so completions never predate startDate.
				const shiftedStart = shiftDateByScheduledOccurrences(currentStart, schedule, days);
				const nextStart =
					shiftedStart && frequency === 'weekly'
						? shiftedStart
						: shiftedStart && shiftedStart < minStartTarget
							? shiftedStart
							: minStartTarget;
				if (nextStart && nextStart < currentStart) {
					await tx
						.update(habit)
						.set({ startDate: nextStart })
						.where(and(eq(habit.id, row.id), eq(habit.userId, guard.user.id)));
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
			}

			// Shift the active-day and reward markers too so milestones and the daily reward
			// limit can be triggered by hand.
			const [userRow] = await tx
				.select({ lastActiveDate: user.lastActiveDate, rewardDate: user.rewardDate })
				.from(user)
				.where(eq(user.id, guard.user.id));
			if (habitsUpdated > 0 && userRow && (userRow.lastActiveDate || userRow.rewardDate)) {
				await tx
					.update(user)
					.set({
						...(userRow.lastActiveDate
							? { lastActiveDate: addDays(userRow.lastActiveDate.slice(0, 10), -days) }
							: {}),
						...(userRow.rewardDate
							? { rewardDate: addDays(userRow.rewardDate.slice(0, 10), -days) }
							: {})
					})
					.where(eq(user.id, guard.user.id));
			}

			// Shift fights and days only when a habit was shifted; the prefix avoids unique collisions.
			if (habitsUpdated > 0) {
				const userEncounters = eq(bossEncounter.userId, guard.user.id);
				const offset = `-${days} days`;
				const [countRow] = await tx.all<{ count: number }>(
					sql`SELECT count(*) AS count FROM boss_encounter WHERE user_id = ${guard.user.id}`
				);
				bossEncountersShifted = Number(countRow?.count ?? 0);
				await tx.update(bossEncounter).set({ weekStart: sql`'~' || ${bossEncounter.weekStart}` }).where(userEncounters);
				await tx.update(bossEncounter).set({ weekStart: sql`date(substr(${bossEncounter.weekStart}, 2), ${offset})` }).where(userEncounters);
				const dayScope = sql`${bossEncounterDay.encounterId} IN (SELECT id FROM boss_encounter WHERE user_id = ${guard.user.id})`;
				await tx.update(bossEncounterDay).set({ day: sql`'~' || ${bossEncounterDay.day}` }).where(dayScope);
				await tx.update(bossEncounterDay).set({ day: sql`date(substr(${bossEncounterDay.day}, 2), ${offset})` }).where(dayScope);
			}
			return { habitsUpdated, completionsShifted, bossEncountersShifted };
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
			message: `${actionLabel} for ${result.habitsUpdated} habit(s)`
		});
	} catch (error) {
		logger.error('Dev simulate-missed-day failed', {
			error: error instanceof Error ? error.message : String(error)
		});
		return json({ error: 'Failed to simulate missed day' }, { status: 500 });
	}
};
