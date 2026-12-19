import { redirect, error, isHttpError } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { db } from '$lib/server/db';
import { user, creature, habit, habitFrequency, habitCategory, habitCompletion } from '$lib/server/db/schema';
import { eq, and, desc, inArray, sql } from 'drizzle-orm';
import { ensureDailyTrackerEntries, getDailyProgressStats, DailyTrackerError } from '$lib/utils/dailyHabitTracker';
import { logger } from '$lib/utils/logger';
import { getHabitStatus } from '$lib/utils/habitStatus';
import { getDateOnlyInTimeZone } from '$lib/shared/streaks/schedule';
import type { HabitFrequency } from '$lib/types';

export const load: PageServerLoad = async ({ locals }) => {
    const session = await locals.auth();
    
    if (!session?.user) {
        throw redirect(302, '/login');
    }
    
    // Redirect unverified users to verification pending page
    if (!session.user.emailVerified) {
        throw redirect(302, '/verify-email-pending');
    }

    try {
        // Select only safe profile fields so passwordHash is never serialized to the client.
        const userInfo = await db
            .select({
                id: user.id,
                email: user.email,
                username: user.username,
                age: user.age,
                createdAt: user.createdAt,
                emailVerified: user.emailVerified,
                timezone: user.timezone
            })
            .from(user)
            .where(eq(user.id, session.user.id))
            .then(rows => rows[0]);

        if (!userInfo) {
            logger.error(`User not found: ${session.user.id}`);
            throw error(404, { message: 'User not found' });
        }

        // Get user's creature info
        const userCreature = await db
            .select()
            .from(creature)
            .where(eq(creature.userId, session.user.id))
            .then(rows => rows[0]);

        // Compute "today" in the user's time zone so the dashboard matches the
        // completion endpoint near a UTC midnight boundary. See C-3.
        const timeZone = session.user.timezone ?? 'UTC';
        const today = getDateOnlyInTimeZone(new Date(), timeZone);

        // Get user's habits
        const habits = await db
            .select({
                id: habit.id,
                title: habit.title,
                description: habit.description,
                difficulty: habit.difficulty,
                categoryId: habit.categoryId,
                category: {
                    id: habitCategory.id,
                    name: habitCategory.name,
                    description: habitCategory.description
                },
                frequency: habitFrequency.name,
                customFrequency: habitFrequency.days,
                startDate: habit.startDate,
                endDate: habit.endDate,
                isActive: habit.isActive,
                createdAt: habit.createdAt
            })
            .from(habit)
            .leftJoin(habitFrequency, eq(habit.frequencyId, habitFrequency.id))
            .leftJoin(habitCategory, eq(habit.categoryId, habitCategory.id))
            .where(and(eq(habit.userId, session.user.id), eq(habit.isArchived, false)));

        const completions = await db
            .select({
                habitId: habitCompletion.habitId,
                value: habitCompletion.value,
                completedAt: habitCompletion.completedAt
            })
            .from(habitCompletion)
            .where(and(eq(habitCompletion.userId, session.user.id), eq(habitCompletion.completedAt, today)));

        // Collect habit IDs for efficient filtering
        const habitIds = habits.map(h => h.id);
        
        // Fetch only the most recent completion per habit using a subquery
        // This is more efficient than fetching all completions and filtering in JS
        let lastCompletions: Array<{ habitId: string; completedAt: string }> = [];
        if (habitIds.length > 0) {
            lastCompletions = await db
                .select({
                    habitId: habitCompletion.habitId,
                    completedAt: habitCompletion.completedAt
                })
                .from(habitCompletion)
                .where(and(
                    eq(habitCompletion.userId, session.user.id),
                    inArray(habitCompletion.habitId, habitIds),
                    sql`${habitCompletion.completedAt} = (
                        SELECT MAX(completed_at)
                        FROM habit_completion hc2
                        WHERE hc2.habit_id = ${habitCompletion.habitId}
                        AND hc2.user_id = ${habitCompletion.userId}
                    )`
                ));
        }

        const lastCompletionMap = new Map<string, string>();
        for (const completion of lastCompletions) {
            lastCompletionMap.set(completion.habitId, completion.completedAt);
        }

        const habitsWithCompletions = habits.map((h) => {
            const frequency = h.frequency || 'daily';
            const customFrequency = (() => {
                if (!h.customFrequency) return undefined;
                try {
                    return { days: JSON.parse(h.customFrequency) };
                } catch {
                    logger.warn('Invalid customFrequency JSON for habit', { habitId: h.id });
                    return undefined;
                }
            })();
            const completedToday = completions.some((c) => c.habitId === h.id);
            const lastCompletion = lastCompletionMap.get(h.id);

            const status = getHabitStatus(
                {
                    frequency: frequency as HabitFrequency,
                    customFrequency,
                    createdAt: h.createdAt,
                    startDate: h.startDate,
                    endDate: h.endDate,
                    isActive: h.isActive
                },
                lastCompletion ? { completedAt: lastCompletion } : null,
                completedToday,
                new Date(),
                timeZone
            );

            return {
                ...h,
                frequency,
                customFrequency,
                completedToday,
                isActiveToday: status.isActiveToday,
                nextActiveDate: status.nextActiveDate,
                daysUntilActive: status.daysUntilActive,
                availabilityMessage: status.availabilityMessage
            };
        });

        await ensureDailyTrackerEntries(session.user.id, timeZone);
        
        // Get daily progress stats from the tracker
        const progressStats = await getDailyProgressStats(session.user.id, timeZone);

        return {
            user: userInfo,
            creature: userCreature,
            habits: habitsWithCompletions,
            progressStats
        };
    } catch (err) {
        if (isHttpError(err)) {
            throw err;
        }
        if (err instanceof DailyTrackerError) {
            logger.error(`Dashboard tracker error: ${err.message}`, { code: err.code });
            throw error(err.statusCode, { message: err.message });
        }
        
        logger.error('Error loading dashboard data:', {
            error: err instanceof Error ? err.message : String(err),
            userId: session.user.id
        });
        
        throw error(500, 'Failed to load dashboard data');
    }
};