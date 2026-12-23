import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { and, eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { habit } from '$lib/server/db/schema';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';
import { firstZodMessage, habitReminderSchema } from '$lib/server/validation/habit';
import { captureServerException } from '$lib/server/observability';
import { logger } from '$lib/utils/logger';

// PUT - Set the reminder time, or clear it with `{ time: null }`
export const PUT: RequestHandler = async (event) => {
	const { locals, params, request } = event;
	const session = await locals.auth();
	if (!session?.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	await rateLimit(event, RateLimitPresets.API, perUserKey('habit-write'));

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Invalid JSON body' }, { status: 400 });
	}

	const parsed = habitReminderSchema.safeParse(body);
	if (!parsed.success) {
		return json({ error: firstZodMessage(parsed.error) }, { status: 400 });
	}

	try {
		const [updated] = await db
			.update(habit)
			.set({ reminderTime: parsed.data.time })
			.where(and(eq(habit.id, params.id), eq(habit.userId, session.user.id)))
			.returning({ reminderTime: habit.reminderTime });

		if (!updated) {
			return json({ error: 'Habit not found' }, { status: 404 });
		}

		return json(updated);
	} catch (error) {
		logger.error('Error updating habit reminder', {
			userId: session.user.id,
			habitId: params.id,
			error: error instanceof Error ? error.message : String(error)
		});
		captureServerException(error, { operation: 'habits.reminder' });
		return json({ error: 'Failed to update reminder' }, { status: 500 });
	}
};
