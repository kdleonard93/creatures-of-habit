import { db } from '$lib/server/db';
import { user, userPreferences } from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
import type { EmailProvider, NotificationCategory, NotificationChannel } from '$lib/types';
import { ResendEmailProvider } from './email/ResendEmailProvider';
import { escapeHtml } from '$lib/utils/html';
import { sanitizeEmailSubject, sendHabitReminderEmail } from './emailVerificationService';
import { resolveNotificationPreferences } from '$lib/shared/notifications';

const SENDER_EMAIL = process.env.SENDER_EMAIL || 'onboarding@resend.dev';
const APP_NAME = 'Creatures of Habit';
const defaultEmailProvider = new ResendEmailProvider(process.env.RESEND_API_KEY);

export type NotificationType = NotificationChannel;

export interface NotificationResult {
	sent: boolean;
	reason?: string;
}

export class NotificationService {
	constructor(private emailProvider: EmailProvider) {}

	/**
	 * Send a notification to a user, respecting their preferences.
	 */
	async sendNotification(
		userId: string,
		channel: NotificationChannel,
		subject: string,
		message: string,
		category?: NotificationCategory,
		habitTitle?: string
	): Promise<NotificationResult> {
		const userData = await db.query.user.findFirst({
			where: eq(user.id, userId)
		});

		if (!userData) {
			return { sent: false, reason: 'User not found' };
		}

		const preferences = await db.query.userPreferences.findFirst({
			where: eq(userPreferences.userId, userId)
		});

		if (!this.checkNotificationEnabled(preferences, channel, category)) {
			return { sent: false, reason: 'Notification disabled by user preferences' };
		}

		switch (channel) {
			case 'email':
				if (!userData.email) {
					return { sent: false, reason: 'User has no email' };
				}
				if (category === 'reminder' && habitTitle) {
					const result = await sendHabitReminderEmail(
						userData.email,
						userData.username,
						habitTitle
					);
					return result.success
						? { sent: true }
						: { sent: false, reason: result.error || 'Failed to send reminder email' };
				}
				return await this.sendEmail(userData.email, subject, message);
			case 'push':
				return { sent: false, reason: 'Push notifications not yet implemented' };
			case 'in-app':
				return { sent: true, reason: 'In-app notification handled by client' };
			default:
				return { sent: false, reason: 'Unknown notification channel' };
		}
	}

	private checkNotificationEnabled(
		preferences: typeof userPreferences.$inferSelect | undefined,
		channel: NotificationChannel,
		category?: NotificationCategory
	): boolean {
		const resolved = resolveNotificationPreferences(preferences);

		let channelEnabled = false;
		switch (channel) {
			case 'email':
				channelEnabled = resolved.emailNotifications;
				break;
			case 'push':
				channelEnabled = resolved.pushNotifications;
				break;
			case 'in-app':
				channelEnabled = resolved.inAppNotifications;
				break;
		}

		if (!channelEnabled) {
			return false;
		}

		if (category === 'reminder') {
			return resolved.reminderNotifications;
		}

		return true;
	}

	private async sendEmail(
		to: string,
		subject: string,
		htmlContent: string
	): Promise<NotificationResult> {
		// Treat both the subject and the body as untrusted: an authenticated
		// caller supplies them via /api/notifications. Sanitize the header and
		// escape the body so markup cannot be injected into the email.
		const result = await this.emailProvider.sendEmail({
			from: `${APP_NAME} <${SENDER_EMAIL}>`,
			to,
			subject: sanitizeEmailSubject(String(subject)),
			html: escapeHtml(String(htmlContent))
		});

		if (result.success) {
			return { sent: true };
		}

		return { sent: false, reason: result.error || 'Email sending failed' };
	}
}

export const notificationService = new NotificationService(defaultEmailProvider);
export const sendNotification = notificationService.sendNotification.bind(notificationService);
