import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { and, desc, eq, isNull, ne, sql } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { notification, userPreferences } from '$lib/server/db/schema';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';
import { captureServerEvent, captureServerException } from '$lib/server/observability';
import { buildHabitNudgeOpenedEvent } from '$lib/server/tasks/habitNudges';
import { logger } from '$lib/utils/logger';

const INBOX_LIMIT = 25;

const patchInboxSchema = z.union([
	z.object({
		id: z.string().trim().min(1, 'Notification ID is required'),
		markAllRead: z.literal(false).optional()
	}),
	z.object({
		markAllRead: z.literal(true)
	})
]);

async function getUnreadCount(userId: string): Promise<number> {
	const [row] = await db
		.select({ count: sql<number>`count(*)` })
		.from(notification)
		.where(
			and(
				eq(notification.userId, userId),
				ne(notification.type, 'habit_nudge_email'),
				isNull(notification.readAt)
			)
		);
	return Number(row?.count ?? 0);
}

export const GET: RequestHandler = async (event) => {
	await rateLimit(event, RateLimitPresets.API, perUserKey('notifications-inbox'));

	const session = await event.locals.auth();
	if (!session?.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	try {
		const [prefs] = await db
			.select({ inAppNotifications: userPreferences.inAppNotifications })
			.from(userPreferences)
			.where(eq(userPreferences.userId, session.user.id))
			.limit(1);

		const inAppEnabled = prefs ? prefs.inAppNotifications === 1 : true;
		if (!inAppEnabled) {
			return json({ notifications: [], unreadCount: 0, inAppEnabled: false });
		}

		const rows = await db
			.select({
				id: notification.id,
				type: notification.type,
				habitId: notification.habitId,
				title: notification.title,
				body: notification.body,
				readAt: notification.readAt,
				createdAt: notification.createdAt
			})
			.from(notification)
			.where(
				and(
					eq(notification.userId, session.user.id),
					ne(notification.type, 'habit_nudge_email')
				)
			)
			.orderBy(
				sql`CASE WHEN ${notification.readAt} IS NULL THEN 0 ELSE 1 END`,
				desc(notification.createdAt)
			)
			.limit(INBOX_LIMIT);

		const unreadCount = await getUnreadCount(session.user.id);

		return json({
			notifications: rows,
			unreadCount,
			inAppEnabled: true
		});
	} catch (error) {
		logger.error('Error loading notification inbox', {
			userId: session.user.id,
			error: error instanceof Error ? error.message : String(error)
		});
		captureServerException(error, { operation: 'notifications.inbox.get' });
		return json({ error: 'Internal server error' }, { status: 500 });
	}
};

export const PATCH: RequestHandler = async (event) => {
	await rateLimit(event, RateLimitPresets.API, perUserKey('notifications-inbox'));

	const session = await event.locals.auth();
	if (!session?.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	let rawBody: unknown;
	try {
		rawBody = await event.request.json();
	} catch {
		return json({ error: 'Invalid JSON body' }, { status: 400 });
	}

	const parsed = patchInboxSchema.safeParse(rawBody);
	if (!parsed.success) {
		return json(
			{ error: parsed.error.issues[0]?.message ?? 'Invalid request body' },
			{ status: 400 }
		);
	}

	try {
		const nowIso = new Date().toISOString();

		if ('markAllRead' in parsed.data && parsed.data.markAllRead) {
			const updatedRows = await db
				.update(notification)
				.set({ readAt: nowIso })
				.where(
					and(
						eq(notification.userId, session.user.id),
						ne(notification.type, 'habit_nudge_email'),
						isNull(notification.readAt)
					)
				)
				.returning({
					id: notification.id,
					type: notification.type,
					habitId: notification.habitId
				});

			for (const row of updatedRows) {
				if (row.type === 'habit_nudge') {
					const analytics = buildHabitNudgeOpenedEvent({
						notificationId: row.id,
						habitId: row.habitId,
						markAll: true
					});
					captureServerEvent(analytics.event, analytics.properties, session.user.id);
				}
			}

			return json({
				updated: updatedRows.length,
				unreadCount: 0
			});
		}

		const targetId = parsed.data.id;
		const [existing] = await db
			.select({
				id: notification.id,
				type: notification.type,
				habitId: notification.habitId,
				readAt: notification.readAt
			})
			.from(notification)
			.where(
				and(
					eq(notification.id, targetId),
					eq(notification.userId, session.user.id),
					ne(notification.type, 'habit_nudge_email')
				)
			)
			.limit(1);

		if (!existing) {
			return json({ error: 'Notification not found' }, { status: 404 });
		}

		let updated = 0;
		if (!existing.readAt) {
			const [updatedRow] = await db
				.update(notification)
				.set({ readAt: nowIso })
				.where(
					and(
						eq(notification.id, targetId),
						eq(notification.userId, session.user.id),
						isNull(notification.readAt)
					)
				)
				.returning({
					id: notification.id,
					type: notification.type,
					habitId: notification.habitId
				});

			if (updatedRow) {
				updated = 1;
				if (updatedRow.type === 'habit_nudge') {
					const analytics = buildHabitNudgeOpenedEvent({
						notificationId: updatedRow.id,
						habitId: updatedRow.habitId,
						markAll: false
					});
					captureServerEvent(analytics.event, analytics.properties, session.user.id);
				}
			}
		}

		const unreadCount = await getUnreadCount(session.user.id);
		return json({ updated, unreadCount });
	} catch (error) {
		logger.error('Error updating notification inbox', {
			userId: session.user.id,
			error: error instanceof Error ? error.message : String(error)
		});
		captureServerException(error, { operation: 'notifications.inbox.patch' });
		return json({ error: 'Internal server error' }, { status: 500 });
	}
};
