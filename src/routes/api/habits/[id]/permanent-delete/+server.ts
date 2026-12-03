import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';
import { db } from '$lib/server/db';
import { habit } from '$lib/server/db/schema';
import { eq, and } from 'drizzle-orm';
import { captureServerException } from '$lib/server/observability';

export const DELETE = (async (event) => {
    const { locals, params } = event;
    await rateLimit(event, RateLimitPresets.API, perUserKey('habit-write'));
    const session = await locals.auth();
    
    if (!session?.user) {
        return json({ error: 'Unauthorized' }, { status: 401 });
    }

    try {
        await db
            .delete(habit)
            .where(and(
                eq(habit.id, params.id),
                eq(habit.userId, session.user.id)
            ));

        return json({ success: true });
    } catch (error) {
        console.error('Error permanently deleting habit:', error);
        captureServerException(error, { operation: 'habits.permanent_delete' });
        return json({ error: 'Failed to delete habit' }, { status: 500 });
    }
}) satisfies RequestHandler;