import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedUser, seedCreature } from '../db/fixtures';
import {
	activateQuest,
	answerQuestion,
	getDailyQuest
} from '$lib/server/services/questService';
import { GET as progressGet } from '../../routes/api/quests/[questId]/progress/+server';
import { load as dashboardLoad } from '../../routes/dashboard/+page.server';
import { createRequestEvent } from '../helpers/requestEvent';
import { clearRateLimitStore } from '$lib/server/rateLimit';
import { generateSessionToken, createSession, sessionCookieName } from '$lib/server/auth';
import {
	creature,
	creatureStats,
	questInstances,
	questQuestions,
	questTemplates,
	user
} from '$lib/server/db/schema';
import { asc, eq } from 'drizzle-orm';
import type { GeneratedQuestContent } from '$lib/server/ai/questGenerator';

function buildAiQuestResponse(overrides: Partial<GeneratedQuestContent> = {}): GeneratedQuestContent {
	return {
		title: 'Lanterns Over the Sunken Causeway',
		description: 'Guide your creature across a mist-bound bridge lit by drifting marsh wisp lanterns.',
		narrative:
			'Alden reaches the edge of the mossy causeway just as twilight settles over the forest. Pale blue lanterns bob above the drowned cobblestones, marking both safe arches and crumbling drops. Every step tests whether patience beats haste.',
		questions: [
			{
				questionText: 'A mossy bridge plank creaks loudly under your boot above dark water.',
				choiceA: 'Shift your weight onto the stone curb and test the next beam carefully.',
				choiceB: 'Leap forward across three planks at once to clear the gap.',
				choiceAOutcome: 'Your measured step finds solid masonry and keeps your footing dry.',
				choiceBOutcome: 'The weathered timber splinters and splashes icy marsh water over your boots.',
				correctChoice: 'A',
				requiredStat: 'dexterity'
			},
			{
				questionText: 'Two faded trail markers point down diverging stone walkways in the fog.',
				choiceA: 'Follow the brighter lantern trail without checking the carved runes.',
				choiceB: 'Brush away the lichen to read the warden direction glyphs first.',
				choiceAOutcome: 'The drifting wisp leads you into a muddy dead end before you double back.',
				choiceBOutcome: 'The carved arrows reveal the true dry causeway straight toward the shrine.',
				correctChoice: 'B',
				requiredStat: 'intelligence'
			},
			{
				questionText: 'A fallen iron gate bars the archway leading to the dry hill.',
				choiceA: 'Lift the hinged side steadily with your legs while wedging a stone underneath.',
				choiceB: 'Ram the rusted bars head-on to try snapping the latch.',
				choiceAOutcome: 'The gate groans upward just enough for you to slip smoothly underneath.',
				choiceBOutcome: 'The solid iron barely budges, bruising your shoulder and rattling your gear.',
				correctChoice: 'A',
				requiredStat: 'strength'
			},
			{
				questionText: 'Cold river mist rolls over the causeway, numbing your fingers as dusk deepens.',
				choiceA: 'Keep a steady marching cadence and tuck your cloak tight around your core.',
				choiceB: 'Stop on the damp stone to wait out the chill until dawn.',
				choiceAOutcome: 'Steady movement keeps your warmth up until the sheltered lantern archway appears.',
				choiceBOutcome: 'Sitting still lets the damp chill seep in, slowing every step afterward.',
				correctChoice: 'A',
				requiredStat: 'constitution'
			},
			{
				questionText: 'A wary ferryman watches from the final pier, clutching his lantern pole.',
				choiceA: 'Offer a warm greeting and share news from the road before asking for passage.',
				choiceB: 'Toss a coin at his feet and point sharply toward the far shore.',
				choiceAOutcome: 'He smiles, relaxes his grip, and poles you swiftly across the black channel.',
				choiceBOutcome: 'He frowns at the brusque gesture and takes the slow, winding current across.',
				correctChoice: 'A',
				requiredStat: 'charisma'
			}
		],
		...overrides
	};
}

describe('AI quest generation, timezone quest_date, deduplication, and correctness fixes', () => {
	let testDb: TestDb;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
		clearRateLimitStore();
	});

	afterEach(() => {
		testDb.close();
	});

	async function seedPlayer(timezone = 'UTC') {
		const owner = await seedUser(testDb.db, { emailVerified: true, timezone });
		const created = await seedCreature(testDb.db, owner.id, {
			name: 'Alden',
			race: 'elf',
			class: 'archer',
			level: 4
		});
		await testDb.db.insert(creatureStats).values({
			creatureId: created.id,
			strength: 12,
			dexterity: 14,
			constitution: 11,
			intelligence: 13,
			wisdom: 12,
			charisma: 10,
			statBoostPoints: 0
		});
		return { owner, creature: created };
	}

	async function seedTemplates(count = 2) {
		const rows = [
			{
				title: 'The Mysterious Forest',
				description: 'Navigate through an enchanted forest.',
				setting: 'forest',
				difficulty: 'easy' as const
			},
			{
				title: 'The Crystal Cave',
				description: 'Explore glowing subterranean caverns.',
				setting: 'cave',
				difficulty: 'medium' as const
			},
			{
				title: 'The Sky Pirates',
				description: 'Cross the clouds aboard an airship.',
				setting: 'airship',
				difficulty: 'hard' as const
			}
		].slice(0, count);

		return testDb.db.insert(questTemplates).values(rows).returning();
	}

	it('generates an AI quest, strips outcomes before answering, and returns chosen outcome on answer', async () => {
		const { owner } = await seedPlayer('America/Chicago');
		await seedTemplates(1);

		const aiPayload = buildAiQuestResponse();
		const fetchSpy = vi.fn().mockResolvedValue(
			new Response(
				JSON.stringify({
					model: 'deepseek/deepseek-v4.1-flash-1214',
					provider: 'DeepInfra',
					choices: [{ message: { content: JSON.stringify(aiPayload) } }],
					usage: { prompt_tokens: 480, completion_tokens: 720, total_tokens: 1200, cost: 0.00045 }
				}),
				{ status: 200 }
			)
		);

		// 2026-06-15T03:00:00Z is still 2026-06-14 in America/Chicago
		const now = new Date('2026-06-15T03:00:00Z');
		const quest = await getDailyQuest(owner.id, {
			timeZone: 'America/Chicago',
			now,
			aiOptions: {
				config: { apiKey: 'sk-or-test' },
				fetchImpl: fetchSpy as unknown as typeof fetch,
				random: () => 0.1 // keeps A/B order deterministic
			}
		});

		expect(fetchSpy).toHaveBeenCalledTimes(1);
		expect(quest.questDate).toBe('2026-06-14');
		expect(quest.title).toBe(aiPayload.title);
		expect(quest.description).toBe(aiPayload.description);
		expect(quest.narrative).toBe(aiPayload.narrative);

		const activated = await activateQuest(quest.id, owner.id);
		expect(activated.firstQuestion).toBeTruthy();
		expect(activated.firstQuestion).not.toHaveProperty('correctChoice');
		expect(activated.firstQuestion).not.toHaveProperty('choiceAOutcome');
		expect(activated.firstQuestion).not.toHaveProperty('choiceBOutcome');

		const answerResult = await answerQuestion(
			quest.id,
			activated.firstQuestion!.id,
			'A',
			owner.id,
			() => 0
		);
		expect(answerResult.correct).toBe(true);
		expect(answerResult.passedStatCheck).toBe(true);
		expect(answerResult.outcome).toBe(aiPayload.questions[0].choiceAOutcome);
		expect(answerResult.nextQuestion).not.toHaveProperty('choiceAOutcome');
		expect(answerResult.nextQuestion).not.toHaveProperty('choiceBOutcome');
	});

	it('sends a generic creature name when it matches the username', async () => {
		const { owner } = await seedPlayer();
		await seedTemplates(1);
		// An earlier quest quotes the creature name from before the username changed.
		const earlier = await getDailyQuest(owner.id, {
			timeZone: 'UTC',
			now: new Date('2026-06-13T12:00:00Z'),
			aiOptions: { config: { apiKey: '' } }
		});
		await testDb.db
			.update(questInstances)
			.set({ title: 'Alden and the Lost Bell' })
			.where(eq(questInstances.id, earlier.id));
		await testDb.db
			.update(questQuestions)
			.set({ questionText: 'Alden, which path do you take?' })
			.where(eq(questQuestions.questInstanceId, earlier.id));
		await testDb.db.update(user).set({ username: 'alden' }).where(eq(user.id, owner.id));
		await testDb.db
			.update(creature)
			.set({ name: 'Sir Alden' })
			.where(eq(creature.userId, owner.id));
		const fetchSpy = vi.fn().mockRejectedValue(new Error('offline'));
		await getDailyQuest(owner.id, {
			timeZone: 'UTC',
			now: new Date('2026-06-14T12:00:00Z'),
			aiOptions: {
				config: { apiKey: 'sk-test' },
				fetchImpl: fetchSpy as unknown as typeof fetch
			}
		});
		const requestBody = String((fetchSpy.mock.calls[0] as [string, RequestInit])[1].body);
		expect(requestBody).toContain('Creature name: Adventurer');
		expect(requestBody).not.toMatch(/alden/i);
	});

	it('falls back cleanly to static questions when OpenRouter fails or returns invalid data', async () => {
		const { owner } = await seedPlayer('UTC');
		const [template] = await seedTemplates(1);

		const failingFetch = vi
			.fn()
			.mockResolvedValue(new Response('upstream error', { status: 503 }));

		const quest = await getDailyQuest(owner.id, {
			timeZone: 'UTC',
			now: new Date('2026-06-15T12:00:00Z'),
			aiOptions: {
				config: { apiKey: 'sk-or-test' },
				fetchImpl: failingFetch as unknown as typeof fetch
			}
		});

		expect(failingFetch).toHaveBeenCalledTimes(1);
		expect(quest.title).toBe(template.title);
		expect(quest.questDate).toBe('2026-06-15');

		const questions = await testDb.db
			.select()
			.from(questQuestions)
			.where(eq(questQuestions.questInstanceId, quest.id))
			.orderBy(asc(questQuestions.questionNumber));
		expect(questions).toHaveLength(5);
		expect(questions[0].choiceAOutcome).toBeNull();
		expect(questions[0].choiceBOutcome).toBeNull();
	});

	it('falls back cleanly to a persisted static quest when the AI request times out', async () => {
		const { owner } = await seedPlayer('UTC');
		const [template] = await seedTemplates(1);

		const timeoutFetch = vi
			.fn()
			.mockRejectedValue(new DOMException('The operation timed out', 'TimeoutError'));

		const quest = await getDailyQuest(owner.id, {
			timeZone: 'UTC',
			now: new Date('2026-06-21T12:00:00Z'),
			aiOptions: {
				config: { apiKey: 'sk-or-test' },
				fetchImpl: timeoutFetch as unknown as typeof fetch
			}
		});

		expect(timeoutFetch).toHaveBeenCalledTimes(1);
		expect(quest.title).toBe(template.title);
		expect(quest.questDate).toBe('2026-06-21');
		expect(quest.totalQuestions).toBe(5);

		const persisted = await testDb.db
			.select()
			.from(questQuestions)
			.where(eq(questQuestions.questInstanceId, quest.id));
		expect(persisted).toHaveLength(5);
	});

	it('deduplicates concurrent first loads so OpenRouter is called only once per user/day', async () => {
		const { owner } = await seedPlayer('UTC');
		await seedTemplates(1);

		const aiPayload = buildAiQuestResponse();
		let releaseFetch!: () => void;
		const gate = new Promise<void>((resolve) => {
			releaseFetch = resolve;
		});

		const fetchSpy = vi.fn().mockImplementation(async () => {
			await gate;
			return new Response(
				JSON.stringify({
					model: 'deepseek/deepseek-v4.1-flash-1214',
					provider: 'DeepInfra',
					choices: [{ message: { content: JSON.stringify(aiPayload) } }],
					usage: { prompt_tokens: 400, completion_tokens: 600, total_tokens: 1000, cost: 0.0004 }
				}),
				{ status: 200 }
			);
		});

		const options = {
			timeZone: 'UTC',
			now: new Date('2026-06-16T10:00:00Z'),
			aiOptions: {
				config: { apiKey: 'sk-or-test' },
				fetchImpl: fetchSpy as unknown as typeof fetch
			}
		};

		const firstPromise = getDailyQuest(owner.id, options);
		const secondPromise = getDailyQuest(owner.id, options);

		releaseFetch();
		const [first, second] = await Promise.all([firstPromise, secondPromise]);

		expect(fetchSpy).toHaveBeenCalledTimes(1);
		expect(first.id).toBe(second.id);

		const rows = await testDb.db
			.select()
			.from(questInstances)
			.where(eq(questInstances.userId, owner.id));
		expect(rows).toHaveLength(1);
	});

	it('generates a new quest after local midnight and rotates away from recently used templates', async () => {
		const { owner } = await seedPlayer('America/Chicago');
		const templates = await seedTemplates(2);

		// 2026-06-15T03:00:00Z => 2026-06-14 in America/Chicago
		const day1 = await getDailyQuest(owner.id, {
			timeZone: 'America/Chicago',
			now: new Date('2026-06-15T03:00:00Z')
		});
		expect(day1.questDate).toBe('2026-06-14');

		// 2026-06-15T06:00:00Z => 2026-06-15 in America/Chicago (past local midnight)
		const day2 = await getDailyQuest(owner.id, {
			timeZone: 'America/Chicago',
			now: new Date('2026-06-15T06:00:00Z')
		});
		expect(day2.questDate).toBe('2026-06-15');
		expect(day2.id).not.toBe(day1.id);

		// With 2 templates, day 2 must rotate to the template not used on day 1
		expect(templates.map((t) => t.id)).toContain(day1.templateId);
		expect(day2.templateId).not.toBe(day1.templateId);
	});

	it('completes quests using totalQuestions instead of hardcoded 5 inside one transaction', async () => {
		const { owner } = await seedPlayer('UTC');
		const [template] = await seedTemplates(1);

		const [instance] = await testDb.db
			.insert(questInstances)
			.values({
				userId: owner.id,
				templateId: template.id,
				questDate: '2026-06-17',
				title: 'Short Trial',
				description: 'Three quick encounters.',
				narrative: 'Three trials await.',
				totalQuestions: 3,
				status: 'active'
			})
			.returning();

		const insertedQuestions = await testDb.db
			.insert(questQuestions)
			.values(
				[1, 2, 3].map((n) => ({
					questInstanceId: instance.id,
					questionNumber: n,
					questionText: `Trial encounter number ${n} blocks your path.`,
					choiceA: 'Careful approach',
					choiceB: 'Reckless approach',
					choiceAOutcome: `Outcome for trial ${n}.`,
					choiceBOutcome: `Setback for trial ${n}.`,
					correctChoice: 'A' as const,
					requiredStat: 'strength' as const,
					difficultyThreshold: 10
				}))
			)
			.returning();

		const r1 = await answerQuestion(instance.id, insertedQuestions[0].id, 'A', owner.id, () => 0);
		expect(r1.questComplete).toBe(false);
		expect(r1.outcome).toBe('Outcome for trial 1.');

		const r2 = await answerQuestion(instance.id, insertedQuestions[1].id, 'A', owner.id, () => 0);
		expect(r2.questComplete).toBe(false);

		const r3 = await answerQuestion(instance.id, insertedQuestions[2].id, 'A', owner.id, () => 0);
		expect(r3.questComplete).toBe(true);
		expect(r3.rewards).toEqual({ exp: 150, gold: 55, statBoostPoints: 2 });

		const [completedQuest] = await testDb.db
			.select()
			.from(questInstances)
			.where(eq(questInstances.id, instance.id));
		expect(completedQuest.status).toBe('completed');

		const [updatedCreature] = await testDb.db
			.select()
			.from(creature)
			.where(eq(creature.userId, owner.id));
		expect(updatedCreature.experience).toBe(150);
	});

	it('orders /api/quests/[questId]/progress by questionNumber and omits outcomes', async () => {
		const { owner } = await seedPlayer('UTC');
		const [template] = await seedTemplates(1);

		const [instance] = await testDb.db
			.insert(questInstances)
			.values({
				userId: owner.id,
				templateId: template.id,
				questDate: '2026-06-18',
				title: 'Ordered Quest',
				description: 'Desc',
				narrative: 'Story',
				status: 'active'
			})
			.returning();

		// Insert questions deliberately out of order: 5, 3, 1, 4, 2
		await testDb.db.insert(questQuestions).values(
			[5, 3, 1, 4, 2].map((n) => ({
				questInstanceId: instance.id,
				questionNumber: n,
				questionText: `Encounter ${n}`,
				choiceA: `Option A ${n}`,
				choiceB: `Option B ${n}`,
				choiceAOutcome: `Secret outcome A ${n}`,
				choiceBOutcome: `Secret outcome B ${n}`,
				correctChoice: 'A' as const,
				requiredStat: 'wisdom' as const,
				difficultyThreshold: 10
			}))
		);

		const token = generateSessionToken();
		await createSession(token, owner.id);

		const res = await progressGet(
			createRequestEvent({
				method: 'GET',
				url: `/api/quests/${instance.id}/progress`,
				params: { questId: instance.id },
				cookies: { [sessionCookieName]: token }
			})
		);
		expect(res.status).toBe(200);
		const body = await res.json();
		expect(body.questions.map((q: { questionNumber: number }) => q.questionNumber)).toEqual([
			1, 2, 3, 4, 5
		]);
		expect(body.questions[0]).not.toHaveProperty('correctChoice');
		expect(body.questions[0]).not.toHaveProperty('choiceAOutcome');
		expect(body.questions[0]).not.toHaveProperty('choiceBOutcome');
	});

	it('dashboard loader reads dailyQuestStatus using quest_date in the user timezone', async () => {
		vi.useFakeTimers();
		try {
			// 2026-06-15T03:00:00Z is 2026-06-14 in America/Chicago
			vi.setSystemTime(new Date('2026-06-15T03:00:00Z'));

			const { owner } = await seedPlayer('America/Chicago');
			const [template] = await seedTemplates(1);

			await testDb.db.insert(questInstances).values({
				userId: owner.id,
				templateId: template.id,
				questDate: '2026-06-14',
				title: 'Chicago Evening Quest',
				description: 'Desc',
				narrative: 'Story',
				status: 'completed'
			});

			const data = (await dashboardLoad(
				createRequestEvent({
					url: '/dashboard',
					user: {
						id: owner.id,
						username: owner.username,
						email: owner.email,
						emailVerified: true,
						timezone: 'America/Chicago'
					}
				}) as never
			)) as { dailyQuestStatus: string };

			expect(data.dailyQuestStatus).toBe('completed');
		} finally {
			vi.useRealTimers();
		}
	});

	it('preserves unbackfilled legacy quests using user-timezone created_at during rollout', async () => {
		const { owner } = await seedPlayer('America/Los_Angeles');
		const [template] = await seedTemplates(1);

		// Legacy row inserted at 2026-12-19 01:00:00 UTC (which is 2026-12-18 17:00 Pacific)
		// with questDate still NULL (unbackfilled).
		const [legacyQuest] = await testDb.db
			.insert(questInstances)
			.values({
				userId: owner.id,
				templateId: template.id,
				questDate: null,
				title: 'Pre-Migration Evening Quest',
				description: 'Desc',
				narrative: 'Story',
				status: 'active',
				createdAt: '2026-12-19 01:00:00'
			})
			.returning();

		// At 2026-12-19T02:00:00Z it is still 2026-12-18 in America/Los_Angeles.
		const found = await getDailyQuest(owner.id, {
			timeZone: 'America/Los_Angeles',
			now: new Date('2026-12-19T02:00:00Z')
		});

		expect(found.id).toBe(legacyQuest.id);
		const allRows = await testDb.db
			.select()
			.from(questInstances)
			.where(eq(questInstances.userId, owner.id));
		expect(allRows).toHaveLength(1);
	});

	it('keeps legacy NULL quest_date inserts rollback-safe while enforcing uniqueness on dated quests', async () => {
		const { owner } = await seedPlayer('UTC');
		const [template] = await seedTemplates(1);

		// Legacy writers omitting quest_date insert NULL across multiple days without colliding.
		await testDb.db.insert(questInstances).values({
			userId: owner.id,
			templateId: template.id,
			title: 'Legacy Day 1',
			description: 'Desc',
			narrative: 'Story',
			status: 'completed',
			createdAt: '2026-12-10 12:00:00'
		});
		await testDb.db.insert(questInstances).values({
			userId: owner.id,
			templateId: template.id,
			title: 'Legacy Day 2',
			description: 'Desc',
			narrative: 'Story',
			status: 'available',
			createdAt: '2026-12-11 12:00:00'
		});

		// Non-null (user_id, quest_date) still strictly rejects duplicates.
		await testDb.db.insert(questInstances).values({
			userId: owner.id,
			templateId: template.id,
			questDate: '2026-12-19',
			title: 'Dated Quest 1',
			description: 'Desc',
			narrative: 'Story',
			status: 'available'
		});
		await expect(
			testDb.db.insert(questInstances).values({
				userId: owner.id,
				templateId: template.id,
				questDate: '2026-12-19',
				title: 'Dated Quest Duplicate',
				description: 'Desc',
				narrative: 'Story',
				status: 'available'
			})
		).rejects.toThrow();
	});
});
