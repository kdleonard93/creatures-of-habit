import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
	computeNextReminderDelayMs,
	NotificationManager
} from '../../lib/notifications/NotificationManager';
import type { NotificationPlugin } from '../../lib/notifications/NotificationManager';
import { get } from 'svelte/store';
import { notifications } from '../../lib/notifications/NotificationStore';
import type { NotificationBackend, NotificationCategory, NotificationChannel } from '../../lib/types';

// Mock the browser Notification API
class MockNotification {
    static permission = 'granted';
    static requestPermission = vi.fn().mockResolvedValue('granted');
    
    constructor(public title: string, public options?: string) {}
    
    close = vi.fn();
    onclick = null;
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
        // Reset notification store before each test
        notifications.set([]);
        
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

    it('should work with plugins', async () => {
        const emailPlugin: NotificationPlugin = { send: () => {} };
        
        // Spy on plugin method
        const emailSpy = vi.spyOn(emailPlugin, 'send');
        
        // Register plugin
        notificationManager.registerPlugin(emailPlugin);
        
        // Show notifications
        await showTestNotification('test-7', 'Email Plugin Test', 'email', 'Email Plugin Test');
        await showTestNotification('test-8', 'In-App Test', 'in-app', 'In-App Test');
        
        // Plugin should be called for both notifications
        expect(emailSpy).toHaveBeenCalledTimes(2);
        expect(emailSpy).toHaveBeenCalledWith(expect.objectContaining({
            id: 'test-7',
            message: 'Email Plugin Test',
            type: 'email'
        }));
        expect(emailSpy).toHaveBeenCalledWith(expect.objectContaining({
            id: 'test-8',
            message: 'In-App Test',
            type: 'in-app'
        }));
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
});