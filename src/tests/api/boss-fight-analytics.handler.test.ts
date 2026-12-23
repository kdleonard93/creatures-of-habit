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
import { eq } from 'drizzle-orm';
import { bossEncounter, creatureStats, questTemplates } from '$lib/server/db/schema';

describe('boss fight PostHog analytics', () => {
	let testDb: TestDb;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
		clearRateLimitStore();
		mocks.capture.mockClear();
		mocks.captureException.mockClear();
		vi.stubEnv('VITEST', '');
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-01-11T12:00:00Z'));
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllEnvs();
		testDb.close();
	});

	async function seedPlayer(email = 'secret@example.com', username = 'secretuser') {
		const user = await seedUser(testDb.db, {
			email,
			username,
			timezone: 'UTC'
		});
		const creature = await seedCreature(testDb.db, user.id, {
			name: 'Alden',
			class: 'warrior',
			race: 'human'
		});
		await testDb.db.insert(creatureStats).values({
			creatureId: creature.id,
			strength: 10,
			dexterity: 10,
			constitution: 10,
			intelligence: 10,
			wisdom: 10,
			charisma: 10
		});
		const habits = [];
		for (let i = 0; i < 5; i++) {
			habits.push(
				await seedHabit(testDb.db, user.id, {
					title: `Secret Habit Title ${i}`,
					startDate: '2026-01-01'
				})
			);
		}
		return { user, habits };
	}

	it('records fight started, fight ended, story source, and boss Gold without PII', async () => {
		const { user, habits } = await seedPlayer();
		vi.resetModules();
		const [{ POST: startBoss }, { POST: completeHabit }] = await Promise.all([
			import('../../routes/api/quests/boss/start/+server'),
			import('../../routes/api/habits/[id]/complete/+server')
		]);

		const startResponse = await startBoss(
			createRequestEvent({
				method: 'POST',
				url: '/api/quests/boss/start',
				user
			})
		);
		expect(startResponse.status).toBe(200);
		const started = await startResponse.json();

		const startedEvents = mocks.capture.mock.calls
			.map(([message]) => message)
			.filter((event) => event.event === 'boss_fight_started');
		expect(startedEvents).toHaveLength(1);
		expect(startedEvents[0]).toMatchObject({
			distinctId: user.id,
			properties: {
				boss_key: started.encounter.bossKey,
				planned_hits: 5,
				story_source: 'fallback'
			}
		});

		let finalBody: Record<string, unknown> = {};
		for (const habit of habits.slice(0, 4)) {
			const response = await completeHabit(
				createRequestEvent({
					method: 'POST',
					url: `/api/habits/${habit.id}/complete`,
					params: { id: habit.id },
					user
				})
			);
			expect(response.status).toBe(200);
			finalBody = await response.json();
		}
		expect(finalBody.boss).toMatchObject({ result: 'won' });

		const events = mocks.capture.mock.calls.map(([message]) => message);
		const endedEvents = events.filter((event) => event.event === 'boss_fight_ended');
		expect(endedEvents).toHaveLength(1);
		expect(endedEvents[0]).toMatchObject({
			distinctId: user.id,
			properties: {
				boss_key: started.encounter.bossKey,
				result: 'won',
				planned_hits: 5,
				actual_hits: 4,
				story_source: 'fallback',
				skill_uses: 0
			}
		});

		const bossGoldEvents = events.filter(
			(event) => event.event === 'gold_earned' && event.properties.source === 'boss'
		);
		expect(bossGoldEvents).toHaveLength(1);
		expect(bossGoldEvents[0]).toMatchObject({
			distinctId: user.id,
			properties: {
				source: 'boss',
				amount: 100,
				total_gold: finalBody.newGold
			}
		});

		const serialized = JSON.stringify(events);
		expect(serialized).not.toContain('secret@example.com');
		expect(serialized).not.toContain('secretuser');
		expect(serialized).not.toContain('Secret Habit Title');
		for (const event of [...startedEvents, ...endedEvents, ...bossGoldEvents]) {
			for (const key of ['email', 'username', 'name']) {
				expect(event.properties).not.toHaveProperty(key);
			}
		}
	});

	it('records the win and boss Gold even when the nudge lookup fails', async () => {
		const { user, habits } = await seedPlayer();
		vi.resetModules();
		const [{ POST: startBoss }, { POST: completeHabit }] = await Promise.all([
			import('../../routes/api/quests/boss/start/+server'),
			import('../../routes/api/habits/[id]/complete/+server')
		]);
		await startBoss(createRequestEvent({ method: 'POST', url: '/api/quests/boss/start', user }));
		mocks.capture.mockClear();

		await testDb.db.run('ALTER TABLE notification RENAME TO notification_missing');
		try {
			for (const habit of habits.slice(0, 4)) {
				const response = await completeHabit(
					createRequestEvent({
						method: 'POST',
						url: `/api/habits/${habit.id}/complete`,
						params: { id: habit.id },
						user
					})
				);
				expect(response.status).toBe(200);
			}
		} finally {
			await testDb.db.run('ALTER TABLE notification_missing RENAME TO notification');
		}

		const events = mocks.capture.mock.calls.map(([message]) => message);
		expect(events.filter((event) => event.event === 'habit_completed')).toHaveLength(0);
		expect(events.filter((event) => event.event === 'boss_fight_ended')).toHaveLength(1);
		expect(
			events.filter((e) => e.event === 'gold_earned' && e.properties.source === 'boss')
		).toHaveLength(1);
	});

	it('records a lost fight with result, planned hits, and actual hits and no boss Gold when there were no hits', async () => {
		const { user } = await seedPlayer('loss@example.com', 'lossuser');
		await testDb.db.insert(questTemplates).values({
			title: 'Loss Test Quest',
			description: 'Seeded quest template.',
			setting: 'forest',
			difficulty: 'easy'
		});
		vi.resetModules();
		const [{ POST: startBoss }, { GET: getBoss }] = await Promise.all([
			import('../../routes/api/quests/boss/start/+server'),
			import('../../routes/api/quests/boss/+server')
		]);

		const startResponse = await startBoss(
			createRequestEvent({
				method: 'POST',
				url: '/api/quests/boss/start',
				user
			})
		);
		expect(startResponse.status).toBe(200);
		mocks.capture.mockClear();

		vi.setSystemTime(new Date('2026-01-12T12:00:00Z'));
		const overviewResponse = await getBoss(
			createRequestEvent({ method: 'GET', url: '/api/quests/boss', user })
		);
		expect(overviewResponse.status).toBe(200);

		const events = mocks.capture.mock.calls.map(([message]) => message);
		const endedEvents = events.filter((event) => event.event === 'boss_fight_ended');
		expect(endedEvents).toHaveLength(1);
		expect(endedEvents[0]).toMatchObject({
			distinctId: user.id,
			properties: {
				result: 'lost',
				planned_hits: 5,
				actual_hits: 0,
				story_source: 'fallback'
			}
		});
		expect(
			events.filter(
				(event) => event.event === 'gold_earned' && event.properties.source === 'boss'
			)
		).toHaveLength(0);
	});

	it('records boss_skill_used and includes skill uses in boss_fight_ended without PII', async () => {
		const { user, habits } = await seedPlayer('skill@example.com', 'skilluser');
		vi.resetModules();
		const [{ POST: startBoss }, { POST: completeHabit }, { POST: useSkill }, { GET: getBoss }] =
			await Promise.all([
				import('../../routes/api/quests/boss/start/+server'),
				import('../../routes/api/habits/[id]/complete/+server'),
				import('../../routes/api/quests/boss/skill/+server'),
				import('../../routes/api/quests/boss/+server')
			]);
		const startResponse = await startBoss(
			createRequestEvent({ method: 'POST', url: '/api/quests/boss/start', user })
		);
		const started = await startResponse.json();
		for (const habit of habits.slice(0, 2)) {
			await completeHabit(
				createRequestEvent({
					method: 'POST',
					url: `/api/habits/${habit.id}/complete`,
					params: { id: habit.id },
					user
				})
			);
		}
		await testDb.db
			.update(bossEncounter)
			.set({ bossHealth: 10 })
			.where(eq(bossEncounter.userId, user.id));
		const overview = await (
			await getBoss(createRequestEvent({ method: 'GET', url: '/api/quests/boss', user }))
		).json();
		const preview = overview.encounter.skill;
		mocks.capture.mockClear();

		const response = await useSkill(
			createRequestEvent({
				method: 'POST',
				url: '/api/quests/boss/skill',
				user,
				body: {
					today: '2026-01-11',
					uses: 0,
					encounterId: started.encounter.id,
					expectedDamage: preview.strikeDamage,
					expectedRestoredMisses: preview.restoredMisses,
					expectedRestoredHealth: preview.restoredHealth
				}
			})
		);
		expect(response.status).toBe(200);
		expect((await response.json()).result).toBe('won');
		const events = mocks.capture.mock.calls.map(([message]) => message);
		const skillEvents = events.filter((event) => event.event === 'boss_skill_used');
		expect(skillEvents).toHaveLength(1);
		expect(skillEvents[0]).toMatchObject({
			distinctId: user.id,
			properties: {
				class: 'warrior',
				skill: 'finishing_blow',
				use_number: 1,
				bonus_condition_met: true,
				won: true
			}
		});
		const endedEvents = events.filter((event) => event.event === 'boss_fight_ended');
		expect(endedEvents).toHaveLength(1);
		expect(endedEvents[0]).toMatchObject({
			distinctId: user.id,
			properties: {
				boss_key: started.encounter.bossKey,
				result: 'won',
				planned_hits: 5,
				actual_hits: 2,
				story_source: 'fallback',
				skill_uses: 1
			}
		});
		expect(
			events.filter((event) => event.event === 'gold_earned' && event.properties.source === 'boss')
		).toHaveLength(1);
		const serialized = JSON.stringify(events);
		expect(serialized).not.toContain('skill@example.com');
		expect(serialized).not.toContain('skilluser');
		expect(serialized).not.toContain('Secret Habit Title');
		for (const event of skillEvents) {
			for (const key of ['email', 'username', 'name']) {
				expect(event.properties).not.toHaveProperty(key);
			}
		}
	});
});
