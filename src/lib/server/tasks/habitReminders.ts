import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import { db } from '$lib/server/db';
import {
	habit,
	habitCompletion,
	habitFrequency,
	notification,
	user,
	userPreferences
} from '$lib/server/db/schema';
import {
	getDateOnlyInTimeZone,
	getTimeInTimeZone,
	isScheduledOn,
	parseCustomDays
} from '$lib/shared/streaks/schedule';
import { resolveNotificationPreferences } from '$lib/shared/notifications';
import { captureServerException } from '$lib/server/observability';
import { ResendEmailProvider } from '$lib/server/services/email/ResendEmailProvider';
import { EmailVerificationService } from '$lib/server/services/emailVerificationService';
import { formatSqliteTimestamp } from '$lib/utils/date';
import { logger } from '$lib/utils/logger';
import type { EmailProvider } from '$lib/types';

/** How late a reminder may still be sent after a restart, slow run, or failed email. */
const CATCH_UP_MINUTES = 15;

const defaultEmailProvider = new ResendEmailProvider(process.env.RESEND_API_KEY);

export interface HabitRemindersRunSummary {
	notificationsCreated: number;
	emailsSent: number;
}

/**
 * The user's local day and the clock range that is due now. Comparing clock times
 * rather than elapsed minutes means a reminder inside a skipped daylight saving hour
 * still sends. Reminders never carry over midnight, because that day is over.
 */
function getDueWindow(now: Date, timeZone: string) {
	const windowStart = new Date(now.getTime() - CATCH_UP_MINUTES * 60_000);
	const today = getDateOnlyInTimeZone(now, timeZone);
	const startedToday = getDateOnlyInTimeZone(windowStart, timeZone) === today;
	return {
		today,
		after: startedToday ? getTimeInTimeZone(windowStart, timeZone) : '',
		until: getTimeInTimeZone(now, timeZone)
	};
}

/**
 * Re-read what the user can change while a run is still working through earlier emails.
 * Returns their current preferences, or undefined if the reminder should no longer send.
 */
async function getLivePreferences(habitId: string, time: string, day: string) {
	const [row] = await db
		.select({
			emailNotifications: userPreferences.emailNotifications,
			inAppNotifications: userPreferences.inAppNotifications,
			reminderNotifications: userPreferences.reminderNotifications
		})
		.from(habit)
		.leftJoin(userPreferences, eq(userPreferences.userId, habit.userId))
		.leftJoin(
			habitCompletion,
			and(eq(habitCompletion.habitId, habit.id), eq(habitCompletion.completedAt, day))
		)
		.where(
			and(
				eq(habit.id, habitId),
				eq(habit.reminderTime, time),
				eq(habit.isActive, true),
				eq(habit.isArchived, false),
				isNull(habitCompletion.id)
			)
		)
		.limit(1);
	return row && resolveNotificationPreferences(row);
}

/** Send every due habit reminder once, using unique dedupe keys to claim each delivery. */
export async function runHabitRemindersTask(
	options: { now?: Date; emailProvider?: EmailProvider } = {}
): Promise<HabitRemindersRunSummary> {
	const now = options.now ?? new Date();
	const emailProvider = options.emailProvider ?? defaultEmailProvider;
	const emailAvailable = emailProvider.isConfigured?.() ?? true;
	const emailService = new EmailVerificationService(emailProvider);
	const summary: HabitRemindersRunSummary = { notificationsCreated: 0, emailsSent: 0 };

	const candidates = await db
		.select({
			habitId: habit.id,
			title: habit.title,
			reminderTime: habit.reminderTime,
			startDate: habit.startDate,
			endDate: habit.endDate,
			frequency: habitFrequency.name,
			frequencyDays: habitFrequency.days,
			userId: user.id,
			email: user.email,
			username: user.username,
			timezone: user.timezone
		})
		.from(habit)
		.innerJoin(user, eq(habit.userId, user.id))
		.leftJoin(habitFrequency, eq(habit.frequencyId, habitFrequency.id))
		.where(
			and(
				isNotNull(habit.reminderTime),
				eq(habit.isActive, true),
				eq(habit.isArchived, false),
				eq(user.emailVerified, true)
			)
		);

	const windows = new Map<string, ReturnType<typeof getDueWindow>>();

	for (const item of candidates) {
		const timeZone = item.timezone ?? 'UTC';
		let dueWindow = windows.get(timeZone);
		if (!dueWindow) {
			dueWindow = getDueWindow(now, timeZone);
			windows.set(timeZone, dueWindow);
		}
		const { today, after, until } = dueWindow;

		const time = item.reminderTime;
		if (!time || time <= after || time > until) continue;

		const startDate = item.startDate.slice(0, 10);
		if (today < startDate || (item.endDate && today > item.endDate.slice(0, 10))) continue;

		const schedule = {
			frequency: item.frequency ?? 'daily',
			days: parseCustomDays(item.frequencyDays),
			startDate
		};
		if (!isScheduledOn(today, schedule)) continue;

		try {
			const prefs = await getLivePreferences(item.habitId, time, today);
			if (!prefs?.reminderNotifications) continue;
			const sendInApp = prefs.inAppNotifications;
			const sendEmail = prefs.emailNotifications && emailAvailable;

			// The time is part of the key, so moving a reminder later the same day sends again.
			const deliveryKey = `${item.userId}:${item.habitId}:${today}:${time}`;
			const claim = {
				userId: item.userId,
				type: 'reminder' as const,
				habitId: item.habitId,
				title: 'Habit Reminder',
				body: `Time to complete your habit: ${item.title}`,
				createdAt: formatSqliteTimestamp(now)
			};

			if (sendInApp) {
				const inserted = await db
					.insert(notification)
					.values({ ...claim, dedupeKey: `reminder:${deliveryKey}` })
					.onConflictDoNothing()
					.returning({ id: notification.id });
				summary.notificationsCreated += inserted.length;
			}

			if (sendEmail) {
				const dedupeKey = `reminder_email:${deliveryKey}`;
				// Dismissed from the start, so the email claim never shows in the inbox.
				const [emailClaim] = await db
					.insert(notification)
					.values({
						...claim,
						dedupeKey,
						readAt: now.toISOString(),
						dismissedAt: now.toISOString()
					})
					.onConflictDoNothing()
					.returning({ id: notification.id });
				if (!emailClaim) continue;

				const result = await emailService.sendHabitReminderEmail(
					item.email,
					item.username,
					item.title,
					dedupeKey
				);
				if (result.success) {
					summary.emailsSent++;
				} else {
					logger.warn('Habit reminder email failed; releasing its claim for retry', {
						userId: item.userId,
						habitId: item.habitId,
						error: result.error
					});
					await db.delete(notification).where(eq(notification.id, emailClaim.id));
				}
			}
		} catch (error) {
			logger.error('Failed to process habit reminder', {
				userId: item.userId,
				habitId: item.habitId,
				error: error instanceof Error ? error.message : String(error)
			});
			captureServerException(error, { operation: 'scheduler.habit-reminders.habit' }, null);
		}
	}

	return summary;
}
