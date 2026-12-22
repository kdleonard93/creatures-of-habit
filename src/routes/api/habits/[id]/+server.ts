import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';
import { db } from '$lib/server/db';
import { habit, habitFrequency } from '$lib/server/db/schema';
import { and, eq } from 'drizzle-orm';
import {
	habitWriteSchema,
	habitArchiveSchema,
	firstZodMessage
} from '$lib/server/validation/habit';
import { categoryBelongsToUser } from '$lib/server/services/habitService';
import { parseCustomDays } from '$lib/shared/streaks/schedule';
import { formatSqliteTimestamp } from '$lib/utils/date';
import { captureServerException } from '$lib/server/observability';
import { logger } from '$lib/utils/logger';

function isArchiveOnlyBody(body: unknown): boolean {
	return (
		typeof body === 'object' &&
		body !== null &&
		Object.keys(body).length === 1 &&
		'isArchived' in body
	);
}

function sameDays(a: number[] | null, b: number[] | null): boolean {
	if (!a && !b) return true;
	if (!a || !b || a.length !== b.length) return false;
	return a.every((value, idx) => value === b[idx]);
}

// GET - Fetch a single habit
export const GET = (async (event) => {
	const { locals, params } = event;
	const session = await locals.auth();

	if (!session?.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	await rateLimit(event, RateLimitPresets.API, perUserKey('habits'));

	try {
		const [foundHabit] = await db
			.select()
			.from(habit)
			.where(and(eq(habit.id, params.id), eq(habit.userId, session.user.id)));

		if (!foundHabit) {
			return json({ error: 'Habit not found' }, { status: 404 });
		}

		return json({ habit: foundHabit });
	} catch (error) {
		logger.error('Error fetching habit', {
			userId: session.user.id,
			habitId: params.id,
			error: error instanceof Error ? error.message : String(error)
		});
		captureServerException(error, { operation: 'habits.get' });
		return json({ error: 'Failed to fetch habit' }, { status: 500 });
	}
}) satisfies RequestHandler;

// PUT - Update a habit
export const PUT = (async (event) => {
	const { locals, params, request } = event;
	const session = await locals.auth();

	if (!session?.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	await rateLimit(event, RateLimitPresets.API, perUserKey('habit-write'));

	const userId = session.user.id;

	try {
		let body: unknown;
		try {
			body = await request.json();
		} catch {
			return json({ error: 'Invalid JSON body' }, { status: 400 });
		}

		// Simple archive / restore branch
		if (isArchiveOnlyBody(body)) {
			const archive = habitArchiveSchema.safeParse(body);
			if (!archive.success) {
				return json({ error: 'isArchived must be a boolean' }, { status: 400 });
			}

			const [updatedHabit] = await db
				.update(habit)
				.set({
					isArchived: archive.data.isArchived,
					updatedAt: formatSqliteTimestamp()
				})
				.where(and(eq(habit.id, params.id), eq(habit.userId, userId)))
				.returning();

			if (!updatedHabit) {
				return json({ error: 'Habit not found' }, { status: 404 });
			}

			return json({ habit: updatedHabit });
		}

		// Full habit update
		const parsed = habitWriteSchema.safeParse(body);
		if (!parsed.success) {
			return json({ error: firstZodMessage(parsed.error) }, { status: 400 });
		}
		const habitData = parsed.data;

		if (habitData.categoryId && !(await categoryBelongsToUser(habitData.categoryId, userId))) {
			return json({ error: 'Category not found' }, { status: 400 });
		}

		const updatedHabit = await db.transaction(async (tx) => {
			const [existing] = await tx
				.select({
					id: habit.id,
					frequencyId: habit.frequencyId,
					frequencyName: habitFrequency.name,
					frequencyDays: habitFrequency.days
				})
				.from(habit)
				.leftJoin(habitFrequency, eq(habit.frequencyId, habitFrequency.id))
				.where(and(eq(habit.id, params.id), eq(habit.userId, userId)));

			if (!existing) {
				return null;
			}

			const existingFreqName = existing.frequencyName ?? 'daily';
			const existingDays = parseCustomDays(existing.frequencyDays);
			const incomingDays =
				habitData.frequency === 'custom' ? (habitData.customFrequency?.days ?? []) : null;

			let frequencyId: string | null = existing.frequencyId;
			let frequencyToDelete: string | null = null;

			if (existingFreqName === habitData.frequency && sameDays(existingDays, incomingDays)) {
				// Frequency unchanged: preserve existing habit_frequency row to avoid write churn.
				frequencyId = existing.frequencyId;
			} else if (habitData.frequency === 'daily') {
				frequencyId = null;
				frequencyToDelete = existing.frequencyId;
			} else if (existing.frequencyId) {
				// Update existing frequency row in place so concurrent reads never see a missing FK.
				await tx
					.update(habitFrequency)
					.set({
						name: habitData.frequency,
						days: habitData.frequency === 'custom' ? JSON.stringify(incomingDays ?? []) : null
					})
					.where(eq(habitFrequency.id, existing.frequencyId));
				frequencyId = existing.frequencyId;
			} else {
				const [inserted] = await tx
					.insert(habitFrequency)
					.values({
						name: habitData.frequency,
						days: habitData.frequency === 'custom' ? JSON.stringify(incomingDays ?? []) : null
					})
					.returning();
				frequencyId = inserted.id;
			}

			const [updated] = await tx
				.update(habit)
				.set({
					title: habitData.title,
					description: habitData.description ?? null,
					categoryId: habitData.categoryId ?? null,
					frequencyId,
					difficulty: habitData.difficulty,
					startDate: habitData.startDate,
					endDate: habitData.endDate ?? null,
					updatedAt: formatSqliteTimestamp()
				})
				.where(and(eq(habit.id, params.id), eq(habit.userId, userId)))
				.returning();

			if (frequencyToDelete) {
				await tx.delete(habitFrequency).where(eq(habitFrequency.id, frequencyToDelete));
			}

			return updated ?? null;
		});

		if (!updatedHabit) {
			return json({ error: 'Habit not found' }, { status: 404 });
		}

		return json({ habit: updatedHabit });
	} catch (error) {
		logger.error('Error updating habit', {
			userId,
			habitId: params.id,
			error: error instanceof Error ? error.message : String(error)
		});
		captureServerException(error, { operation: 'habits.update' });
		return json({ error: 'Failed to update habit' }, { status: 500 });
	}
}) satisfies RequestHandler;

// DELETE - Soft delete a habit
export const DELETE = (async (event) => {
	const { locals, params } = event;
	const session = await locals.auth();

	if (!session?.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	await rateLimit(event, RateLimitPresets.API, perUserKey('habit-write'));

	try {
		await db
			.update(habit)
			.set({
				isArchived: true,
				updatedAt: formatSqliteTimestamp()
			})
			.where(and(eq(habit.id, params.id), eq(habit.userId, session.user.id)));

		return json({ success: true });
	} catch (error) {
		logger.error('Error deleting habit', {
			userId: session.user.id,
			habitId: params.id,
			error: error instanceof Error ? error.message : String(error)
		});
		captureServerException(error, { operation: 'habits.archive' });
		return json({ error: 'Failed to delete habit' }, { status: 500 });
	}
}) satisfies RequestHandler;
