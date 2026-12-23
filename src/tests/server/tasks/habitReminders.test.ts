import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from '../../db/test-db';
import { seedHabit, seedUser } from '../../db/fixtures';
import {
	habit,
	habitCompletion,
	habitFrequency,
	notification,
	userPreferences
} from '$lib/server/db/schema';
import { runHabitRemindersTask } from '$lib/server/tasks/habitReminders';
import { GET } from '../../../routes/api/notifications/inbox/+server';
import { createRequestEvent } from '../../helpers/requestEvent';
import { clearRateLimitStore } from '$lib/server/rateLimit';
import type { EmailOptions, EmailProvider } from '$lib/types';

// Monday, June 15, 2026, 09:00 in Chicago.
const NINE_AM_CHICAGO = new Date('2026-06-15T14:00:00Z');
const MINUTE = 60_000;

function after(date: Date, minutes: number): Date {
	return new Date(date.getTime() + minutes * MINUTE);
}

describe('runHabitRemindersTask (real DB)', () => {
	let testDb: TestDb;
	let owner: Awaited<ReturnType<typeof seedUser>>;
	let sent: EmailOptions[];
	let emailProvider: EmailProvider;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
		clearRateLimitStore();
		sent = [];
		emailProvider = {
			sendEmail: vi.fn(async (options: EmailOptions) => {
				sent.push(options);
				return { success: true };
			})
		};
		owner = await seedUser(testDb.db, { timezone: 'America/Chicago' });
		await setPreferences(owner.id, {});
	});

	afterEach(() => {
		testDb.close();
	});

	async function setPreferences(
		userId: string,
		overrides: Partial<typeof userPreferences.$inferInsert>
	) {
		await testDb.db.delete(userPreferences).where(eq(userPreferences.userId, userId));
		await testDb.db.insert(userPreferences).values({
			userId,
			emailNotifications: 1,
			inAppNotifications: 1,
			reminderNotifications: 1,
			...overrides
		});
	}

	function seedReminder(overrides: Partial<typeof habit.$inferInsert> = {}) {
		return seedHabit(testDb.db, owner.id, {
			title: 'Morning Run',
			reminderTime: '09:00',
			...overrides
		});
	}

	function run(now = NINE_AM_CHICAGO) {
		return runHabitRemindersTask({ now, emailProvider });
	}

	async function inboxOf(user: { id: string }) {
		const response = await GET(createRequestEvent({ url: '/api/notifications/inbox', user }));
		return (await response.json()) as {
			notifications: Array<{ type: string; habitId: string; body: string }>;
			unreadCount: number;
		};
	}

	it('sends one inbox item and one email to the habit owner only', async () => {
		const other = await seedUser(testDb.db, {
			email: 'other@example.com',
			username: 'otheruser',
			timezone: 'America/Chicago'
		});
		await setPreferences(other.id, {});
		const reminder = await seedReminder();

		expect(await run()).toEqual({ notificationsCreated: 1, emailsSent: 1 });

		expect(sent).toHaveLength(1);
		expect(sent[0].to).toBe(owner.email);
		expect(sent[0].subject).toContain('Morning Run');

		const inbox = await inboxOf(owner);
		expect(inbox.unreadCount).toBe(1);
		expect(inbox.notifications).toHaveLength(1);
		expect(inbox.notifications[0]).toMatchObject({
			type: 'reminder',
			habitId: reminder.id,
			body: 'Time to complete your habit: Morning Run'
		});
		expect((await inboxOf(other)).notifications).toEqual([]);
	});

	it('sends once across repeated and concurrent runs, then again the next day', async () => {
		await seedReminder();

		await Promise.all([run(), run()]);
		await run(after(NINE_AM_CHICAGO, 1));
		expect(sent).toHaveLength(1);
		expect((await inboxOf(owner)).notifications).toHaveLength(1);

		await run(after(NINE_AM_CHICAGO, 24 * 60));
		expect(sent).toHaveLength(2);
	});

	it.each([
		['the user turns email off', () => setPreferences(owner.id, { emailNotifications: 0 })],
		['the reminder is removed', () => testDb.db.update(habit).set({ reminderTime: null })]
	])('stops emails still waiting in the current run when %s', async (_name, change) => {
		await seedReminder({ title: 'First' });
		await seedReminder({ title: 'Second' });
		emailProvider.sendEmail = vi.fn(async (options: EmailOptions) => {
			sent.push(options);
			await change();
			return { success: true };
		});

		await run();
		expect(sent).toHaveLength(1);
	});

	it('sends again when the time is moved later the same day', async () => {
		const reminder = await seedReminder();
		await run();
		await testDb.db
			.update(habit)
			.set({ reminderTime: '10:00' })
			.where(eq(habit.id, reminder.id));

		await run(after(NINE_AM_CHICAGO, 60));
		expect(sent).toHaveLength(2);
	});

	it('skips a habit already completed that day but not one completed yesterday', async () => {
		const done = await seedReminder({ title: 'Done Today' });
		const due = await seedReminder({ title: 'Done Yesterday' });
		await testDb.db.insert(habitCompletion).values([
			{ habitId: done.id, userId: owner.id, completedAt: '2026-06-15', experienceEarned: 10 },
			{ habitId: due.id, userId: owner.id, completedAt: '2026-06-14', experienceEarned: 10 }
		]);

		await run();
		expect(sent.map((email) => email.subject)).toEqual([
			expect.stringContaining('Done Yesterday')
		]);
		expect((await inboxOf(owner)).notifications.map((item) => item.habitId)).toEqual([due.id]);
	});

	it.each([
		['before the start date', { startDate: '2026-06-16' }],
		['after the end date', { endDate: '2026-06-14' }],
		['while inactive', { isActive: false }],
		['while archived', { isArchived: true }],
		['without a reminder time', { reminderTime: null }]
	])('sends nothing %s', async (_label, overrides) => {
		await seedReminder(overrides);
		expect(await run()).toEqual({ notificationsCreated: 0, emailsSent: 0 });
		expect(await testDb.db.select().from(notification)).toEqual([]);
	});

	it('sends on the start date and the end date', async () => {
		await seedReminder({ startDate: '2026-06-15', endDate: '2026-06-15' });
		expect((await run()).emailsSent).toBe(1);
	});

	it('follows weekly and custom schedules', async () => {
		const [weekly, monday, tuesday] = await testDb.db
			.insert(habitFrequency)
			.values([
				{ name: 'weekly' },
				{ name: 'custom', days: '[1]' },
				{ name: 'custom', days: '[2]' }
			])
			.returning();
		await seedReminder({ title: 'Weekly Mon', frequencyId: weekly.id, startDate: '2026-06-08' });
		await seedReminder({ title: 'Weekly Tue', frequencyId: weekly.id, startDate: '2026-06-09' });
		await seedReminder({ title: 'Custom Mon', frequencyId: monday.id });
		await seedReminder({ title: 'Custom Tue', frequencyId: tuesday.id });

		await run();
		const bodies = (await inboxOf(owner)).notifications.map((item) => item.body).sort();
		expect(bodies).toEqual([
			'Time to complete your habit: Custom Mon',
			'Time to complete your habit: Weekly Mon'
		]);
	});

	it('sends more than 10 reminders in one run', async () => {
		for (let i = 0; i < 12; i++) {
			await seedReminder({ title: `Habit ${i}` });
		}
		expect(await run()).toEqual({ notificationsCreated: 12, emailsSent: 12 });
	});

	it('uses each saved time zone and falls back to UTC', async () => {
		const tokyo = await seedUser(testDb.db, {
			email: 'tokyo@example.com',
			username: 'tokyouser',
			timezone: 'Asia/Tokyo'
		});
		const noZone = await seedUser(testDb.db, {
			email: 'utc@example.com',
			username: 'utcuser',
			timezone: null
		});
		await setPreferences(tokyo.id, {});
		await setPreferences(noZone.id, {});
		await seedReminder();
		await seedHabit(testDb.db, tokyo.id, { reminderTime: '09:00' });
		await seedHabit(testDb.db, noZone.id, { reminderTime: '09:00' });

		await run();
		expect(sent.map((email) => email.to)).toEqual([owner.email]);

		await run(new Date('2026-06-15T09:00:00Z'));
		expect(sent.map((email) => email.to)).toEqual([owner.email, 'utc@example.com']);

		await run(new Date('2026-06-16T00:00:00Z'));
		expect(sent.at(-1)?.to).toBe('tokyo@example.com');
	});

	it('catches up for a few minutes but never sends early, hours late, or after midnight', async () => {
		await seedReminder();
		expect((await run(after(NINE_AM_CHICAGO, -1))).emailsSent).toBe(0);
		expect((await run(after(NINE_AM_CHICAGO, 15))).emailsSent).toBe(0);
		expect((await run(after(NINE_AM_CHICAGO, 180))).emailsSent).toBe(0);
		expect((await run(after(NINE_AM_CHICAGO, 14))).emailsSent).toBe(1);

		await testDb.db.update(habit).set({ reminderTime: '23:55' });
		// 00:02 the next day in Chicago.
		expect((await run(new Date('2026-06-16T05:02:00Z'))).emailsSent).toBe(0);
	});

	it('sends a midnight reminder', async () => {
		await seedReminder({ reminderTime: '00:00' });
		expect((await run(new Date('2026-06-15T05:00:00Z'))).emailsSent).toBe(1);
	});

	it('sends once when a clock change skips or repeats the reminder time', async () => {
		await seedReminder({ reminderTime: '02:30' });
		// March 8, 2026: 02:00 jumps to 03:00 in Chicago.
		expect((await run(new Date('2026-03-08T07:59:00Z'))).emailsSent).toBe(0);
		expect((await run(new Date('2026-03-08T08:00:00Z'))).emailsSent).toBe(1);

		await testDb.db.update(habit).set({ reminderTime: '01:30' });
		// November 1, 2026: 01:30 happens twice in Chicago.
		expect((await run(new Date('2026-11-01T06:30:00Z'))).emailsSent).toBe(1);
		expect((await run(new Date('2026-11-01T07:30:00Z'))).emailsSent).toBe(0);
	});

	it.each([
		['reminders off', { reminderNotifications: 0 }, 0, 0],
		['email off', { emailNotifications: 0 }, 1, 0],
		['in-app off', { inAppNotifications: 0 }, 0, 1],
		['every channel off', { emailNotifications: 0, inAppNotifications: 0 }, 0, 0]
	])('respects settings: %s', async (_label, prefs, notificationsCreated, emailsSent) => {
		await setPreferences(owner.id, prefs);
		await seedReminder();
		expect(await run()).toEqual({ notificationsCreated, emailsSent });
		expect(sent).toHaveLength(emailsSent);

		// The hidden email claim must not appear if in-app is turned on later.
		await setPreferences(owner.id, {});
		expect((await inboxOf(owner)).notifications).toHaveLength(notificationsCreated);
	});

	it('defaults to in-app only and skips unverified users', async () => {
		await testDb.db.delete(userPreferences);
		const unverified = await seedUser(testDb.db, {
			email: 'new@example.com',
			username: 'newuser',
			emailVerified: false,
			timezone: 'America/Chicago'
		});
		await seedReminder();
		await seedHabit(testDb.db, unverified.id, { reminderTime: '09:00' });
		expect(await run()).toEqual({ notificationsCreated: 1, emailsSent: 0 });
	});

	it('retries a failed email with the same idempotency key and no second inbox item', async () => {
		await seedReminder();
		const keys: Array<string | undefined> = [];
		let failNext = true;
		emailProvider.sendEmail = async (options) => {
			keys.push(options.idempotencyKey);
			const success = !failNext;
			failNext = false;
			return { success };
		};

		expect(await run()).toEqual({ notificationsCreated: 1, emailsSent: 0 });
		expect(await run(after(NINE_AM_CHICAGO, 1))).toEqual({
			notificationsCreated: 0,
			emailsSent: 1
		});
		expect(keys).toHaveLength(2);
		expect(keys[0]).toBeTruthy();
		expect(keys[1]).toBe(keys[0]);
	});

	it('does not retry a failed email once the habit is completed', async () => {
		const reminder = await seedReminder();
		emailProvider.sendEmail = vi.fn(async () => ({ success: false }));
		await run();
		await testDb.db.insert(habitCompletion).values({
			habitId: reminder.id,
			userId: owner.id,
			completedAt: '2026-06-15',
			experienceEarned: 10
		});
		await run(after(NINE_AM_CHICAGO, 1));
		expect(emailProvider.sendEmail).toHaveBeenCalledTimes(1);
	});
});
