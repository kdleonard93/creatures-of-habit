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

describe('milestone PostHog analytics from habit completion', () => {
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

	it('captures one event per unlock and includes milestone Gold in gold_earned without PII', async () => {
		const user = await seedUser(testDb.db, {
			email: 'secret@example.com',
			username: 'secretuser',
			timezone: 'UTC',
			activeDays: 13,
			lastActiveDate: '2026-01-05'
		});
		await seedCreature(testDb.db, user.id, { gold: 0 });
		const walk = await seedHabit(testDb.db, user.id, { startDate: '2026-01-01' });

		vi.resetModules();
		const { POST } = await import('../../routes/api/habits/[id]/complete/+server');
		const response = await POST(
			createRequestEvent({
				method: 'POST',
				url: `/api/habits/${walk.id}/complete`,
				params: { id: walk.id },
				user
			})
		);
		expect(response.status).toBe(200);
		const body = await response.json();

		const events = mocks.capture.mock.calls.map(([message]) => message);
		const unlockEvents = events.filter((event) => event.event === 'milestone_unlocked');
		expect(unlockEvents).toHaveLength(3);
		expect(
			unlockEvents
				.map((event) => event.properties.milestone_key)
				.sort()
		).toEqual(['active_days_14', 'active_days_3', 'active_days_7']);
		for (const event of unlockEvents) {
			expect(event.distinctId).toBe(user.id);
			expect(event.properties).toMatchObject({
				milestone_key: expect.any(String),
				active_days: expect.any(Number),
				gold: expect.any(Number)
			});
		}

		const milestoneGoldEvents = events.filter(
			(event) => event.event === 'gold_earned' && event.properties.source === 'milestone'
		);
		expect(milestoneGoldEvents).toHaveLength(1);
		expect(milestoneGoldEvents[0].properties).toMatchObject({
			source: 'milestone',
			amount: 150,
			total_gold: body.newGold
		});

		const serialized = JSON.stringify(events);
		expect(serialized).not.toContain('secret@example.com');
		expect(serialized).not.toContain('secretuser');
		for (const event of unlockEvents) {
			for (const key of ['email', 'username', 'name']) {
				expect(event.properties).not.toHaveProperty(key);
			}
		}
	});
});
