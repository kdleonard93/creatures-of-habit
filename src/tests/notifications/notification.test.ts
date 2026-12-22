import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { toast } from 'svelte-sonner';
import {
	computeNextReminderDelayMs,
	NotificationManager,
	updateSavedReminderTitle
} from '../../lib/notifications/NotificationManager';
import { get } from 'svelte/store';
import { notifications } from '../../lib/notifications/NotificationStore';
import type { NotificationBackend, NotificationCategory, NotificationChannel } from '../../lib/types';

// Mock the browser Notification API
const createdBrowserNotifications: MockNotification[] = [];
class MockNotification {
    static permission = 'granted';
    static requestPermission = vi.fn().mockResolvedValue('granted');
    
    constructor(public title: string, public options?: string) {
        createdBrowserNotifications.push(this);
    }
    
    close = vi.fn();
    onclick: (() => void) | null = null;
}

global.Notification = MockNotification as never;

// Mock setTimeout and clearTimeout
vi.useFakeTimers();
class MockNotificationBackend implements NotificationBackend {
    async sendEmail(subject: string, message: string, category?: NotificationCategory): Promise<void> {
        return Promise.resolve();
    }
}

describe('NotificationManager', () => {
    let notificationManager: NotificationManager;
    const getStoreNotifications = () => get(notifications);
    const showTestNotification = (
        id: string,
        message: string,
        channel: NotificationChannel = 'in-app',
        subject = 'Test Notification'
    ) => notificationManager.showNotification(id, message, channel, subject);
    
    beforeEach(() => {
        // Reset notification store and tracked mock instances before each test
        notifications.set([]);
        createdBrowserNotifications.length = 0;
        
        notificationManager = new NotificationManager(new MockNotificationBackend());
    });
    
    afterEach(() => {
        vi.clearAllTimers();
        vi.restoreAllMocks();
    });
    
    it('should show an immediate notification', async () => {
        // Show notification
        await showTestNotification('test-1', 'Test message');
        
        // Check if added to store
        const notificationsValue = getStoreNotifications();
        expect(notificationsValue.length).toBe(1);
        expect(notificationsValue[0].message).toBe('Test message');
        expect(notificationsValue[0].type).toBe('in-app');
    });
    
    it('should schedule a delayed notification', async () => {
        // Schedule notification
        await notificationManager.scheduleNotification('test-2', 'Delayed message', 'in-app', 'Delayed Notification', 5000);
        
        // Should not be in store yet
        expect(getStoreNotifications().length).toBe(0);
        
        // Advance time
        vi.advanceTimersByTime(5000);
        
        // Now should be in store
        const notificationsValue = getStoreNotifications();
        expect(notificationsValue.length).toBe(1);
        expect(notificationsValue[0].message).toBe('Delayed message');
    });
    
    it('should clear a specific notification', async () => {
        // Add two notifications
        await showTestNotification('test-3', 'Message 1');
        await showTestNotification('test-4', 'Message 2');
        
        // Should have 2 notifications
        expect(getStoreNotifications().length).toBe(2);
        
        // Clear one
        await notificationManager.clearNotification('test-3');
        
        // Should have 1 left
        const notificationsValue = getStoreNotifications();
        expect(notificationsValue.length).toBe(1);
        expect(notificationsValue[0].id).toBe('test-4');
    });
    
    it('dismissAllNotifications clears displayed items without cancelling pending reminders', async () => {
        await showTestNotification('delivered-1', 'Already delivered');
        await notificationManager.scheduleNotification(
            'pending-2',
            'Upcoming reminder',
            'in-app',
            'Habit Reminder',
            5000
        );

        expect(getStoreNotifications()).toHaveLength(1);

        notificationManager.dismissAllNotifications();
        expect(getStoreNotifications()).toHaveLength(0);

        // Pending reminder B must still fire when its timer elapses.
        vi.advanceTimersByTime(5000);
        const remaining = getStoreNotifications();
        expect(remaining).toHaveLength(1);
        expect(remaining[0].id).toBe('pending-2');
    });

    it('should clear all notifications', async () => {
        // Add multiple notifications
        await showTestNotification('test-5', 'Message 1');
        await showTestNotification('test-6', 'Message 2');
        
        // Should have 2 notifications
        expect(getStoreNotifications().length).toBe(2);
        
        // Clear all
        await notificationManager.clearAllNotifications();
        
        // Should have none
        expect(getStoreNotifications().length).toBe(0);
    });
    
    it('does not request browser permission on construction, only via ensurePermission', async () => {
        MockNotification.permission = 'default';
        MockNotification.requestPermission.mockClear();

        const fresh = new NotificationManager(new MockNotificationBackend());
        expect(MockNotification.requestPermission).not.toHaveBeenCalled();

        await fresh.ensurePermission();
        expect(MockNotification.requestPermission).toHaveBeenCalledOnce();
        MockNotification.permission = 'granted';
    });

    it('reschedules repeating daily reminders for the next day and passes explicit habitTitle to email backend', async () => {
        vi.setSystemTime(new Date(2026, 11, 20, 18, 0, 0, 0));
        localStorage.clear();
        const backend: NotificationBackend = { sendEmail: vi.fn().mockResolvedValue(undefined) };
        const manager = new NotificationManager(backend);
        manager.setPreferences({
            reminderNotifications: true,
            emailNotifications: true,
            pushNotifications: false,
            inAppNotifications: true
        });

        localStorage.setItem(
            'reminder_h-daily',
            JSON.stringify({ time: '18:05', habitTitle: 'Evening Walk', ownerId: 'user-a' })
        );

        expect(manager.restoreSavedReminders('user-a', new Set(['h-daily']))).toBe(1);

        // Day 1 trigger at 18:05
        await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
        expect(backend.sendEmail).toHaveBeenCalledTimes(1);
        expect(backend.sendEmail).toHaveBeenLastCalledWith(
            'Habit Reminder',
            'Time to complete your habit: Evening Walk',
            'reminder',
            'Evening Walk'
        );

        // Day 2 trigger 24 hours later (recurring without page reload)
        await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
        expect(backend.sendEmail).toHaveBeenCalledTimes(2);

        // Clearing cancels future recurrences
        manager.clearNotification('habit-reminder-h-daily');
        await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
        expect(backend.sendEmail).toHaveBeenCalledTimes(2);
        localStorage.clear();
    });

    it('updates saved reminder habit title in localStorage when a habit is renamed', () => {
        localStorage.clear();
        localStorage.setItem(
            'reminder_h-rename',
            JSON.stringify({ time: '09:30', habitTitle: 'Old Name', ownerId: 'user-a' })
        );

        updateSavedReminderTitle('h-rename', 'New Name', 'user-a');
        expect(JSON.parse(localStorage.getItem('reminder_h-rename')!)).toEqual({
            time: '09:30',
            habitTitle: 'New Name',
            ownerId: 'user-a'
        });

        // Does not touch another user's reminder
        updateSavedReminderTitle('h-rename', 'Wrong Owner', 'user-b');
        expect(JSON.parse(localStorage.getItem('reminder_h-rename')!).habitTitle).toBe('New Name');
        localStorage.clear();
    });

    it('still shows in-app and browser notifications when email delivery fails or is disabled', async () => {
        const failingBackend: NotificationBackend = {
            sendEmail: vi.fn().mockRejectedValue(new Error('Notification disabled by user preferences'))
        };
        const manager = new NotificationManager(failingBackend);

        await manager.showNotification(
            'habit-reminder-1',
            'Time to complete your habit: Read 20 pages',
            'email',
            'Habit Reminder',
            'reminder'
        );

        const displayed = getStoreNotifications();
        expect(displayed).toHaveLength(1);
        expect(displayed[0].id).toBe('habit-reminder-1');
        expect(displayed[0].message).toBe('Time to complete your habit: Read 20 pages');
        expect(displayed[0].browserNotification).toBeDefined();
        expect(failingBackend.sendEmail).toHaveBeenCalledOnce();
    });

    it('restores only reminders owned by the signed-in user, prunes deleted habits, and fires on time', () => {
        vi.setSystemTime(new Date(2026, 11, 20, 18, 0, 0, 0));
        localStorage.clear();
        localStorage.setItem(
            'reminder_h-owned',
            JSON.stringify({ time: '18:05', habitTitle: 'Stretch', ownerId: 'user-a' })
        );
        localStorage.setItem(
            'reminder_h-deleted',
            JSON.stringify({ time: '18:05', habitTitle: 'Old Habit', ownerId: 'user-a' })
        );
        localStorage.setItem(
            'reminder_h-other',
            JSON.stringify({ time: '18:05', habitTitle: 'Secret', ownerId: 'user-b' })
        );
        localStorage.setItem(
            'reminder_h-legacy',
            JSON.stringify({ time: '18:05', habitTitle: 'Unowned Legacy' })
        );

        const count = notificationManager.restoreSavedReminders('user-a', new Set(['h-owned']));
        expect(count).toBe(1);
        expect(localStorage.getItem('reminder_h-deleted')).toBeNull();
        expect(localStorage.getItem('reminder_h-other')).not.toBeNull();
        expect(localStorage.getItem('reminder_h-legacy')).not.toBeNull();
        expect(getStoreNotifications()).toHaveLength(0);

        vi.advanceTimersByTime(5 * 60 * 1000);
        const displayed = getStoreNotifications();
        expect(displayed).toHaveLength(1);
        expect(displayed[0].id).toBe('habit-reminder-h-owned');
        expect(displayed[0].message).toContain('Stretch');
        localStorage.clear();
    });

    it('rejects malformed reminder times missing minutes', () => {
        expect(() => computeNextReminderDelayMs('18')).toThrow('Invalid reminder time');
        expect(() => computeNextReminderDelayMs('24:00')).toThrow('Invalid reminder time');
        expect(() => computeNextReminderDelayMs('09:5')).toThrow('Invalid reminder time');
        expect(computeNextReminderDelayMs('18:05', new Date(2026, 11, 20, 18, 0, 0, 0))).toBe(
            5 * 60 * 1000
        );
    });

    it('closes the previous browser notification before replacing an entry with the same ID', async () => {
        await showTestNotification('dup-id', 'First message', 'email');
        const firstBrowser = getStoreNotifications()[0].browserNotification;
        expect(firstBrowser).toBeDefined();

        await showTestNotification('dup-id', 'Second message', 'email');
        expect(firstBrowser?.close).toHaveBeenCalledOnce();
        expect(getStoreNotifications()).toHaveLength(1);
        expect(getStoreNotifications()[0].message).toBe('Second message');
    });

    it('respects reminderNotifications, inAppNotifications, pushNotifications, and emailNotifications preferences', async () => {
        const backend: NotificationBackend = { sendEmail: vi.fn().mockResolvedValue(undefined) };
        const manager = new NotificationManager(backend);

        manager.setPreferences({
            reminderNotifications: false,
            emailNotifications: true,
            pushNotifications: true,
            inAppNotifications: true
        });
        await manager.showNotification('r-off', 'Should stay silent', 'email', 'Habit Reminder', 'reminder');
        expect(getStoreNotifications()).toHaveLength(0);
        expect(backend.sendEmail).not.toHaveBeenCalled();

        manager.setPreferences({
            reminderNotifications: true,
            emailNotifications: false,
            pushNotifications: false,
            inAppNotifications: true
        });
        await manager.showNotification('r-inapp', 'In-app only', 'email', 'Habit Reminder', 'reminder');
        expect(getStoreNotifications()).toHaveLength(1);
        expect(getStoreNotifications()[0].browserNotification).toBeUndefined();
        expect(backend.sendEmail).not.toHaveBeenCalled();

        manager.setPreferences({
            reminderNotifications: true,
            emailNotifications: false,
            pushNotifications: false,
            inAppNotifications: false
        });
        await manager.showNotification('r-none', 'All off', 'email', 'Habit Reminder', 'reminder');
        expect(getStoreNotifications()).toHaveLength(1);
        expect(backend.sendEmail).not.toHaveBeenCalled();
    });

    it('tracks and closes browser notifications even when inAppNotifications is false', async () => {
        const manager = new NotificationManager(new MockNotificationBackend());
        manager.setPreferences({
            reminderNotifications: true,
            emailNotifications: false,
            pushNotifications: true,
            inAppNotifications: false
        });

        await manager.showNotification('push-only-1', 'First push', 'email', 'Habit Reminder', 'reminder');
        expect(getStoreNotifications()).toHaveLength(0);
        expect(createdBrowserNotifications).toHaveLength(1);
        const firstPush = createdBrowserNotifications[0];

        // Replacing same ID closes the first OS notification even with in-app disabled.
        await manager.showNotification('push-only-1', 'Second push', 'email', 'Habit Reminder', 'reminder');
        expect(firstPush.close).toHaveBeenCalledOnce();
        expect(createdBrowserNotifications).toHaveLength(2);
        const secondPush = createdBrowserNotifications[1];

        // Dismissing by ID closes the replacement.
        manager.dismissNotification('push-only-1');
        expect(secondPush.close).toHaveBeenCalledOnce();

        // clearAllNotifications (e.g. sign-out / account switch) closes remaining push-only handles.
        await manager.showNotification('push-only-2', 'Third push', 'email', 'Habit Reminder', 'reminder');
        const thirdPush = createdBrowserNotifications[2];
        manager.clearAllNotifications();
        expect(thirdPush.close).toHaveBeenCalledOnce();
    });

    it('tracks toast handles and dismisses them on replacement, dismiss, and clearAll', async () => {
        let nextId = 100;
        const infoSpy = vi.spyOn(toast, 'info').mockImplementation(() => ++nextId);
        const dismissSpy = vi.spyOn(toast, 'dismiss').mockImplementation(() => {});

        await showTestNotification('toast-id', 'First toast', 'in-app');
        expect(infoSpy).toHaveBeenCalledTimes(1);
        expect(dismissSpy).not.toHaveBeenCalled();

        // Same-ID replacement dismisses the earlier toast before showing the new one.
        await showTestNotification('toast-id', 'Updated toast', 'in-app');
        expect(dismissSpy).toHaveBeenCalledWith(101);
        expect(infoSpy).toHaveBeenCalledTimes(2);

        // Dismissing the notification dismisses its active toast.
        notificationManager.dismissNotification('toast-id');
        expect(dismissSpy).toHaveBeenCalledWith(102);

        // clearAllNotifications dismisses all tracked toasts.
        await showTestNotification('toast-a', 'Toast A', 'in-app');
        await showTestNotification('toast-b', 'Toast B', 'in-app');
        notificationManager.clearAllNotifications();
        expect(dismissSpy).toHaveBeenCalledWith(103);
        expect(dismissSpy).toHaveBeenCalledWith(104);
    });

    it('preserves saved reminders for archived habits, cancels active timers when archived, and restores when unarchived', () => {
        vi.setSystemTime(new Date(2026, 11, 20, 18, 0, 0, 0));
        localStorage.clear();
        localStorage.setItem(
            'reminder_h-archivable',
            JSON.stringify({ time: '18:05', habitTitle: 'Journal', ownerId: 'user-a' })
        );
        localStorage.setItem(
            'reminder_h-hard-deleted',
            JSON.stringify({ time: '18:05', habitTitle: 'Gone Forever', ownerId: 'user-a' })
        );

        // 1. Active initially -> scheduled.
        expect(
            notificationManager.restoreSavedReminders(
                'user-a',
                new Set(['h-archivable']),
                new Set(['h-archivable'])
            )
        ).toBe(1);
        expect(localStorage.getItem('reminder_h-hard-deleted')).toBeNull();

        // 2. Habit is archived -> timer cancelled, localStorage preserved, nothing fires.
        expect(
            notificationManager.restoreSavedReminders(
                'user-a',
                new Set([]),
                new Set(['h-archivable'])
            )
        ).toBe(0);
        expect(localStorage.getItem('reminder_h-archivable')).not.toBeNull();

        vi.advanceTimersByTime(5 * 60 * 1000);
        expect(getStoreNotifications()).toHaveLength(0);

        // 3. Habit is restored from Deleted Habits -> reminder re-schedules and fires on next window.
        vi.setSystemTime(new Date(2026, 11, 20, 18, 0, 0, 0));
        expect(
            notificationManager.restoreSavedReminders(
                'user-a',
                new Set(['h-archivable']),
                new Set(['h-archivable'])
            )
        ).toBe(1);

        vi.advanceTimersByTime(5 * 60 * 1000);
        const displayed = getStoreNotifications();
        expect(displayed).toHaveLength(1);
        expect(displayed[0].id).toBe('habit-reminder-h-archivable');
        expect(displayed[0].message).toContain('Journal');
        localStorage.clear();
    });

    it('same-user reconciliation keeps newer cross-tab reminders and preserves existing pending titles', () => {
        vi.setSystemTime(new Date(2026, 11, 20, 18, 0, 0, 0));
        localStorage.clear();

        // Habit A was saved earlier with old title "Read", then rescheduled in memory as "Stretch".
        localStorage.setItem(
            'reminder_h-a',
            JSON.stringify({ time: '18:05', habitTitle: 'Read', ownerId: 'user-a' })
        );
        void notificationManager.scheduleNotification(
            'habit-reminder-h-a',
            'Time to complete your habit: Stretch',
            'email',
            'Habit Reminder',
            5 * 60 * 1000,
            'reminder'
        );

        // Habit B is archived; its pending timer should be cancelled while storage remains.
        localStorage.setItem(
            'reminder_h-b',
            JSON.stringify({ time: '18:05', habitTitle: 'Walk', ownerId: 'user-a' })
        );
        void notificationManager.scheduleNotification(
            'habit-reminder-h-b',
            'Time to complete your habit: Walk',
            'email',
            'Habit Reminder',
            5 * 60 * 1000,
            'reminder'
        );

        // Habit C was created in another tab after this tab's layout snapshot was captured.
        localStorage.setItem(
            'reminder_h-c',
            JSON.stringify({ time: '18:05', habitTitle: 'Meditate', ownerId: 'user-a' })
        );

        // Habit D was just restored from Deleted Habits and has no pending timer yet.
        localStorage.setItem(
            'reminder_h-d',
            JSON.stringify({ time: '18:05', habitTitle: 'Draw', ownerId: 'user-a' })
        );

        // Reconcile with a snapshot containing active A & D (B archived, C absent).
        const newlyScheduled = notificationManager.restoreSavedReminders(
            'user-a',
            new Set(['h-a', 'h-d']),
            undefined,
            { pruneMissing: false, preserveExisting: true }
        );

        // Only D should be newly scheduled; A is preserved as-is.
        expect(newlyScheduled).toBe(1);
        // C's saved reminder from the other tab must survive.
        expect(localStorage.getItem('reminder_h-c')).not.toBeNull();
        // B's saved reminder is preserved for future restoration.
        expect(localStorage.getItem('reminder_h-b')).not.toBeNull();

        vi.advanceTimersByTime(5 * 60 * 1000);
        const displayed = getStoreNotifications();
        const byId = new Map(displayed.map((n) => [n.id, n.message]));
        expect(byId.get('habit-reminder-h-a')).toBe('Time to complete your habit: Stretch');
        expect(byId.get('habit-reminder-h-d')).toBe('Time to complete your habit: Draw');
        expect(byId.has('habit-reminder-h-b')).toBe(false);
        localStorage.clear();
    });
});