import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { EmailOptions } from '$lib/types';
import { userPreferences } from '$lib/server/db/schema';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedUser } from '../db/fixtures';

// Stub only the Resend network boundary; database queries run against the real migrated test DB.
const { mockSend } = vi.hoisted(() => ({
	mockSend: vi.fn().mockResolvedValue({ data: { id: 'test-email-id' }, error: null })
}));

vi.mock('resend', () => ({
	Resend: vi.fn().mockImplementation(() => ({
		emails: {
			send: mockSend
		}
	}))
}));

import { sendNotification, NotificationService } from '../../lib/server/services/notificationService';

describe('Notification Service (real DB)', () => {
	let testDb: TestDb;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
		mockSend.mockReset();
		mockSend.mockResolvedValue({ data: { id: 'test-email-id' }, error: null });
	});

	afterEach(() => {
		testDb.close();
	});

	describe('sendNotification', () => {
		it('returns false when user is not found', async () => {
			const result = await sendNotification('non-existent-user', 'email', 'Test', 'Test');

			expect(result.sent).toBe(false);
			expect(result.reason).toBe('User not found');
			expect(mockSend).not.toHaveBeenCalled();
		});

		it('does not send email when user has disabled email notifications', async () => {
			const user = await seedUser(testDb.db);
			await testDb.db.insert(userPreferences).values({
				userId: user.id,
				emailNotifications: 0,
				pushNotifications: 0,
				inAppNotifications: 1,
				reminderNotifications: 1
			});

			const result = await sendNotification(user.id, 'email', 'Test', 'Test');

			expect(result.sent).toBe(false);
			expect(result.reason).toBe('Notification disabled by user preferences');
			expect(mockSend).not.toHaveBeenCalled();
		});

		it('sends email when user has enabled email notifications', async () => {
			const user = await seedUser(testDb.db, { email: 'enabled@example.com' });
			await testDb.db.insert(userPreferences).values({
				userId: user.id,
				emailNotifications: 1,
				pushNotifications: 0,
				inAppNotifications: 1,
				reminderNotifications: 1
			});

			const result = await sendNotification(user.id, 'email', 'Test Subject', 'Test Message');

			expect(result.sent).toBe(true);
			expect(result.reason).toBeUndefined();
			expect(mockSend).toHaveBeenCalledOnce();
			expect(mockSend.mock.calls[0][0]).toMatchObject({
				to: 'enabled@example.com',
				subject: 'Test Subject'
			});
		});

		it('uses canonical opt-in defaults when no user_preferences row exists', async () => {
			const user = await seedUser(testDb.db, { email: 'defaults@example.com' });

			// Email and push are opt-in by default; in-app notifications default on.
			const reminderResult = await sendNotification(user.id, 'email', 'Test', 'Test', 'reminder');
			expect(reminderResult.sent).toBe(false);
			expect(reminderResult.reason).toBe('Notification disabled by user preferences');

			const emailResult = await sendNotification(user.id, 'email', 'Test', 'Test');
			expect(emailResult.sent).toBe(false);
			expect(emailResult.reason).toBe('Notification disabled by user preferences');

			const pushResult = await sendNotification(user.id, 'push', 'Test', 'Test');
			expect(pushResult.sent).toBe(false);
			expect(pushResult.reason).toBe('Notification disabled by user preferences');

			const inAppResult = await sendNotification(user.id, 'in-app', 'Test', 'Test');
			expect(inAppResult.sent).toBe(true);
		});

		it('returns not implemented for push notifications even when enabled', async () => {
			const user = await seedUser(testDb.db);
			await testDb.db.insert(userPreferences).values({
				userId: user.id,
				emailNotifications: 0,
				pushNotifications: 1,
				inAppNotifications: 1,
				reminderNotifications: 1
			});

			const result = await sendNotification(user.id, 'push', 'Test', 'Test');

			expect(result.sent).toBe(false);
			expect(result.reason).toBe('Push notifications not yet implemented');
		});

		it('escapes HTML in the message and sanitizes the subject', async () => {
			const user = await seedUser(testDb.db, { email: 'escape@example.com' });
			await testDb.db.insert(userPreferences).values({
				userId: user.id,
				emailNotifications: 1,
				pushNotifications: 0,
				inAppNotifications: 1,
				reminderNotifications: 1
			});

			const received: Array<EmailOptions> = [];
			const provider = {
				sendEmail: vi.fn(async (options: EmailOptions) => {
					received.push(options);
					return { success: true };
				})
			};

			const service = new NotificationService(provider);
			const result = await service.sendNotification(
				user.id,
				'email',
				'Reminder\r\nBcc: attacker@example.com',
				'<img src=x onerror=alert(1)>'
			);

			expect(result.sent).toBe(true);
			expect(received).toHaveLength(1);

			// The body is escaped, so markup cannot be injected into the email.
			expect(received[0].html).not.toContain('<img');
			expect(received[0].html).toContain('&lt;img');

			// Control characters cannot smuggle extra headers into the subject.
			expect(received[0].subject).not.toContain('\r');
			expect(received[0].subject).not.toContain('\n');
		});
	});
});
