import { json } from '@sveltejs/kit';
import { and, eq, gte, inArray, like, or } from 'drizzle-orm';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { db } from '$lib/server/db';
import { notification } from '$lib/server/db/schema';
import { requireDevUser } from '$lib/server/devGuard';
import {
	resolveHabitNudgeCooldownDays,
	runHabitNudgesTask
} from '$lib/server/tasks/habitNudges';
import { getDateOnlyInTimeZone } from '$lib/shared/streaks/schedule';
import { formatSqliteTimestamp } from '$lib/utils/date';
import { logger } from '$lib/utils/logger';

const triggerNudgesSchema = z.object({
	force: z.boolean().default(false)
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

	const parsed = triggerNudgesSchema.safeParse(rawBody);
	if (!parsed.success) {
		return json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 });
	}

	try {
		const now = new Date();
		const timeZone = guard.user.timezone ?? 'UTC';
		const today = getDateOnlyInTimeZone(now, timeZone);

		if (parsed.data.force) {
			const cooldownDays = resolveHabitNudgeCooldownDays();
			const sqlCutoff = formatSqliteTimestamp(
				new Date(now.getTime() - (cooldownDays + 2) * 24 * 60 * 60 * 1000)
			);
			// Clear dedupe/cooldown records (including legacy rows without dedupeKey) so nudges can re-fire.
			await db
				.delete(notification)
				.where(
					and(
						eq(notification.userId, guard.user.id),
						inArray(notification.type, ['habit_nudge', 'habit_nudge_email']),
						or(
							gte(notification.createdAt, sqlCutoff),
							like(notification.dedupeKey, `habit_nudge:${guard.user.id}:${today}:%`),
							eq(notification.dedupeKey, `habit_nudge_email:${guard.user.id}:${today}`)
						)
					)
				);
		}

		const summary = await runHabitNudgesTask({
			now,
			userId: guard.user.id,
			ignoreLocalHour: true
		});

		const deliveryParts: string[] = [];
		if (summary.notificationsCreated > 0) {
			deliveryParts.push(`${summary.notificationsCreated} in-app nudge(s)`);
		}
		if (summary.emailsSent > 0) {
			deliveryParts.push(`${summary.emailsSent} email digest(s)`);
		}

		const message =
			summary.usersNudged > 0 && deliveryParts.length > 0
				? `Sent ${deliveryParts.join(' and ')} (${summary.aiSuccessCount > 0 ? 'AI' : 'fallback'})`
				: 'No stale habits eligible for nudges right now (try Simulate Missed Day or Force Nudges)';

		return json({
			ok: true,
			summary,
			message
		});
	} catch (error) {
		logger.error('Dev trigger-nudges failed', {
			error: error instanceof Error ? error.message : String(error)
		});
		return json({ error: 'Failed to trigger habit nudges' }, { status: 500 });
	}
};
