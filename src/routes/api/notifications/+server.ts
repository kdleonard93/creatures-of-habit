import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';
import { sendNotification } from '$lib/server/services/notificationService';
import type { NotificationChannel, NotificationCategory } from '$lib/types';

export const POST: RequestHandler = async (event) => {
    const { request, locals } = event;
    const authSession = await locals.auth();
    if (!authSession?.user) {
        return json({ error: 'Unauthorized' }, { status: 401 });
    }

    await rateLimit(event, RateLimitPresets.NOTIFICATION, perUserKey('notifications'));

    let body: Record<string, unknown>;
    try {
        body = (await request.json()) ?? {};
    } catch {
        return json({ error: 'Invalid JSON body' }, { status: 400 });
    }
    const { type, channel, category, subject, message, habitTitle } = body as {
        type?: string;
        channel?: NotificationChannel;
        category?: NotificationCategory;
        subject?: string;
        message?: string;
        habitTitle?: string;
    };

    let notificationChannel: NotificationChannel;
    let notificationCategory: NotificationCategory | undefined;

    if (channel) {
        notificationChannel = channel;
        notificationCategory = category;
    } else if (type) {
        if (type === 'reminder') {
            notificationChannel = 'email';
            notificationCategory = 'reminder';
        } else {
            notificationChannel = type as NotificationChannel;
        }
    } else {
        return json(
            { error: 'Missing required field: channel (or legacy type)' },
            { status: 400 }
        );
    }

    if (!subject || !message || typeof subject !== 'string' || typeof message !== 'string') {
        return json(
            { error: 'Missing required fields: subject, message' },
            { status: 400 }
        );
    }

    if (subject.length > 200 || message.length > 2000 || (habitTitle && String(habitTitle).length > 200)) {
        return json({ error: 'Notification content is too long' }, { status: 400 });
    }

    const validChannels: NotificationChannel[] = ['email', 'push', 'in-app'];
    if (!validChannels.includes(notificationChannel)) {
        return json(
            { error: `Invalid channel. Must be one of: ${validChannels.join(', ')}` },
            { status: 400 }
        );
    }

    const result = await sendNotification(
        authSession.user.id,
        notificationChannel,
        subject,
        message,
        notificationCategory,
        habitTitle
    );

    if (result.sent) {
        return json({ success: true, message: 'Notification sent' });
    }
    
    return json(
        { success: false, reason: result.reason },
        { status: 400 }
    );
};