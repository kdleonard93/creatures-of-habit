import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';
import { db } from '$lib/server/db';
import { habit, habitFrequency } from '$lib/server/db/schema';
import { and, eq } from 'drizzle-orm';
import { captureServerException } from '$lib/server/observability';
import { logger } from '$lib/utils/logger';

export const DELETE = (async (event) => {
	const { locals, params } = event;
	const session = await locals.auth();

	if (!session?.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	await rateLimit(event, RateLimitPresets.API, perUserKey('habit-write'));

	const userId = session.user.id;

	try {
		const outcome = await db.transaction(async (tx) => {
			const [existing] = await tx
				.select({
					id: habit.id,
					isArchived: habit.isArchived,
					frequencyId: habit.frequencyId
				})
				.from(habit)
				.where(and(eq(habit.id, params.id), eq(habit.userId, userId)));

			if (!existing) {
				return 'not_found' as const;
			}
			if (!existing.isArchived) {
				return 'not_archived' as const;
			}

			await tx.delete(habit).where(and(eq(habit.id, existing.id), eq(habit.userId, userId)));

			if (existing.frequencyId) {
				await tx.delete(habitFrequency).where(eq(habitFrequency.id, existing.frequencyId));
			}

			return 'deleted' as const;
		});

		if (outcome === 'not_found') {
			return json({ error: 'Habit not found' }, { status: 404 });
		}
		if (outcome === 'not_archived') {
			return json({ error: 'Archive the habit before permanently deleting it' }, { status: 400 });
		}

		return json({ success: true });
	} catch (error) {
		logger.error('Error permanently deleting habit', {
			userId,
			habitId: params.id,
			error: error instanceof Error ? error.message : String(error)
		});
		captureServerException(error, { operation: 'habits.permanent_delete' });
		return json({ error: 'Failed to delete habit' }, { status: 500 });
	}
}) satisfies RequestHandler;
