import { describe, it, expect, vi, beforeEach } from 'vitest';
import { POST } from '../../routes/api/notifications/+server';
import { createRequestEvent } from '../helpers/requestEvent';
import { clearRateLimitStore, RateLimitPresets } from '$lib/server/rateLimit';

// Mock the notification service: these tests cover the handler contract, not
// email delivery (see services/notificationService tests for that).
vi.mock('$lib/server/services/notificationService', () => ({
    sendNotification: vi.fn()
}));

import { sendNotification } from '../../lib/server/services/notificationService';

const user = { id: 'user-1' };

function post(body: unknown, asUser: typeof user | null = user) {
    return POST(
        createRequestEvent({
            method: 'POST',
            url: '/api/notifications',
            body,
            user: asUser,
            session: asUser ? {} : null
        })
    );
}

describe('POST /api/notifications', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        clearRateLimitStore();
    });

    it('returns 401 when not authenticated', async () => {
        const response = await post({ type: 'email', subject: 'Test', message: 'Test' }, null);
        expect(response.status).toBe(401);
        expect(await response.json()).toEqual({ error: 'Unauthorized' });
    });

    it('returns 400 when channel/type is missing', async () => {
        const response = await post({ subject: 'Test', message: 'Test' });
        expect(response.status).toBe(400);
        expect((await response.json()).error).toContain('Missing required field');
    });

    it('returns 400 when subject is missing', async () => {
        const response = await post({ type: 'email', message: 'Test' });
        expect(response.status).toBe(400);
        expect((await response.json()).error).toContain('Missing required fields');
    });

    it('returns 400 when message is missing', async () => {
        const response = await post({ type: 'email', subject: 'Test' });
        expect(response.status).toBe(400);
        expect((await response.json()).error).toContain('Missing required fields');
    });

    it('returns 400 when channel is invalid', async () => {
        const response = await post({ channel: 'invalid', subject: 'Test', message: 'Test' });
        expect(response.status).toBe(400);
        expect((await response.json()).error).toContain('Invalid channel');
    });

    it('returns 400 for oversized content', async () => {
        const response = await post({ type: 'email', subject: 'x'.repeat(201), message: 'Test' });
        expect(response.status).toBe(400);
        expect((await response.json()).error).toContain('too long');
        expect(sendNotification).not.toHaveBeenCalled();
    });

    it('returns 400 for a malformed JSON body', async () => {
        const event = createRequestEvent({
            method: 'POST',
            url: '/api/notifications',
            user,
            session: {},
            headers: { 'content-type': 'application/json' }
        });
        // Replace the request with one carrying an invalid JSON body.
        Object.defineProperty(event, 'request', {
            value: new Request('http://localhost/api/notifications', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: '{not json'
            })
        });
        const response = await POST(event);
        expect(response.status).toBe(400);
    });

    it('returns success when notification is sent (legacy type param)', async () => {
        vi.mocked(sendNotification).mockResolvedValue({ sent: true });

        const response = await post({ type: 'email', subject: 'Test', message: 'Test Message' });

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ success: true, message: 'Notification sent' });
        expect(sendNotification).toHaveBeenCalledWith('user-1', 'email', 'Test', 'Test Message', undefined, undefined);
    });

    it('returns success with new channel + category API', async () => {
        vi.mocked(sendNotification).mockResolvedValue({ sent: true });

        const response = await post({
            channel: 'email',
            category: 'reminder',
            subject: 'Habit Reminder',
            message: 'Time to complete your habit!',
            habitTitle: 'Morning Meditation'
        });

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ success: true, message: 'Notification sent' });
        expect(sendNotification).toHaveBeenCalledWith('user-1', 'email', 'Habit Reminder', 'Time to complete your habit!', 'reminder', 'Morning Meditation');
    });

    it('maps legacy reminder type to email channel with reminder category', async () => {
        vi.mocked(sendNotification).mockResolvedValue({ sent: true });

        const response = await post({ type: 'reminder', subject: 'Reminder', message: 'Test' });

        expect(response.status).toBe(200);
        expect(sendNotification).toHaveBeenCalledWith('user-1', 'email', 'Reminder', 'Test', 'reminder', undefined);
    });

    it('returns 400 when notification fails to send', async () => {
        vi.mocked(sendNotification).mockResolvedValue({
            sent: false,
            reason: 'Notification type disabled by user'
        });

        const response = await post({ type: 'email', subject: 'Test', message: 'Test Message' });

        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({
            success: false,
            reason: 'Notification type disabled by user'
        });
    });

    it('rate limits sends per user', async () => {
        vi.mocked(sendNotification).mockResolvedValue({ sent: true });
        const { maxRequests } = RateLimitPresets.NOTIFICATION;

        for (let i = 0; i < maxRequests; i++) {
            const ok = await post({ type: 'email', subject: 'Test', message: 'Test' });
            expect(ok.status).toBe(200);
        }

        await expect(post({ type: 'email', subject: 'Test', message: 'Test' })).rejects.toMatchObject({
            status: 429
        });
        expect(sendNotification).toHaveBeenCalledTimes(maxRequests);
    });
});
