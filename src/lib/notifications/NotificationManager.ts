import { get } from 'svelte/store';
import { toast } from 'svelte-sonner';
import type {
	NotificationBackend,
	NotificationCategory,
	NotificationChannel,
	Notifications
} from '$lib/types';
import type { NotificationPreferences } from '$lib/shared/notifications';
import { notifications } from './NotificationStore';
import { ApiNotificationBackend } from './ApiNotificationBackend';

export type { NotificationPreferences };

export interface SavedReminderRecord {
	time: string;
	habitTitle: string;
	ownerId?: string;
}

export interface ScheduleNotificationOptions {
	/** Optional HH:MM local clock time; when set, the timer reschedules for the next day after firing. */
	repeatTime?: string;
	/** Explicit habit title forwarded to email reminders without regex-parsing the message body. */
	habitTitle?: string;
}

const REMINDER_TIME_RE = /^(\d{1,2}):(\d{2})$/;

export function computeNextReminderDelayMs(time: string, now: Date = new Date()): number {
	const match = REMINDER_TIME_RE.exec(time.trim());
	if (!match) {
		throw new Error('Invalid reminder time');
	}
	const hours = Number(match[1]);
	const minutes = Number(match[2]);
	if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
		throw new Error('Invalid reminder time');
	}
	const reminderDate = new Date(now);
	reminderDate.setHours(hours, minutes, 0, 0);
	if (reminderDate <= now) {
		reminderDate.setDate(reminderDate.getDate() + 1);
	}
	return reminderDate.getTime() - now.getTime();
}

export function getReminderStorageKey(habitId: string): string {
	return `reminder_${habitId}`;
}

export function removeSavedReminder(habitId: string): void {
	if (typeof localStorage !== 'undefined') {
		localStorage.removeItem(getReminderStorageKey(habitId));
	}
}

export function updateSavedReminderTitle(
	habitId: string,
	habitTitle: string,
	ownerId?: string
): void {
	if (typeof localStorage === 'undefined' || !habitId) return;
	const cleanTitle = habitTitle.trim();
	if (!cleanTitle) return;

	const key = getReminderStorageKey(habitId);
	const raw = localStorage.getItem(key);
	if (!raw) return;

	try {
		const parsed = JSON.parse(raw) as Partial<SavedReminderRecord>;
		if (ownerId && parsed?.ownerId !== ownerId) return;
		if (typeof parsed?.time !== 'string' || !parsed.time) return;

		if (parsed.habitTitle !== cleanTitle) {
			const updated: SavedReminderRecord = {
				time: parsed.time,
				habitTitle: cleanTitle,
				...(parsed.ownerId ? { ownerId: parsed.ownerId } : {})
			};
			localStorage.setItem(key, JSON.stringify(updated));
		}

		// Keep any pending in-memory timer aligned with the renamed habit.
		if (notificationManager.hasScheduledNotification(`habit-reminder-${habitId}`)) {
			const delay = computeNextReminderDelayMs(parsed.time);
			void notificationManager.scheduleNotification(
				`habit-reminder-${habitId}`,
				`Time to complete your habit: ${cleanTitle}`,
				'email',
				'Habit Reminder',
				delay,
				'reminder',
				{ repeatTime: parsed.time, habitTitle: cleanTitle }
			);
		}
	} catch {
		// Ignore corrupt localStorage entries.
	}
}

export class NotificationManager {
	private timeouts: Map<string, ReturnType<typeof setTimeout>> = new Map();
	private browserNotifications: Map<string, Notification> = new Map();
	private toastIds: Map<string, string | number> = new Map();
	private permission: NotificationPermission = 'default';
	private backend: NotificationBackend;
	private preferences: NotificationPreferences | null = null;

	constructor(backend: NotificationBackend = new ApiNotificationBackend()) {
		this.backend = backend;
		if (typeof window !== 'undefined' && 'Notification' in window) {
			this.permission = Notification.permission;
		}
	}

	private closeBrowserNotification(id: string): void {
		const existing = this.browserNotifications.get(id);
		if (existing) {
			this.browserNotifications.delete(id);
			existing.close();
		}
	}

	private dismissToast(id: string): void {
		const existingToastId = this.toastIds.get(id);
		if (existingToastId !== undefined) {
			this.toastIds.delete(id);
			toast.dismiss(existingToastId);
		}
	}

	public setPreferences(preferences: NotificationPreferences | null): void {
		this.preferences = preferences;
	}

	public hasScheduledNotification(id: string): boolean {
		return this.timeouts.has(id);
	}

	/** Request browser notification permission on an explicit user gesture. */
	public async ensurePermission(): Promise<NotificationPermission> {
		if (typeof window !== 'undefined' && 'Notification' in window) {
			if (Notification.permission !== 'granted') {
				this.permission = await Notification.requestPermission();
			} else {
				this.permission = 'granted';
			}
		}
		return this.permission;
	}

	private isPermissionGranted(): boolean {
		if (typeof window !== 'undefined' && 'Notification' in window) {
			return Notification.permission === 'granted' || this.permission === 'granted';
		}
		return this.permission === 'granted';
	}

	/**
	 * Restore only saved reminders explicitly owned by `userId` (ignoring legacy
	 * unowned entries and other accounts).
	 * - When `activeHabitIds` is supplied, only active habits are scheduled, and
	 *   any pending timer for an inactive/archived habit is cancelled.
	 * - When `existingHabitIds` is supplied (active + archived), entries for
	 *   permanently deleted habits are pruned while archived habits retain their
	 *   saved reminder so restoring from Deleted Habits brings it back.
	 *   If `existingHabitIds` is omitted, `activeHabitIds` is used as the pruning set.
	 * - `options.pruneMissing`: set `false` on same-user refreshes so a delayed
	 *   snapshot cannot delete reminders saved concurrently in another tab.
	 * - `options.preserveExisting`: set `true` on same-user refreshes to keep
	 *   existing pending timers (and updated titles) for unchanged active habits.
	 */
	public restoreSavedReminders(
		userId: string,
		activeHabitIds?: Set<string>,
		existingHabitIds?: Set<string>,
		options?: {
			pruneMissing?: boolean;
			preserveExisting?: boolean;
		}
	): number {
		if (typeof localStorage === 'undefined' || !userId) return 0;

		const pruneMissing = options?.pruneMissing ?? true;
		const preserveExisting = options?.preserveExisting ?? false;
		const validStorageIds = pruneMissing ? (existingHabitIds ?? activeHabitIds) : undefined;

		if (activeHabitIds) {
			for (const id of Array.from(this.timeouts.keys())) {
				if (!id.startsWith('habit-reminder-')) continue;
				const habitId = id.slice('habit-reminder-'.length);
				if (!activeHabitIds.has(habitId)) {
					const timeoutId = this.timeouts.get(id);
					if (timeoutId) {
						clearTimeout(timeoutId);
						this.timeouts.delete(id);
					}
				}
			}
		}

		let scheduled = 0;
		const staleKeysToRemove: string[] = [];

		for (let i = 0; i < localStorage.length; i++) {
			const key = localStorage.key(i);
			if (!key || !key.startsWith('reminder_')) continue;

			const habitId = key.slice('reminder_'.length);
			if (!habitId) continue;

			const raw = localStorage.getItem(key);
			if (!raw) continue;

			try {
				const parsed = JSON.parse(raw) as Partial<SavedReminderRecord>;
				if (parsed?.ownerId !== userId) continue;

				if (validStorageIds && !validStorageIds.has(habitId)) {
					staleKeysToRemove.push(key);
					continue;
				}

				if (activeHabitIds && !activeHabitIds.has(habitId)) {
					continue;
				}

				const notificationId = `habit-reminder-${habitId}`;
				if (preserveExisting && this.timeouts.has(notificationId)) {
					continue;
				}

				if (typeof parsed.time !== 'string' || !parsed.time) continue;
				const habitTitle =
					typeof parsed.habitTitle === 'string' && parsed.habitTitle.trim()
						? parsed.habitTitle.trim()
						: 'Your Habit';
				const delay = computeNextReminderDelayMs(parsed.time);
				void this.scheduleNotification(
					notificationId,
					`Time to complete your habit: ${habitTitle}`,
					'email',
					'Habit Reminder',
					delay,
					'reminder',
					{ repeatTime: parsed.time, habitTitle }
				);
				scheduled++;
			} catch {
				// Ignore corrupt or malformed localStorage entries.
			}
		}

		for (const key of staleKeysToRemove) {
			localStorage.removeItem(key);
		}

		return scheduled;
	}

	public async scheduleNotification(
		id: string,
		message: string,
		channel: NotificationChannel,
		subject: string,
		delay: number,
		category?: NotificationCategory,
		options?: ScheduleNotificationOptions
	): Promise<void> {
		const existingTimeout = this.timeouts.get(id);
		if (existingTimeout) {
			clearTimeout(existingTimeout);
			this.timeouts.delete(id);
		}

		const timeoutId = setTimeout(() => {
			this.timeouts.delete(id);
			void this.showNotification(id, message, channel, subject, category, options?.habitTitle).catch(
				(error) => {
					console.error('Scheduled notification failed:', error);
				}
			);

			if (options?.repeatTime) {
				try {
					const nowMs = Date.now();
					let nextDelay = computeNextReminderDelayMs(options.repeatTime, new Date(nowMs));
					if (nextDelay < 60_000) {
						nextDelay =
							computeNextReminderDelayMs(options.repeatTime, new Date(nowMs + 60_000)) + 60_000;
					}
					void this.scheduleNotification(
						id,
						message,
						channel,
						subject,
						nextDelay,
						category,
						options
					);
				} catch {
					// Stop repeating if the clock string is no longer valid.
				}
			}
		}, delay);

		this.timeouts.set(id, timeoutId);
	}

	public async showNotification(
		id: string,
		message: string,
		channel: NotificationChannel,
		subject: string,
		category?: NotificationCategory,
		habitTitle?: string
	): Promise<void> {
		const prefs = this.preferences;
		if (category === 'reminder' && prefs && !prefs.reminderNotifications) {
			return;
		}

		const allowInApp = prefs ? prefs.inAppNotifications : true;
		const allowPush = prefs ? prefs.pushNotifications : true;
		const allowEmail = prefs ? prefs.emailNotifications : true;

		const notification: Notifications = {
			id,
			message,
			type: channel,
			subject,
			timestamp: new Date(),
			category
		};

		this.closeBrowserNotification(id);
		this.dismissToast(id);

		if (allowInApp) {
			notifications.update((list) => [
				...list.filter((existing) => existing.id !== id),
				notification
			]);

			if (typeof window !== 'undefined') {
				const toastId = toast.info(subject, {
					description: message,
					duration: 8000
				});
				if (toastId !== undefined) {
					this.toastIds.set(id, toastId);
				}
			}
		}

		if (
			allowPush &&
			this.isPermissionGranted() &&
			channel !== 'in-app' &&
			typeof window !== 'undefined' &&
			'Notification' in window
		) {
			const browserNotification = new Notification(subject, {
				body: message,
				icon: '/logo.png'
			});
			this.browserNotifications.set(id, browserNotification);
			browserNotification.onclick = () => {
				window.focus();
				if (this.browserNotifications.get(id) === browserNotification) {
					this.browserNotifications.delete(id);
				}
				browserNotification.close();
			};
			notification.browserNotification = browserNotification;
		}

		if (channel === 'email' && allowEmail) {
			try {
				await this.backend.sendEmail(subject, message, category, habitTitle);
			} catch (error) {
				console.warn('Email notification skipped or failed:', error);
			}
		}
	}

	/** Dismiss a displayed notification without cancelling pending scheduled reminders. */
	public dismissNotification(id: string): void {
		this.closeBrowserNotification(id);
		this.dismissToast(id);
		notifications.update((n) => n.filter((notification) => notification.id !== id));
	}

	/** Dismiss all displayed notifications while keeping pending scheduled reminders intact. */
	public dismissAllNotifications(): void {
		for (const browserNotification of this.browserNotifications.values()) {
			browserNotification.close();
		}
		this.browserNotifications.clear();

		for (const toastId of this.toastIds.values()) {
			toast.dismiss(toastId);
		}
		this.toastIds.clear();

		notifications.set([]);
	}

	public clearNotification(id: string): void {
		const timeoutId = this.timeouts.get(id);
		if (timeoutId) {
			clearTimeout(timeoutId);
			this.timeouts.delete(id);
		}

		this.dismissNotification(id);
	}

	public clearAllNotifications(): void {
		for (const timeoutId of this.timeouts.values()) {
			clearTimeout(timeoutId);
		}
		this.timeouts.clear();

		this.dismissAllNotifications();
	}

	public getNotifications(): Notifications[] {
		return get(notifications);
	}
}

export const notificationManager = new NotificationManager();
