import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';
import { sendNotification } from '$lib/server/services/notificationService';
import type { NotificationChannel, NotificationCategory } from '$lib/types';

const VALID_CHANNELS: NotificationChannel[] = ['email', 'push', 'in-app'];

const notificationBodySchema = z.object({
	type: z.string().optional(),
	channel: z.string().optional(),
	category: z.enum(['reminder', 'achievement', 'system', 'quest']).optional(),
	subject: z.string().min(1, 'Missing required fields: subject, message').max(200, 'Notification content is too long'),
	message: z.string().min(1, 'Missing required fields: subject, message').max(2000, 'Notification content is too long'),
	habitTitle: z.string().max(200, 'Notification content is too long').optional()
});

export const POST: RequestHandler = async (event) => {
	const { request, locals } = event;
	const authSession = await locals.auth();
	if (!authSession?.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	await rateLimit(event, RateLimitPresets.NOTIFICATION, perUserKey('notifications'));

	let rawBody: unknown;
	try {
		rawBody = (await request.json()) ?? {};
	} catch {
		return json({ error: 'Invalid JSON body' }, { status: 400 });
	}

	if (!rawBody || typeof rawBody !== 'object') {
		return json({ error: 'Invalid JSON body' }, { status: 400 });
	}

	const candidate = rawBody as Record<string, unknown>;
	if (!candidate.channel && !candidate.type) {
		return json(
			{ error: 'Missing required field: channel (or legacy type)' },
			{ status: 400 }
		);
	}

	if (
		typeof candidate.subject !== 'string' ||
		!candidate.subject ||
		typeof candidate.message !== 'string' ||
		!candidate.message
	) {
		return json({ error: 'Missing required fields: subject, message' }, { status: 400 });
	}

	const parsed = notificationBodySchema.safeParse(candidate);
	if (!parsed.success) {
		return json(
			{ error: parsed.error.issues[0]?.message ?? 'Invalid notification payload' },
			{ status: 400 }
		);
	}

	const { type, channel, category, subject, message, habitTitle } = parsed.data;

	let notificationChannel: string;
	let notificationCategory: NotificationCategory | undefined = category;

	if (channel) {
		notificationChannel = channel;
	} else if (type === 'reminder') {
		notificationChannel = 'email';
		notificationCategory = 'reminder';
	} else {
		notificationChannel = type ?? '';
	}

	if (!VALID_CHANNELS.includes(notificationChannel as NotificationChannel)) {
		return json(
			{ error: `Invalid channel. Must be one of: ${VALID_CHANNELS.join(', ')}` },
			{ status: 400 }
		);
	}

	const result = await sendNotification(
		authSession.user.id,
		notificationChannel as NotificationChannel,
		subject,
		message,
		notificationCategory,
		habitTitle
	);

	if (result.sent) {
		return json({ success: true, message: 'Notification sent' });
	}

	return json({ success: false, reason: result.reason }, { status: 400 });
};
