import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedUser, seedCreature } from '../db/fixtures';
import { answerQuestion, getDailyQuest } from '$lib/server/services/questService';
import {
	questInstances,
	questQuestions,
	questTemplates,
	questAnswers,
	creature,
	creatureStats,
	creatureEquipment
} from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
import { getDateOnlyInTimeZone } from '$lib/shared/streaks/schedule';

/**
 * Deterministic tests for the probability-based quest stat check (C-2).
 *
 * `answerQuestion` takes an injectable random function, so these tests drive
 * the roll directly and assert the pass/fail outcome without relying on
 * `Math.random`. For a human warrior with base strength 12, effective strength
 * is 14 (12 + 1 race + 1 class), giving 50% + (14 - 10) * 5% = 70% vs threshold 10.
 */
describe('questService answerQuestion stat checks (deterministic)', () => {
	let testDb: TestDb;
	let owner: Awaited<ReturnType<typeof seedUser>>;
	let questId: string;
	let questions: Awaited<ReturnType<typeof seedQuestions>>;

	async function seedQuestions(
		instanceId: string,
		options: { correctChoice?: 'A' | 'B'; difficultyThreshold?: number; count?: number } = {}
	) {
		const { correctChoice = 'A', difficultyThreshold = 10, count = 5 } = options;
		const rows = Array.from({ length: count }, (_, index) => ({
			questInstanceId: instanceId,
			questionNumber: index + 1,
			questionText: `Question ${index + 1}`,
			choiceA: 'Choice A',
			choiceB: 'Choice B',
			correctChoice,
			requiredStat: 'strength' as const,
			difficultyThreshold
		}));
		return testDb.db.insert(questQuestions).values(rows).returning();
	}

	async function seedQuest(statBoostPoints: number, statValue = 12) {
		const created = await seedCreature(testDb.db, owner.id);
		await testDb.db.insert(creatureStats).values({
			creatureId: created.id,
			strength: statValue,
			dexterity: statValue,
			constitution: statValue,
			intelligence: statValue,
			wisdom: statValue,
			charisma: statValue,
			statBoostPoints
		});

		const [template] = await testDb.db
			.insert(questTemplates)
			.values({
				title: 'Template Quest',
				description: 'A seeded quest template',
				setting: 'forest',
				difficulty: 'easy'
			})
			.returning();

		const [instance] = await testDb.db
			.insert(questInstances)
			.values({
				userId: owner.id,
				templateId: template.id,
				questDate: getDateOnlyInTimeZone(new Date(), 'UTC'),
				title: 'Seeded Quest',
				description: 'A seeded quest',
				narrative: 'Once upon a test',
				status: 'active'
			})
			.returning();

		questId = instance.id;
		return created;
	}

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
		owner = await seedUser(testDb.db);
	});

	afterEach(() => {
		testDb.close();
	});

	it('passes the stat check when the roll is below the chance', async () => {
		await seedQuest(0, 12);
		questions = await seedQuestions(questId, { difficultyThreshold: 10 });

		const result = await answerQuestion(
			questId,
			questions[0].id,
			'A',
			owner.id,
			() => 0.4
		);
		expect(result.correct).toBe(true);

		const [answer] = await testDb.db
			.select()
			.from(questAnswers)
			.where(eq(questAnswers.questionId, questions[0].id));
		expect(answer.passedStatCheck).toBe(true);

		const [row] = await testDb.db
			.select()
			.from(questInstances)
			.where(eq(questInstances.id, questId));
		expect(row.statChecksPassed).toBe(1);
	});

	it('fails the stat check when the roll is above the chance', async () => {
		await seedQuest(0, 12);
		questions = await seedQuestions(questId, { difficultyThreshold: 10 });

		const result = await answerQuestion(
			questId,
			questions[0].id,
			'A',
			owner.id,
			() => 0.75
		);
		// The choice was still correct; only the stat check failed.
		expect(result.correct).toBe(true);

		const [answer] = await testDb.db
			.select()
			.from(questAnswers)
			.where(eq(questAnswers.questionId, questions[0].id));
		expect(answer.passedStatCheck).toBe(false);

		const [row] = await testDb.db
			.select()
			.from(questInstances)
			.where(eq(questInstances.id, questId));
		expect(row.statChecksPassed).toBe(0);
	});

	it('rolls once per question, independent of prior answers', async () => {
		await seedQuest(0, 12);
		questions = await seedQuestions(questId, { difficultyThreshold: 10 });

		const rolls = [0.2, 0.9];
		let call = 0;
		const random = () => rolls[call++];

		const first = await answerQuestion(questId, questions[0].id, 'A', owner.id, random);
		expect(first.correct).toBe(true);

		const second = await answerQuestion(questId, questions[1].id, 'A', owner.id, random);
		expect(second.correct).toBe(true);

		const answers = await testDb.db
			.select()
			.from(questAnswers)
			.where(eq(questAnswers.questInstanceId, questId));
		expect(answers).toHaveLength(2);
		expect(answers.find((a) => a.questionId === questions[0].id)?.passedStatCheck).toBe(true);
		expect(answers.find((a) => a.questionId === questions[1].id)?.passedStatCheck).toBe(false);

		const [row] = await testDb.db
			.select()
			.from(questInstances)
			.where(eq(questInstances.id, questId));
		expect(row.statChecksPassed).toBe(1);
	});

	it('awards two boost points on a perfect run', async () => {
		await seedQuest(0, 12);
		questions = await seedQuestions(questId, { difficultyThreshold: 10 });

		for (const question of questions) {
			await answerQuestion(questId, question.id, 'A', owner.id, () => 0);
		}

		const [questRow] = await testDb.db
			.select()
			.from(questInstances)
			.where(eq(questInstances.id, questId));
		expect(questRow.status).toBe('completed');
		expect(questRow.statChecksPassed).toBe(5);

		const [creatureRow] = await testDb.db
			.select()
			.from(creature)
			.where(eq(creature.userId, owner.id));
		expect(creatureRow.experience).toBe(150);

		const [statsRow] = await testDb.db
			.select()
			.from(creatureStats)
			.where(eq(creatureStats.creatureId, creatureRow.id));
		expect(statsRow.statBoostPoints).toBe(2);
	});

	it('does not award boost points beyond the banked cap of 20', async () => {
		await seedQuest(20, 12);
		questions = await seedQuestions(questId, { difficultyThreshold: 10 });

		for (const question of questions) {
			await answerQuestion(questId, question.id, 'A', owner.id, () => 0);
		}

		const [creatureRow] = await testDb.db
			.select()
			.from(creature)
			.where(eq(creature.userId, owner.id));
		const [statsRow] = await testDb.db
			.select()
			.from(creatureStats)
			.where(eq(creatureStats.creatureId, creatureRow.id));
		expect(statsRow.statBoostPoints).toBe(20);
	});

	it('rolls stat checks using effective stats (race, class, and equipped gear only)', async () => {
		const created = await seedQuest(0, 10);
		// Human (+1 str) + Warrior (+1 str) + equipped common-sword (+1 str) = effective 13.
		// Unequipped common-mace (+1 str) must be ignored.
		await testDb.db.insert(creatureEquipment).values([
			{ creatureId: created.id, slot: 'weapon', itemId: 'common-sword', equipped: 1 },
			{ creatureId: created.id, slot: 'weapon', itemId: 'common-mace', equipped: 0 }
		]);
		// Against threshold 14: base 10 would be 30%, effective 13 is 45%, effective 14 would be 50%.
		questions = await seedQuestions(questId, { difficultyThreshold: 14 });

		// Roll 0.40 passes under effective 13 (45%), proving race/class/gear bonuses apply.
		await answerQuestion(questId, questions[0].id, 'A', owner.id, () => 0.4);
		// Roll 0.48 fails under effective 13 (45%), proving unequipped gear is ignored.
		await answerQuestion(questId, questions[1].id, 'A', owner.id, () => 0.48);

		const answers = await testDb.db
			.select()
			.from(questAnswers)
			.where(eq(questAnswers.questInstanceId, questId));
		expect(answers.find((a) => a.questionId === questions[0].id)?.passedStatCheck).toBe(true);
		expect(answers.find((a) => a.questionId === questions[1].id)?.passedStatCheck).toBe(false);
	});

	it('awards Gold on quest completion and persists it to creature.gold', async () => {
		const created = await seedQuest(0, 14);
		questions = await seedQuestions(questId, { difficultyThreshold: 10 });

		// Answer 3 correct + 2 wrong, all 5 stat checks passing (roll 0 < min chance 0.15).
		let finalResult;
		for (let i = 0; i < 5; i++) {
			const choice = i < 3 ? 'A' : 'B';
			finalResult = await answerQuestion(questId, questions[i].id, choice, owner.id, () => 0);
		}

		expect(finalResult?.questComplete).toBe(true);
		// Base 15 + 3+ correct bonus 25 + 5/5 stat checks bonus 15 = 55 Gold.
		expect(finalResult?.rewards?.gold).toBe(55);

		const [updatedCreature] = await testDb.db
			.select()
			.from(creature)
			.where(eq(creature.id, created.id));
		expect(updatedCreature.gold).toBe(55);
	});

	it('anchors generated question difficultyThreshold to template difficulty rather than player stats', async () => {
		const created = await seedCreature(testDb.db, owner.id);
		await testDb.db.insert(creatureStats).values({
			creatureId: created.id,
			strength: 8,
			dexterity: 8,
			constitution: 8,
			intelligence: 8,
			wisdom: 8,
			charisma: 8,
			statBoostPoints: 0
		});
		await testDb.db.insert(questTemplates).values({
			title: 'Dragon Peak',
			description: 'A hard mountain climb',
			setting: 'mountain',
			difficulty: 'hard'
		});

		const generated = await getDailyQuest(owner.id, {
			timeZone: 'UTC',
			aiOptions: { config: { apiKey: '' } }
		});
		const generatedQuestions = await testDb.db
			.select()
			.from(questQuestions)
			.where(eq(questQuestions.questInstanceId, generated.id));

		expect(generatedQuestions).toHaveLength(5);
		// Hard base threshold is 18 (+/-2 -> 16..20), independent of the player's 8 base stats.
		for (const q of generatedQuestions) {
			expect(q.difficultyThreshold).toBeGreaterThanOrEqual(16);
			expect(q.difficultyThreshold).toBeLessThanOrEqual(20);
		}
	});
});
