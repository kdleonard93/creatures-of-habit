import { get } from 'svelte/store';
import { toast } from 'svelte-sonner';
import type { Notifications, NotificationChannel, NotificationCategory, NotificationBackend } from '$lib/types';
import { notifications } from './NotificationStore';
import { ApiNotificationBackend } from './ApiNotificationBackend';

// Notification Plugin Interface
export interface NotificationPlugin {
    send(notification: Notifications): void;
}

export function computeNextReminderDelayMs(time: string, now: Date = new Date()): number {
    const [hours, minutes] = time.split(':').map(Number);
    if (Number.isNaN(hours) || Number.isNaN(minutes) || hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
        throw new Error('Invalid reminder time');
    }
    const reminderDate = new Date(now);
    reminderDate.setHours(hours, minutes, 0, 0);
    if (reminderDate <= now) {
        reminderDate.setDate(reminderDate.getDate() + 1);
    }
    return reminderDate.getTime() - now.getTime();
}

export class NotificationManager {
    private timeouts: Map<string, ReturnType<typeof setTimeout>> = new Map();
    private plugins: NotificationPlugin[] = [];
    private permission: NotificationPermission = 'default';
    private backend: NotificationBackend;

    constructor(backend: NotificationBackend = new ApiNotificationBackend()) {
        this.backend = backend;
        if (typeof window !== 'undefined' && 'Notification' in window) {
            this.permission = Notification.permission;
        }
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

    public registerPlugin(plugin: NotificationPlugin): void {
        this.plugins.push(plugin);
    }

    /**
     * Restore and schedule all saved `reminder_<habitId>` entries from localStorage
     * so reminders fire on any authenticated page, not only when HabitReminder mounts.
     */
    public restoreSavedReminders(): number {
        if (typeof localStorage === 'undefined') return 0;

        let scheduled = 0;
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (!key || !key.startsWith('reminder_')) continue;

            const habitId = key.slice('reminder_'.length);
            if (!habitId) continue;

            const raw = localStorage.getItem(key);
            if (!raw) continue;

            try {
                const parsed = JSON.parse(raw) as { time?: unknown; habitTitle?: unknown };
                if (typeof parsed?.time !== 'string' || !parsed.time) continue;
                const habitTitle =
                    typeof parsed.habitTitle === 'string' && parsed.habitTitle.trim()
                        ? parsed.habitTitle.trim()
                        : 'Your Habit';
                const delay = computeNextReminderDelayMs(parsed.time);
                void this.scheduleNotification(
                    `habit-reminder-${habitId}`,
                    `Time to complete your habit: ${habitTitle}`,
                    'email',
                    'Habit Reminder',
                    delay,
                    'reminder'
                );
                scheduled++;
            } catch {
                // Ignore corrupt localStorage entries.
            }
        }
        return scheduled;
    }

    public async scheduleNotification(
        id: string, 
        message: string, 
        channel: NotificationChannel, 
        subject: string,
        delay: number,
        category?: NotificationCategory
    ): Promise<void> {
        // Replace any existing pending timer for this ID without dismissing an
        // already-delivered notification in the bell inbox.
        const existingTimeout = this.timeouts.get(id);
        if (existingTimeout) {
            clearTimeout(existingTimeout);
            this.timeouts.delete(id);
        }

        // Schedule the notification
        const timeoutId = setTimeout(() => {
            this.timeouts.delete(id);
            void this.showNotification(id, message, channel, subject, category).catch((error) => {
                console.error('Scheduled notification failed:', error);
            });
        }, delay);

        // Store the timeout ID
        this.timeouts.set(id, timeoutId);
    }

    public async showNotification(
        id: string, 
        message: string, 
        channel: NotificationChannel, 
        subject: string,
        category?: NotificationCategory
    ): Promise<void> {
        const notification: Notifications = {
            id,
            message,
            type: channel, // using type as an alias for channel
            subject,
            timestamp: new Date(),
            category
        };

        // Add to the in-app notification store immediately so a disabled or failing
        // email preference can never block in-app or browser delivery.
        notifications.update(n => [...n.filter(existing => existing.id !== id), notification]);

        if (typeof window !== 'undefined') {
            toast.info(subject, {
                description: message,
                duration: 8000
            });
        }

        // Show browser notification if permission granted
        if (this.isPermissionGranted() && channel !== 'in-app' && typeof window !== 'undefined' && 'Notification' in window) {
            const browserNotification = new Notification(subject, {
                body: message,
                icon: '/logo.png'
            });
            browserNotification.onclick = () => {
                window.focus();
                browserNotification.close();
            };
            notification.browserNotification = browserNotification;
        }

        // Send to plugins
        for (const plugin of this.plugins) {
            plugin.send(notification);
        }

        // Best-effort email delivery (users have email notifications off by default).
        if (channel === 'email') {
            try {
                await this.backend.sendEmail(subject, message, category);
            } catch (error) {
                console.warn('Email notification skipped or failed:', error);
            }
        }
    }

    /** Dismiss a displayed notification without cancelling pending scheduled reminders. */
    public dismissNotification(id: string): void {
        notifications.update(n => n.filter(notification => {
            if (notification.id === id && notification.browserNotification) {
                notification.browserNotification.close();
            }
            return notification.id !== id;
        }));
    }

    /** Dismiss all displayed notifications while keeping pending scheduled reminders intact. */
    public dismissAllNotifications(): void {
        const currentNotifications = get(notifications);
        for (const notification of currentNotifications) {
            if (notification.browserNotification) {
                notification.browserNotification.close();
            }
        }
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
        // Clear all timeouts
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

// Create a singleton instance to use throughout the app
export const notificationManager = new NotificationManager();
