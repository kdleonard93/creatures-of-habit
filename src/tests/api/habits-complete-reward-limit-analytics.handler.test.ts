import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	capture: vi.fn(),
	captureException: vi.fn()
}));

vi.mock('posthog-node', () => ({
	PostHog: vi.fn().mockImplementation(() => ({
		capture: mocks.capture,
		captureException: mocks.captureException,
		shutdown: vi.fn().mockResolvedValue(undefined)
	}))
}));

vi.mock('$lib/plugins/PostHog', () => ({
	getPostHogKey: () => 'phc_test_key',
	POSTHOG_INGEST_HOST: 'https://us.i.posthog.com'
}));

vi.mock('$app/server', () => ({
	getRequestEvent: vi.fn(() => null)
}));

import { createTestDb, type TestDb } from '../db/test-db';
import { seedUser, seedCreature, seedHabit } from '../db/fixtures';
import { createRequestEvent } from '../helpers/requestEvent';
import { clearRateLimitStore } from '$lib/server/rateLimit';

describe('daily reward limit PostHog analytics from habit completion', () => {
	let testDb: TestDb;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
		clearRateLimitStore();
		mocks.capture.mockClear();
		mocks.captureException.mockClear();
		vi.stubEnv('VITEST', '');
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-01-10T12:00:00Z'));
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllEnvs();
		testDb.close();
	});

	async function completeAndCaptureEvents(userRecord: { id: string; timezone?: string | null }, habitId: string) {
		vi.resetModules();
		const { POST } = await import('../../routes/api/habits/[id]/complete/+server');
		const response = await POST(
			createRequestEvent({
				method: 'POST',
				url: `/api/habits/${habitId}/complete`,
				params: { id: habitId },
				user: userRecord
			})
		);
		expect(response.status).toBe(200);
		return {
			body: await response.json(),
			events: mocks.capture.mock.calls.map(([message]) => message)
		};
	}

	it('marks rewarded completions with reward_limited false and sends habit gold_earned', async () => {
		const userRecord = await seedUser(testDb.db, {
			email: 'secret@example.com',
			username: 'secretuser',
			timezone: 'UTC'
		});
		await seedCreature(testDb.db, userRecord.id, { gold: 0 });
		const habit = await seedHabit(testDb.db, userRecord.id, {
			difficulty: 'medium',
			startDate: '2026-01-01'
		});

		const { body, events } = await completeAndCaptureEvents(userRecord, habit.id);
		const completedEvent = events.find((event) => event.event === 'habit_completed');
		expect(completedEvent?.properties).toMatchObject({
			reward_limited: false,
			experience_earned: 20,
			gold_earned: 10
		});
		const habitGoldEvents = events.filter(
			(event) => event.event === 'gold_earned' && event.properties.source === 'habit'
		);
		expect(habitGoldEvents).toHaveLength(1);
		expect(habitGoldEvents[0].properties).toMatchObject({
			source: 'habit',
			amount: 10,
			total_gold: body.newGold
		});
		const serialized = JSON.stringify(events);
		expect(serialized).not.toContain('secret@example.com');
		expect(serialized).not.toContain('secretuser');
	});

	it('marks limited completions with reward_limited true, sends no habit gold_earned, and leaks no PII', async () => {
		const userRecord = await seedUser(testDb.db, {
			email: 'secret@example.com',
			username: 'secretuser',
			timezone: 'UTC',
			rewardDate: '2026-01-10',
			rewardedCompletions: 10
		});
		await seedCreature(testDb.db, userRecord.id, { gold: 0 });
		const habit = await seedHabit(testDb.db, userRecord.id, {
			difficulty: 'medium',
			startDate: '2026-01-01'
		});

		const { events } = await completeAndCaptureEvents(userRecord, habit.id);
		const completedEvent = events.find((event) => event.event === 'habit_completed');
		expect(completedEvent?.properties).toMatchObject({
			reward_limited: true,
			experience_earned: 0,
			gold_earned: 0
		});
		expect(completedEvent?.distinctId).toBe(userRecord.id);
		expect(
			events.filter(
				(event) => event.event === 'gold_earned' && event.properties.source === 'habit'
			)
		).toHaveLength(0);
		const serialized = JSON.stringify(events);
		expect(serialized).not.toContain('secret@example.com');
		expect(serialized).not.toContain('secretuser');
	});
});
