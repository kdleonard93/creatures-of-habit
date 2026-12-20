import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createTestDb, type TestDb } from '../../db/test-db';
import { seedUser, seedCreature, seedHabit } from '../../db/fixtures';
import {
	buildHabitNudgeOpenedEvent,
	buildHabitNudgeSentEvent,
	createHabitNudgeDigestHtml,
	runHabitNudgesTask
} from '$lib/server/tasks/habitNudges';
import { TaskScheduler } from '$lib/server/tasks/scheduler';
import { notification, userPreferences } from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
import type { EmailOptions, EmailProvider } from '$lib/types';

function createMockEmailProvider() {
	const sent: EmailOptions[] = [];
	const provider: EmailProvider = {
		sendEmail: vi.fn(async (options: EmailOptions) => {
			sent.push(options);
			return { success: true };
		})
	};
	return { provider, sent };
}

describe('habitNudges scheduler task (real DB)', () => {
	let testDb: TestDb;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
	});

	afterEach(() => {
		testDb.close();
	});

	it('targets users in their local nudge hour, respects preferences, gates email digest, and deduplicates per day', async () => {
		// 2026-06-15T23:00:00Z => 18:00 America/Chicago (matches nudgeHour=18), 23:00 UTC (does not match)
		const now = new Date('2026-06-15T23:00:00Z');

		const chicagoEmailUser = await seedUser(testDb.db, {
			email: 'chicago@example.com',
			username: 'chicagouser',
			emailVerified: true,
			timezone: 'America/Chicago'
		});
		await seedCreature(testDb.db, chicagoEmailUser.id, { name: 'Alden', race: 'elf', class: 'archer' });
		await seedHabit(testDb.db, chicagoEmailUser.id, { title: 'Morning Run', startDate: '2026-06-01' });
		await testDb.db.insert(userPreferences).values({
			userId: chicagoEmailUser.id,
			emailNotifications: 1,
			inAppNotifications: 1,
			reminderNotifications: 1
		});

		const chicagoInAppOnlyUser = await seedUser(testDb.db, {
			email: 'inapp@example.com',
			username: 'inappuser',
			emailVerified: true,
			timezone: 'America/Chicago'
		});
		await seedCreature(testDb.db, chicagoInAppOnlyUser.id, { name: 'Krag' });
		await seedHabit(testDb.db, chicagoInAppOnlyUser.id, { title: 'Daily Stretch', startDate: '2026-06-01' });
		await testDb.db.insert(userPreferences).values({
			userId: chicagoInAppOnlyUser.id,
			emailNotifications: 0,
			inAppNotifications: 1,
			reminderNotifications: 1
		});

		const optedOutRemindersUser = await seedUser(testDb.db, {
			email: 'muted@example.com',
			username: 'muteduser',
			emailVerified: true,
			timezone: 'America/Chicago'
		});
		await seedHabit(testDb.db, optedOutRemindersUser.id, { title: 'Read Book', startDate: '2026-06-01' });
		await testDb.db.insert(userPreferences).values({
			userId: optedOutRemindersUser.id,
			emailNotifications: 1,
			inAppNotifications: 1,
			reminderNotifications: 0
		});

		const utcUserWrongHour = await seedUser(testDb.db, {
			email: 'utc@example.com',
			username: 'utcuser',
			emailVerified: true,
			timezone: 'UTC'
		});
		await seedHabit(testDb.db, utcUserWrongHour.id, { title: 'Meditate', startDate: '2026-06-01' });

		const mockFetch = vi.fn().mockImplementation(() =>
			Promise.resolve(
				new Response(
					JSON.stringify({
						model: 'deepseek/deepseek-v4.1-flash-1214',
						provider: 'Morph',
						choices: [
							{
								message: {
									content: JSON.stringify({
										nudges: [
											{
												habitIndex: 0,
												title: 'Time for a quick comeback',
												body: 'One short session today restarts your streak and earns fresh XP together.'
											}
										]
									})
								}
							}
						],
						usage: { prompt_tokens: 200, completion_tokens: 80, total_tokens: 280, cost: 0.00008 }
					}),
					{ status: 200 }
				)
			)
		);

		const { provider, sent } = createMockEmailProvider();

		const firstRun = await runHabitNudgesTask({
			now,
			nudgeHour: 18,
			emailProvider: provider,
			aiOptions: {
				config: { apiKey: 'sk-or-test' },
				fetchImpl: mockFetch as unknown as typeof fetch
			}
		});

		expect(firstRun.usersNudged).toBe(2);
		expect(firstRun.notificationsCreated).toBe(2);
		expect(firstRun.emailsSent).toBe(1);
		expect(firstRun.aiSuccessCount).toBe(2);
		expect(sent).toHaveLength(1);
		expect(sent[0].to).toBe('chicago@example.com');
		expect(sent[0].html).toContain('Time for a quick comeback');

		// Verify DB rows
		const chicagoRows = await testDb.db
			.select()
			.from(notification)
			.where(eq(notification.userId, chicagoEmailUser.id));
		expect(chicagoRows).toHaveLength(1);
		expect(chicagoRows[0].readAt).toBeNull();

		const mutedRows = await testDb.db
			.select()
			.from(notification)
			.where(eq(notification.userId, optedOutRemindersUser.id));
		expect(mutedRows).toHaveLength(0);

		const utcRows = await testDb.db
			.select()
			.from(notification)
			.where(eq(notification.userId, utcUserWrongHour.id));
		expect(utcRows).toHaveLength(0);

		// Re-running on the same local day (e.g. after a server restart) sends ZERO duplicates
		const secondRun = await runHabitNudgesTask({
			now: new Date('2026-06-15T23:30:00Z'),
			nudgeHour: 18,
			emailProvider: provider,
			aiOptions: {
				config: { apiKey: 'sk-or-test' },
				fetchImpl: mockFetch as unknown as typeof fetch
			}
		});
		expect(secondRun.usersNudged).toBe(0);
		expect(secondRun.notificationsCreated).toBe(0);
		expect(secondRun.emailsSent).toBe(0);
		expect(sent).toHaveLength(1);
	});

	it('deduplicates email-only users across restarts without creating unread bell items', async () => {
		const now = new Date('2026-06-15T18:00:00Z');
		const emailOnlyUser = await seedUser(testDb.db, {
			email: 'digest@example.com',
			username: 'digestuser',
			emailVerified: true,
			timezone: 'UTC'
		});
		await seedHabit(testDb.db, emailOnlyUser.id, { title: 'Evening Walk', startDate: '2026-06-01' });
		await testDb.db.insert(userPreferences).values({
			userId: emailOnlyUser.id,
			emailNotifications: 1,
			inAppNotifications: 0,
			reminderNotifications: 1
		});

		const { provider, sent } = createMockEmailProvider();

		// No OPENROUTER_API_KEY configured -> exercises templated fallback copy cleanly
		const first = await runHabitNudgesTask({ now, nudgeHour: 18, emailProvider: provider });
		expect(first.usersNudged).toBe(1);
		expect(first.emailsSent).toBe(1);
		expect(first.fallbackCount).toBe(1);

		const [row] = await testDb.db
			.select()
			.from(notification)
			.where(eq(notification.userId, emailOnlyUser.id));
		expect(row.readAt).not.toBeNull();

		const second = await runHabitNudgesTask({ now, nudgeHour: 18, emailProvider: provider });
		expect(second.usersNudged).toBe(0);
		expect(sent).toHaveLength(1);
	});

	it('escapes HTML in digest emails and builds PII-free PostHog nudge funnel events', () => {
		const html = createHabitNudgeDigestHtml({
			username: '<script>evil</script>',
			creatureName: 'Alden <b>Brave</b>',
			nudges: [
				{
					habitId: 'h-1',
					habitTitle: 'Run',
					missedOccurrences: 2,
					title: 'Check in <img src=x>',
					body: 'One step & a fresh start.'
				}
			]
		});
		expect(html).not.toContain('<script>evil</script>');
		expect(html).not.toContain('<img src=x>');
		expect(html).toContain('&lt;script&gt;evil&lt;/script&gt;');
		expect(html).toContain('One step &amp; a fresh start.');

		const sentEvt = buildHabitNudgeSentEvent({
			nudgeCount: 2,
			source: 'ai',
			emailSent: true,
			inAppEnabled: true,
			maxMissedOccurrences: 4,
			habitIds: ['h-1', 'h-2']
		});
		expect(sentEvt.event).toBe('habit_nudge_sent');
		expect(sentEvt.properties).not.toHaveProperty('email');

		const openedEvt = buildHabitNudgeOpenedEvent({
			notificationId: 'n-1',
			habitId: 'h-1'
		});
		expect(openedEvt.event).toBe('habit_nudge_opened');
		expect(openedEvt.properties).toEqual({
			notification_id: 'n-1',
			habit_id: 'h-1',
			mark_all: false
		});
	});

	it('TaskScheduler supports runOnStart and runTaskNow', async () => {
		const scheduler = new TaskScheduler();
		const spy = vi.fn().mockResolvedValue(undefined);
		scheduler.registerTask('test-job', spy, 60_000, { runOnStart: true });

		scheduler.start();
		await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(1));

		await scheduler.runTaskNow('test-job');
		expect(spy).toHaveBeenCalledTimes(2);

		scheduler.stop();
	});
});
