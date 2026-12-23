import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createTestDb, type TestDb } from '../../db/test-db';
import { seedUser, seedCreature, seedHabit } from '../../db/fixtures';
import {
	buildHabitNudgeOpenedEvent,
	buildHabitNudgeSentEvent,
	createHabitNudgeDigestHtml,
	DEFAULT_HABIT_NUDGE_COOLDOWN_DAYS,
	resolveHabitNudgeCooldownDays,
	runHabitNudgesTask
} from '$lib/server/tasks/habitNudges';
import { TaskScheduler } from '$lib/server/tasks/scheduler';
import { habitCompletion, notification, userPreferences } from '$lib/server/db/schema';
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

	it('keeps the username out of the AI prompt when it is in the creature name or habit title', async () => {
		const user = await seedUser(testDb.db, {
			email: 'match@example.com',
			username: 'kyle_hero',
			emailVerified: true,
			timezone: 'America/Chicago'
		});
		await seedCreature(testDb.db, user.id, { name: 'Sir Kyle Hero', race: 'elf', class: 'archer' });
		await seedHabit(testDb.db, user.id, { title: 'Kyle Hero morning run', startDate: '2026-06-01' });
		await testDb.db.insert(userPreferences).values({
			userId: user.id,
			emailNotifications: 0,
			inAppNotifications: 1,
			reminderNotifications: 1
		});
		const mockFetch = vi.fn().mockResolvedValue(
			Response.json({
				model: 'deepseek/deepseek-v4.1-flash-1214',
				provider: 'Morph',
				choices: [{ message: { content: JSON.stringify({ nudges: [{ habitIndex: 0, title: 'A fresh start', body: 'One short session today restarts your streak and earns fresh XP together.' }] }) } }],
				usage: { prompt_tokens: 200, completion_tokens: 80, total_tokens: 280, cost: 0.00008 }
			})
		);
		const { provider } = createMockEmailProvider();
		await runHabitNudgesTask({
			now: new Date('2026-06-15T23:00:00Z'),
			nudgeHour: 18,
			emailProvider: provider,
			aiOptions: { config: { apiKey: 'sk-or-test' }, fetchImpl: mockFetch as unknown as typeof fetch }
		});
		const requestBody = String((mockFetch.mock.calls[0] as [string, RequestInit])[1].body);
		expect(requestBody).toContain('Creature name: Adventurer');
		expect(requestBody).toContain('morning run');
		expect(requestBody).not.toMatch(/kyle/i);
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

		// Verify DB rows (1 unread in-app nudge + 1 email delivery marker)
		const chicagoRows = await testDb.db
			.select()
			.from(notification)
			.where(eq(notification.userId, chicagoEmailUser.id));
		const chicagoInApp = chicagoRows.filter((row) => row.type === 'habit_nudge');
		const chicagoEmail = chicagoRows.filter((row) => row.type === 'habit_nudge_email');
		expect(chicagoInApp).toHaveLength(1);
		expect(chicagoInApp[0].readAt).toBeNull();
		expect(chicagoEmail).toHaveLength(1);
		expect(chicagoEmail[0].readAt).not.toBeNull();
		expect(JSON.parse(chicagoEmail[0].body)).toMatchObject({ status: 'sent' });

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
		expect(row.type).toBe('habit_nudge_email');
		expect(row.readAt).not.toBeNull();

		const second = await runHabitNudgesTask({ now, nudgeHour: 18, emailProvider: provider });
		expect(second.usersNudged).toBe(0);
		expect(sent).toHaveLength(1);
	});

	it('releases the daily email claim when sendEmail fails so retries succeed without duplicating inbox rows', async () => {
		const now = new Date('2026-06-15T18:00:00Z');

		const emailOnlyUser = await seedUser(testDb.db, {
			email: 'retry-email@example.com',
			username: 'retryemail',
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

		const dualChannelUser = await seedUser(testDb.db, {
			email: 'retry-dual@example.com',
			username: 'retrydual',
			emailVerified: true,
			timezone: 'UTC'
		});
		await seedHabit(testDb.db, dualChannelUser.id, { title: 'Read 10 Pages', startDate: '2026-06-01' });
		await testDb.db.insert(userPreferences).values({
			userId: dualChannelUser.id,
			emailNotifications: 1,
			inAppNotifications: 1,
			reminderNotifications: 1
		});

		let shouldFail = true;
		const sent: EmailOptions[] = [];
		const flakyProvider: EmailProvider = {
			sendEmail: vi.fn(async (options: EmailOptions) => {
				if (shouldFail) {
					return { success: false, error: 'Resend 503' };
				}
				sent.push(options);
				return { success: true };
			})
		};

		// First run: email fails. Email-only user is NOT marked nudged; dual user gets in-app only.
		const run1 = await runHabitNudgesTask({ now, nudgeHour: 18, emailProvider: flakyProvider });
		expect(run1.emailsSent).toBe(0);
		expect(run1.usersNudged).toBe(1); // Only dualChannelUser (via in-app)
		expect(run1.notificationsCreated).toBe(1);

		const emailOnlyRowsAfterFail = await testDb.db
			.select()
			.from(notification)
			.where(eq(notification.userId, emailOnlyUser.id));
		expect(emailOnlyRowsAfterFail).toHaveLength(0);

		// Second run: email recovers. Both users receive their email, and dual user gets NO duplicate in-app row.
		shouldFail = false;
		const run2 = await runHabitNudgesTask({ now, nudgeHour: 18, emailProvider: flakyProvider });
		expect(run2.emailsSent).toBe(2);
		expect(run2.notificationsCreated).toBe(0);
		expect(sent.map((s) => s.to).sort()).toEqual([
			'retry-dual@example.com',
			'retry-email@example.com'
		]);

		const dualInAppRows = (
			await testDb.db.select().from(notification).where(eq(notification.userId, dualChannelUser.id))
		).filter((r) => r.type === 'habit_nudge');
		expect(dualInAppRows).toHaveLength(1);
	});

	it('does not pay for new AI copy when only the email is outstanding', async () => {
		const owner = await seedUser(testDb.db, { emailVerified: true, timezone: 'UTC' });
		await seedHabit(testDb.db, owner.id, { title: 'Evening Walk', startDate: '2026-06-01' });
		await testDb.db.insert(userPreferences).values({
			userId: owner.id,
			emailNotifications: 1,
			inAppNotifications: 1,
			reminderNotifications: 1
		});

		const fetchImpl = vi.fn().mockResolvedValue(new Response('{}', { status: 500 }));
		const run = (day: string, emailProvider: EmailProvider) =>
			runHabitNudgesTask({
				now: new Date(`${day}T18:00:00Z`),
				nudgeHour: 18,
				emailProvider,
				aiOptions: {
					config: { apiKey: 'sk-or-test' },
					fetchImpl: fetchImpl as unknown as typeof fetch
				}
			});
		const failing: EmailProvider = { sendEmail: async () => ({ success: false, error: '503' }) };
		const unconfigured: EmailProvider = { ...failing, isConfigured: () => false };

		await run('2026-06-15', failing);
		const callsAfterFirstRun = fetchImpl.mock.calls.length;
		expect(callsAfterFirstRun).toBeGreaterThan(0);

		const retry = await run('2026-06-16', failing);
		expect(retry.fallbackCount).toBe(1);
		const skipped = await run('2026-06-17', unconfigured);
		expect(skipped.fallbackCount).toBe(0);
		expect(fetchImpl.mock.calls.length).toBe(callsAfterFirstRun);
	});

	it('prevents duplicate notifications and emails when two scheduler processes run concurrently', async () => {
		const now = new Date('2026-06-15T18:00:00Z');
		const owner = await seedUser(testDb.db, {
			email: 'race@example.com',
			username: 'raceuser',
			emailVerified: true,
			timezone: 'UTC'
		});
		await seedHabit(testDb.db, owner.id, { title: 'Race Habit', startDate: '2026-06-01' });
		await testDb.db.insert(userPreferences).values({
			userId: owner.id,
			emailNotifications: 1,
			inAppNotifications: 1,
			reminderNotifications: 1
		});

		const { provider, sent } = createMockEmailProvider();

		await Promise.all([
			runHabitNudgesTask({ now, nudgeHour: 18, emailProvider: provider }),
			runHabitNudgesTask({ now, nudgeHour: 18, emailProvider: provider })
		]);

		const inAppRows = (
			await testDb.db.select().from(notification).where(eq(notification.userId, owner.id))
		).filter((r) => r.type === 'habit_nudge');
		expect(inAppRows).toHaveLength(1);
		expect(sent).toHaveLength(1);
	});

	it('skips nudging a habit completed while AI generation was in flight', async () => {
		const now = new Date('2026-06-15T18:00:00Z');
		const owner = await seedUser(testDb.db, {
			email: 'completed-midflight@example.com',
			username: 'midflightuser',
			emailVerified: true,
			timezone: 'UTC'
		});
		const staleHabit = await seedHabit(testDb.db, owner.id, {
			title: 'Evening Walk',
			startDate: '2026-06-01'
		});
		await testDb.db.insert(userPreferences).values({
			userId: owner.id,
			emailNotifications: 1,
			inAppNotifications: 1,
			reminderNotifications: 1
		});

		const { provider, sent } = createMockEmailProvider();

		const fetchCompletingHabit = vi.fn().mockImplementation(async () => {
			// User completes the habit while the AI call is still running
			await testDb.db.insert(habitCompletion).values({
				habitId: staleHabit.id,
				userId: owner.id,
				completedAt: '2026-06-15',
				experienceEarned: 10
			});
			return new Response(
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
											title: 'Go for a walk',
											body: 'You missed a few days, come take a short walk today.'
										}
									]
								})
							}
						}
					],
					usage: { prompt_tokens: 180, completion_tokens: 60, total_tokens: 240, cost: 0.00007 }
				}),
				{ status: 200 }
			);
		});

		const summary = await runHabitNudgesTask({
			now,
			nudgeHour: 18,
			emailProvider: provider,
			aiOptions: {
				config: { apiKey: 'sk-or-test' },
				fetchImpl: fetchCompletingHabit as unknown as typeof fetch
			}
		});

		expect(summary.usersNudged).toBe(0);
		expect(summary.notificationsCreated).toBe(0);
		expect(summary.emailsSent).toBe(0);
		expect(sent).toHaveLength(0);
		const rows = await testDb.db
			.select()
			.from(notification)
			.where(eq(notification.userId, owner.id));
		expect(rows).toHaveLength(0);
	});

	it('leaves a pending email marker indeterminate when finalization fails and never infers delivery from stored habit IDs', async () => {
		const now = new Date('2026-06-15T18:00:00Z');
		const owner = await seedUser(testDb.db, {
			email: 'finalize@example.com',
			username: 'finalizeuser',
			emailVerified: true,
			timezone: 'UTC'
		});
		const staleHabit = await seedHabit(testDb.db, owner.id, {
			title: 'Evening Walk',
			startDate: '2026-06-01'
		});
		await testDb.db.insert(userPreferences).values({
			userId: owner.id,
			emailNotifications: 1,
			inAppNotifications: 0,
			reminderNotifications: 1
		});

		const { provider, sent } = createMockEmailProvider();

		// Simulate the send succeeding but the follow-up DB promotion to 'sent' failing.
		await testDb.client.execute(`
			CREATE TRIGGER fail_habit_nudge_finalize
			BEFORE UPDATE OF body ON notification
			WHEN OLD.type = 'habit_nudge_email'
			BEGIN
				SELECT RAISE(ABORT, 'simulated finalization failure');
			END;
		`);

		const first = await runHabitNudgesTask({ now, nudgeHour: 18, emailProvider: provider });
		expect(first.emailsSent).toBe(1);
		expect(sent).toHaveLength(1);

		const [pendingRow] = await testDb.db
			.select()
			.from(notification)
			.where(eq(notification.userId, owner.id));
		expect(pendingRow.type).toBe('habit_nudge_email');
		expect(JSON.parse(pendingRow.body)).toEqual({
			status: 'pending',
			habitIds: [staleHabit.id]
		});

		await testDb.client.execute('DROP TRIGGER fail_habit_nudge_finalize');

		// Even after the DB recovers, the indeterminate claim stays pending: no resend
		// and no promotion based solely on the habit IDs stored at claim time.
		const second = await runHabitNudgesTask({ now, nudgeHour: 18, emailProvider: provider });
		expect(second.emailsSent).toBe(0);
		expect(second.usersNudged).toBe(0);
		expect(sent).toHaveLength(1);

		const [stillPendingRow] = await testDb.db
			.select()
			.from(notification)
			.where(eq(notification.userId, owner.id));
		expect(stillPendingRow.type).toBe('habit_nudge_email');
		expect(JSON.parse(stillPendingRow.body)).toEqual({
			status: 'pending',
			habitIds: [staleHabit.id]
		});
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
			inAppDelivered: true,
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

	it('fails closed when a targeted run receives an empty or whitespace userId', async () => {
		const now = new Date('2026-06-15T18:00:00Z');
		const owner = await seedUser(testDb.db, {
			email: 'targeted@example.com',
			username: 'targeteduser',
			emailVerified: true,
			timezone: 'UTC'
		});
		await seedHabit(testDb.db, owner.id, {
			title: 'Daily Walk',
			startDate: '2026-06-01'
		});

		const { provider, sent } = createMockEmailProvider();
		const emptySummary = await runHabitNudgesTask({
			now,
			ignoreLocalHour: true,
			userId: '',
			emailProvider: provider
		});
		const whitespaceSummary = await runHabitNudgesTask({
			now,
			ignoreLocalHour: true,
			userId: '   ',
			emailProvider: provider
		});

		expect(emptySummary.usersEvaluated).toBe(0);
		expect(emptySummary.notificationsCreated).toBe(0);
		expect(whitespaceSummary.usersEvaluated).toBe(0);
		expect(whitespaceSummary.notificationsCreated).toBe(0);
		expect(sent).toHaveLength(0);
		expect(await testDb.db.select().from(notification)).toHaveLength(0);
	});

	it('spaces nudges out across the multi-day cooldown even after the user dismisses them', async () => {
		const day0 = new Date('2026-06-15T18:00:00Z');
		const day1 = new Date('2026-06-16T18:00:00Z');
		const day2 = new Date('2026-06-17T18:00:00Z');
		const day3 = new Date('2026-06-18T18:00:00Z');

		const owner = await seedUser(testDb.db, {
			email: 'spacing@example.com',
			username: 'spacinguser',
			emailVerified: true,
			timezone: 'UTC'
		});
		await seedHabit(testDb.db, owner.id, { title: 'Evening Walk', startDate: '2026-06-01' });
		await testDb.db.insert(userPreferences).values({
			userId: owner.id,
			emailNotifications: 1,
			inAppNotifications: 1,
			reminderNotifications: 1
		});

		const { provider, sent } = createMockEmailProvider();

		// Default cooldown is 3 days.
		expect(DEFAULT_HABIT_NUDGE_COOLDOWN_DAYS).toBe(3);
		expect(resolveHabitNudgeCooldownDays(5)).toBe(5);
		expect(resolveHabitNudgeCooldownDays(0)).toBe(3);

		// Day 0: user receives both in-app and email nudge.
		const runDay0 = await runHabitNudgesTask({ now: day0, nudgeHour: 18, emailProvider: provider });
		expect(runDay0.usersNudged).toBe(1);
		expect(runDay0.notificationsCreated).toBe(1);
		expect(runDay0.emailsSent).toBe(1);

		// User clears the notification from the bell panel on Day 0.
		await testDb.db
			.update(notification)
			.set({ dismissedAt: day0.toISOString(), readAt: day0.toISOString() })
			.where(eq(notification.userId, owner.id));

		// Day +1 and Day +2: still inside the 3-day cooldown window -> skipped.
		const runDay1 = await runHabitNudgesTask({ now: day1, nudgeHour: 18, emailProvider: provider });
		expect(runDay1.usersNudged).toBe(0);
		expect(runDay1.notificationsCreated).toBe(0);
		expect(runDay1.emailsSent).toBe(0);

		const runDay2 = await runHabitNudgesTask({ now: day2, nudgeHour: 18, emailProvider: provider });
		expect(runDay2.usersNudged).toBe(0);
		expect(runDay2.notificationsCreated).toBe(0);
		expect(runDay2.emailsSent).toBe(0);
		expect(sent).toHaveLength(1);

		// Day +3: cooldown elapsed -> eligible again!
		const runDay3 = await runHabitNudgesTask({ now: day3, nudgeHour: 18, emailProvider: provider });
		expect(runDay3.usersNudged).toBe(1);
		expect(runDay3.notificationsCreated).toBe(1);
		expect(runDay3.emailsSent).toBe(1);
		expect(sent).toHaveLength(2);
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
