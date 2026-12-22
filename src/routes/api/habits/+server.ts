import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '$lib/server/db';
import { habit, habitFrequency, habitStreak } from '$lib/server/db/schema';
import { and, eq } from 'drizzle-orm';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';
import { habitWriteSchema, firstZodMessage } from '$lib/server/validation/habit';
import { categoryBelongsToUser } from '$lib/server/services/habitService';
import { parseCustomDays } from '$lib/shared/streaks/schedule';
import { captureServerException } from '$lib/server/observability';
import { logger } from '$lib/utils/logger';

// GET - List habits for the current user
export const GET = (async (event) => {
	const session = await event.locals.auth();
	if (!session?.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	await rateLimit(event, RateLimitPresets.API, perUserKey('habits'));

	try {
		const habits = await db
			.select({
				id: habit.id,
				title: habit.title,
				description: habit.description,
				difficulty: habit.difficulty,
				categoryId: habit.categoryId,
				frequency: habitFrequency.name,
				startDate: habit.startDate,
				endDate: habit.endDate,
				isActive: habit.isActive,
				createdAt: habit.createdAt,
				customFrequency: habitFrequency.days
			})
			.from(habit)
			.leftJoin(habitFrequency, eq(habit.frequencyId, habitFrequency.id))
			.where(and(eq(habit.userId, session.user.id), eq(habit.isArchived, false)));

		const habitsWithParsedFrequency = habits.map((item) => ({
			...item,
			frequency: item.frequency ?? 'daily',
			customFrequency: parseCustomDays(item.customFrequency)
		}));

		return json({ habits: habitsWithParsedFrequency });
	} catch (error) {
		logger.error('Error fetching habits', {
			userId: session.user.id,
			error: error instanceof Error ? error.message : String(error)
		});
		captureServerException(error, { operation: 'habits.list' });
		return json({ error: 'Failed to fetch habits' }, { status: 500 });
	}
}) satisfies RequestHandler;

// POST - Create a new habit
export const POST = (async (event) => {
	const session = await event.locals.auth();
	if (!session?.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	await rateLimit(event, RateLimitPresets.API, perUserKey('habit-write'));

	const userId = session.user.id;

	let body: unknown;
	try {
		body = await event.request.json();
	} catch {
		return json({ error: 'Invalid JSON body' }, { status: 400 });
	}

	const parsed = habitWriteSchema.safeParse(body);
	if (!parsed.success) {
		return json({ error: firstZodMessage(parsed.error) }, { status: 400 });
	}
	const habitData = parsed.data;

	try {
		if (habitData.categoryId && !(await categoryBelongsToUser(habitData.categoryId, userId))) {
			return json({ error: 'Category not found' }, { status: 400 });
		}

		const newHabit = await db.transaction(async (tx) => {
			let frequencyId: string | null = null;
			if (habitData.frequency === 'weekly') {
				const [frequency] = await tx
					.insert(habitFrequency)
					.values({
						name: 'weekly',
						days: null
					})
					.returning();
				frequencyId = frequency.id;
			} else if (habitData.frequency === 'custom' && habitData.customFrequency) {
				const [frequency] = await tx
					.insert(habitFrequency)
					.values({
						name: 'custom',
						days: JSON.stringify(habitData.customFrequency.days ?? [])
					})
					.returning();
				frequencyId = frequency.id;
			}

			const [created] = await tx
				.insert(habit)
				.values({
					userId,
					title: habitData.title,
					description: habitData.description,
					categoryId: habitData.categoryId,
					frequencyId,
					difficulty: habitData.difficulty,
					startDate: habitData.startDate,
					endDate: habitData.endDate
				})
				.returning();

			await tx.insert(habitStreak).values({
				habitId: created.id,
				userId
			});

			return created;
		});

		return json({ habit: newHabit });
	} catch (error) {
		logger.error('Error creating habit', {
			userId,
			error: error instanceof Error ? error.message : String(error)
		});
		captureServerException(error, { operation: 'habits.create' });
		return json({ error: 'Failed to create habit' }, { status: 500 });
	}
}) satisfies RequestHandler;
