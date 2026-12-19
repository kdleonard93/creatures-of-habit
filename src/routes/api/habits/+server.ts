import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '$lib/server/db';
import { habit, habitCategory, habitFrequency, habitStreak } from '$lib/server/db/schema';
import { eq, and } from 'drizzle-orm';
import { rateLimit, RateLimitPresets } from '$lib/server/rateLimit';
import { habitWriteSchema, firstZodMessage } from '$lib/server/validation/habit';
import { captureServerException } from '$lib/server/observability';

/** A provided category must belong to the session user. See S-1. */
async function categoryBelongsToUser(categoryId: string, userId: string): Promise<boolean> {
	const [row] = await db
		.select({ id: habitCategory.id })
		.from(habitCategory)
		.where(and(eq(habitCategory.id, categoryId), eq(habitCategory.userId, userId)));
	return Boolean(row);
}

// GET - List habits for the current user
export const GET = (async (event) => {
    await rateLimit(event, RateLimitPresets.API);
    const session = await event.locals.auth();
    
    if (!session?.user) {
        return json({ error: 'Unauthorized' }, { status: 401 });
    }

    try {
        const habits = await db
            .select({
                id: habit.id,
                title: habit.title,
                description: habit.description,
                difficulty: habit.difficulty,
                frequency: habitFrequency.name,
                startDate: habit.startDate,
                endDate: habit.endDate,
                isActive: habit.isActive,
                createdAt: habit.createdAt,
                customFrequency: habitFrequency.days
            })
            .from(habit)
            .leftJoin(habitFrequency, eq(habit.frequencyId, habitFrequency.id))
            .where(and(
                eq(habit.userId, session.user.id),
                eq(habit.isArchived, false)
            ));

        // Parse the customFrequency days if they exist
        const habitsWithParsedFrequency = habits.map(habit => {
            let parsedFrequency = null;
            if (habit.customFrequency) {
                try {
                    parsedFrequency = JSON.parse(habit.customFrequency);
                } catch {
                    parsedFrequency = null;
                }
            }
            return {
                ...habit,
                customFrequency: parsedFrequency
            };
        });

        return json({ habits: habitsWithParsedFrequency });
    } catch (error) {
        console.error('Error fetching habits:', error);
        captureServerException(error, { operation: 'habits.list' });
        return json({ error: 'Failed to fetch habits' }, { status: 500 });
    }
}) satisfies RequestHandler;

// POST - Create a new habit
export const POST = (async (event) => {
    await rateLimit(event, RateLimitPresets.API);

    const session = await event.locals.auth();
    
    if (!session?.user) {
        return json({ error: 'Unauthorized' }, { status: 401 });
    }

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
            let frequencyId = null;
            if (habitData.frequency === 'weekly') {
                const [frequency] = await tx
                    .insert(habitFrequency)
                    .values({
                        name: 'weekly',
                        days: null,
                    })
                    .returning();
                frequencyId = frequency.id;
            } else if (habitData.frequency === 'custom' && habitData.customFrequency) {
                const [frequency] = await tx
                    .insert(habitFrequency)
                    .values({
                        name: 'custom',
                        days: JSON.stringify(habitData.customFrequency.days ?? []),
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

            await tx
                .insert(habitStreak)
                .values({
                    habitId: created.id,
                    userId
                });

            return created;
        });

        return json({ habit: newHabit });
    } catch (error) {
        console.error('Error creating habit:', error);
        captureServerException(error, { operation: 'habits.create' });
        return json({ error: 'Failed to create habit' }, { status: 500 });
    }
}) satisfies RequestHandler;