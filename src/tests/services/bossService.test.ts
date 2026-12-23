import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedUser, seedCreature, seedHabit } from '../db/fixtures';
import { startBossFight } from '$lib/server/services/bossService';
import { getBossDefinition } from '$lib/data/bosses';
import { bossEncounter, creatureStats, user as userTable } from '$lib/server/db/schema';
import type { CreatureStats } from '$lib/types';

const BASE_STATS: CreatureStats = {
	strength: 10,
	dexterity: 10,
	constitution: 10,
	intelligence: 10,
	wisdom: 10,
	charisma: 10
};

const AI_STORY = {
	intro:
		'A towering shadow settles over the ridge as the challenger approaches the old stone gate.',
	win: 'The shadow breaks apart into warm dawn light as the path opens ahead.',
	loss: 'The shadow recedes into the hills, leaving a trail that is easier to walk tomorrow.'
};

function aiEnvelope(content: unknown = AI_STORY) {
	return new Response(
		JSON.stringify({
			model: 'deepseek/deepseek-v4.1-flash-1214',
			provider: 'DeepInfra',
			choices: [{ message: { content: JSON.stringify(content) } }],
			usage: { prompt_tokens: 120, completion_tokens: 160, total_tokens: 280, cost: 0.0002 }
		}),
		{ status: 200, headers: { 'content-type': 'application/json' } }
	);
}

describe('bossService AI story generation', () => {
	let testDb: TestDb;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
	});

	afterEach(() => {
		vi.useRealTimers();
		testDb.close();
		vi.restoreAllMocks();
	});

	async function seedPlayer(options: {
		email?: string;
		username?: string;
		name?: string;
		background?: string;
		customBackground?: string;
		habitTitle?: string;
	} = {}) {
		const user = await seedUser(testDb.db, {
			email: options.email ?? 'hero@example.com',
			username: options.username ?? 'hero',
			timezone: 'UTC'
		});
		const creature = await seedCreature(testDb.db, user.id, {
			name: options.name ?? 'Alden',
			class: 'warrior',
			race: 'human',
			...(options.background ? { background: options.background } : {}),
			...(options.customBackground ? { customBackground: options.customBackground } : {})
		});
		await testDb.db.insert(creatureStats).values({
			creatureId: creature.id,
			...BASE_STATS
		});
		for (let i = 0; i < 5; i++) {
			await seedHabit(testDb.db, user.id, {
				title: `${options.habitTitle ?? 'Habit'} ${i}`,
				startDate: '2026-01-01'
			});
		}
		return { user, creature };
	}

	const NOW = new Date('2026-01-11T12:00:00Z');

	it('creates one fight and makes one AI call for two simultaneous starts', async () => {
		const { user } = await seedPlayer();
		const fetchSpy = vi.fn().mockResolvedValue(aiEnvelope());
		const options = {
			now: NOW,
			aiOptions: {
				config: { apiKey: 'sk-test' },
				fetchImpl: fetchSpy as unknown as typeof fetch,
				random: () => 0
			}
		};

		const [first, second] = await Promise.all([
			startBossFight(user.id, options),
			startBossFight(user.id, options)
		]);

		expect(first.id).toBe(second.id);
		expect(fetchSpy).toHaveBeenCalledTimes(1);
		const rows = await testDb.db
			.select()
			.from(bossEncounter)
			.where(eq(bossEncounter.userId, user.id));
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			storySource: 'ai',
			storyIntro: AI_STORY.intro,
			storyWin: AI_STORY.win,
			storyLoss: AI_STORY.loss
		});
	});

	it('deduplicates starts by user and commits against the fresh day plan when AI crosses midnight', async () => {
		const { user } = await seedPlayer();
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-01-11T23:59:00Z'));
		let resolveFetch!: (response: Response) => void;
		const heldResponse = new Promise<Response>((resolve) => {
			resolveFetch = resolve;
		});
		const fetchSpy = vi.fn().mockReturnValue(heldResponse);
		const options = {
			aiOptions: {
				config: { apiKey: 'sk-test' },
				fetchImpl: fetchSpy as unknown as typeof fetch,
				random: () => 0
			}
		};

		const first = startBossFight(user.id, options);
		await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
		vi.setSystemTime(new Date('2026-01-12T00:01:00Z'));
		const second = startBossFight(user.id, options);
		resolveFetch(aiEnvelope());
		const [firstEncounter, secondEncounter] = await Promise.all([first, second]);

		expect(secondEncounter.id).toBe(firstEncounter.id);
		expect(fetchSpy).toHaveBeenCalledTimes(1);
		const rows = await testDb.db
			.select()
			.from(bossEncounter)
			.where(eq(bossEncounter.userId, user.id));
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			weekStart: '2026-01-12',
			totalPlannedHits: 35,
			status: 'active',
			storySource: 'ai'
		});
	});

	it('plans the fight by the time zone saved while the AI story was pending', async () => {
		const { user } = await seedPlayer();
		let resolveFetch!: (response: Response) => void;
		const fetchSpy = vi.fn().mockReturnValue(
			new Promise<Response>((resolve) => {
				resolveFetch = resolve;
			})
		);
		// Monday in UTC, still Sunday in Los Angeles.
		const pending = startBossFight(user.id, {
			now: new Date('2026-01-12T06:00:00Z'),
			aiOptions: {
				config: { apiKey: 'sk-test' },
				fetchImpl: fetchSpy as unknown as typeof fetch
			}
		});
		await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
		await testDb.db
			.update(userTable)
			.set({ timezone: 'America/Los_Angeles' })
			.where(eq(userTable.id, user.id));
		resolveFetch(aiEnvelope());
		expect(await pending).toMatchObject({ weekStart: '2026-01-05', totalPlannedHits: 5 });
	});

	it('sends a generic creature name when it contains the username', async () => {
		const { user } = await seedPlayer({ username: 'kyle-hero_9', name: 'Sir Kyle Hero 9' });
		const fetchSpy = vi.fn().mockResolvedValue(aiEnvelope());
		await startBossFight(user.id, {
			now: NOW,
			aiOptions: {
				config: { apiKey: 'sk-test' },
				fetchImpl: fetchSpy as unknown as typeof fetch
			}
		});
		const requestBody = String((fetchSpy.mock.calls[0] as [string, RequestInit])[1].body);
		expect(requestBody).toContain('Creature name: Adventurer');
		expect(requestBody).not.toMatch(/kyle/i);
	});

	it('also hides punctuation-only usernames from the prompt', async () => {
		const { user } = await seedPlayer({ username: '---', name: '---' });
		const fetchSpy = vi.fn().mockResolvedValue(aiEnvelope());
		await startBossFight(user.id, {
			now: NOW,
			aiOptions: { config: { apiKey: 'sk-test' }, fetchImpl: fetchSpy as unknown as typeof fetch }
		});
		const requestBody = String((fetchSpy.mock.calls[0] as [string, RequestInit])[1].body);
		expect(requestBody).toContain('Creature name: Adventurer');
		expect(requestBody).not.toContain('Creature name: ---');
	});

	it('uses the catalog fallback when no AI key is configured', async () => {
		const { user } = await seedPlayer();
		const encounter = await startBossFight(user.id, {
			now: NOW,
			aiOptions: { config: { apiKey: '' } }
		});
		const definition = getBossDefinition(encounter.bossKey);
		expect(definition).toBeDefined();
		expect(encounter.storySource).toBe('fallback');
		expect(encounter.story).toEqual({
			intro: definition!.intro,
			win: definition!.win,
			loss: definition!.loss
		});
	});

	it('falls back on an AI timeout and on invalid AI output', async () => {
		const timeoutPlayer = await seedPlayer({
			email: 'timeout@example.com',
			username: 'timeout'
		});
		const timeoutFetch = vi
			.fn()
			.mockRejectedValue(new DOMException('The operation timed out', 'TimeoutError'));
		const timeoutEncounter = await startBossFight(timeoutPlayer.user.id, {
			now: NOW,
			aiOptions: {
				config: { apiKey: 'sk-test' },
				fetchImpl: timeoutFetch as unknown as typeof fetch
			}
		});
		const timeoutDefinition = getBossDefinition(timeoutEncounter.bossKey)!;
		expect(timeoutFetch).toHaveBeenCalledTimes(1);
		expect(timeoutEncounter.storySource).toBe('fallback');
		expect(timeoutEncounter.story.intro).toBe(timeoutDefinition.intro);

		const invalidPlayer = await seedPlayer({
			email: 'invalid@example.com',
			username: 'invalid'
		});
		const invalidFetch = vi.fn().mockResolvedValue(
			aiEnvelope({ intro: 'Too short', win: 'No', loss: 'No' })
		);
		const invalidEncounter = await startBossFight(invalidPlayer.user.id, {
			now: NOW,
			aiOptions: {
				config: { apiKey: 'sk-test' },
				fetchImpl: invalidFetch as unknown as typeof fetch
			}
		});
		const invalidDefinition = getBossDefinition(invalidEncounter.bossKey)!;
		expect(invalidFetch).toHaveBeenCalledTimes(1);
		expect(invalidEncounter.storySource).toBe('fallback');
		expect(invalidEncounter.story).toEqual({
			intro: invalidDefinition.intro,
			win: invalidDefinition.win,
			loss: invalidDefinition.loss
		});
	});

	it('never sends habit titles, emails, usernames, or custom backgrounds to the AI', async () => {
		const { user } = await seedPlayer({
			email: 'secret@example.com',
			username: 'secretuser',
			name: 'Sir <Secret> Hero',
			background: 'secret preset background',
			customBackground: 'secret custom background',
			habitTitle: 'Secret Habit Title'
		});
		const fetchSpy = vi.fn().mockResolvedValue(aiEnvelope());
		const encounter = await startBossFight(user.id, {
			now: NOW,
			aiOptions: {
				config: { apiKey: 'sk-test' },
				fetchImpl: fetchSpy as unknown as typeof fetch,
				random: () => 0
			}
		});

		expect(fetchSpy).toHaveBeenCalledTimes(1);
		const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
		const requestBody = String(init.body);
		for (const secret of [
			'secret@example.com',
			'secretuser',
			'Secret Habit Title',
			'secret preset background',
			'secret custom background',
			'<Secret>'
		]) {
			expect(requestBody).not.toContain(secret);
		}
		expect(requestBody).toContain('Sir Secret Hero');
		expect(encounter.storySource).toBe('ai');
		expect(encounter.story.intro).toBe(AI_STORY.intro);
	});
});
