import type { NotificationBackend, NotificationCategory } from '$lib/types';

function sanitizeHabitTitle(title: string): string {
	return (
		title
			.replace(/[\r\n]/g, '')
			.replace(/[^\x20-\x7E]/g, '')
			.trim()
			.slice(0, 200) || 'Your Habit'
	);
}

export class ApiNotificationBackend implements NotificationBackend {
	async sendEmail(
		subject: string,
		message: string,
		category?: NotificationCategory,
		habitTitle?: string
	): Promise<void> {
		if (typeof window === 'undefined') return;

		try {
			const cleanTitle = sanitizeHabitTitle(habitTitle ?? message);

			const res = await fetch('/api/notifications', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					channel: 'email',
					category,
					subject,
					message,
					habitTitle: cleanTitle
				})
			});
			if (!res.ok) {
				const payload = (await res.json().catch(() => null)) as { reason?: string } | null;
				if (
					res.status === 400 &&
					payload?.reason === 'Notification disabled by user preferences'
				) {
					return;
				}
				throw new Error(payload?.reason || 'Failed to send email notification');
			}
		} catch (error) {
			console.error('Failed to send email notification:', error);
			throw error;
		}
	}
}
