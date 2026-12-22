import { db } from '$lib/server/db';
import {
	user,
	questInstances,
	questTemplates,
	questQuestions,
	questAnswers,
	creatureStats,
	creature,
	creatureEquipment
} from '$lib/server/db/schema';
import { equipmentDefinitions } from '$lib/data/equipment';
import { and, eq, gte, isNull, lte, or, sql, desc, asc, inArray } from 'drizzle-orm';
import { isUniqueConstraintError } from '$lib/server/db/errors';
import { getDateOnlyInTimeZone } from '$lib/shared/streaks/schedule';
import { formatSqliteTimestamp, parseSqliteUtcTimestamp } from '$lib/utils/date';
import { generateQuestQuestions as generateQuestionTemplates } from '$lib/utils/questHelpers';
import { getLevelFromXp } from '$lib/shared/xp/calculations';
import { buildGoldEarnedEvent, calculateQuestGold } from '$lib/shared/economy';
import { captureServerEvent } from '$lib/server/observability';
import { logger } from '$lib/utils/logger';
import { EMPTY_AI_USAGE, getAiConfig, isAiConfigured } from '$lib/server/ai/client';
import {
	buildQuestAiAnalyticsEvent,
	generateQuestContent,
	QuestGenerationError,
	type QuestGenerationOptions,
	type QuestStatName
} from '$lib/server/ai/questGenerator';
import type { CreatureClassType, CreatureRaceType, CreatureStats } from '$lib/types';
import {
	STAT_BOOST_POINT_CAP,
	calculateStatCheckChance,
	getAvailableLevelPoints,
	getBaseStatCap,
	getEffectiveStats,
	getLevelStatPoints,
	getQuestDifficultyBaseThreshold
} from '$lib/shared/stats';

/** Typed domain error mapped to `statusCode` by quest handlers; non-`QuestError` throws become generic 500s. See Developer Runbook, "Typed domain errors (QuestError)". */
export class QuestError extends Error {
	constructor(
		message: string,
		public readonly statusCode: number,
		public readonly code: string
	) {
		super(message);
		this.name = 'QuestError';
	}
}

export interface DailyQuestOptions {
	timeZone?: string | null;
	now?: Date;
	aiOptions?: QuestGenerationOptions;
}

type DailyQuestRecord = typeof questInstances.$inferSelect & {
	difficulty: 'easy' | 'medium' | 'hard' | null;
};

interface QuestionDraft {
	questionText: string;
	choiceA: string;
	choiceB: string;
	choiceAOutcome: string | null;
	choiceBOutcome: string | null;
	correctChoice: 'A' | 'B';
	requiredStat: QuestStatName;
}

const RECENT_QUEST_HISTORY_LIMIT = 7;
const RECENT_QUESTION_HISTORY_LIMIT = 20;

// Prevent concurrent first-loads in the same process from triggering duplicate AI calls.
const pendingQuestGenerations = new Map<string, Promise<DailyQuestRecord>>();

/**
 * Strip the sensitive correct answer and post-answer outcomes from question data
 * so the client cannot inspect which choice is wiser before answering.
 * `requiredStat` and `difficultyThreshold` are kept so the UI can show which
 * stat is tested and the estimated success chance.
 */
function toSafeQuestion(question: typeof questQuestions.$inferSelect) {
	return {
		id: question.id,
		questInstanceId: question.questInstanceId,
		questionNumber: question.questionNumber,
		questionText: question.questionText,
		choiceA: question.choiceA,
		choiceB: question.choiceB,
		requiredStat: question.requiredStat,
		difficultyThreshold: question.difficultyThreshold,
		createdAt: question.createdAt
	};
}

async function resolveUserTimeZone(
	userId: string,
	providedTimeZone?: string | null
): Promise<string> {
	if (providedTimeZone !== undefined) {
		return providedTimeZone ?? 'UTC';
	}
	const [row] = await db
		.select({ timezone: user.timezone })
		.from(user)
		.where(eq(user.id, userId))
		.limit(1);
	return row?.timezone ?? 'UTC';
}

async function findQuestForDate(
	userId: string,
	questDate: string,
	timeZone: string
): Promise<DailyQuestRecord | null> {
	const existingQuest = await db
		.select({
			quest: questInstances,
			difficulty: questTemplates.difficulty
		})
		.from(questInstances)
		.leftJoin(questTemplates, eq(questInstances.templateId, questTemplates.id))
		.where(and(eq(questInstances.userId, userId), eq(questInstances.questDate, questDate)))
		.limit(1);

	if (existingQuest.length > 0) {
		return {
			...existingQuest[0].quest,
			difficulty: existingQuest[0].difficulty ?? null
		};
	}

	// Transition fallback for legacy rows created before quest_date existed (or after a rollback)
	// whose quest_date is still NULL/empty: evaluate their UTC created_at in the user's timezone.
	const legacyQuests = await db
		.select({
			quest: questInstances,
			difficulty: questTemplates.difficulty
		})
		.from(questInstances)
		.leftJoin(questTemplates, eq(questInstances.templateId, questTemplates.id))
		.where(
			and(
				eq(questInstances.userId, userId),
				or(isNull(questInstances.questDate), eq(questInstances.questDate, ''))
			)
		)
		.orderBy(desc(questInstances.createdAt))
		.limit(10);

	for (const row of legacyQuests) {
		const created = parseSqliteUtcTimestamp(row.quest.createdAt);
		if (created && getDateOnlyInTimeZone(created, timeZone) === questDate) {
			return {
				...row.quest,
				difficulty: row.difficulty ?? null
			};
		}
	}

	return null;
}

/**
 * Read-only lookup of today's quest status in the user's timezone (matches getDailyQuest).
 */
export async function getTodayQuestStatus(
	userId: string,
	questDate: string,
	timeZone: string
): Promise<'available' | 'active' | 'completed'> {
	const existing = await findQuestForDate(userId, questDate, timeZone);
	return existing?.status ?? 'available';
}

/**
 * Get the daily quest for a user in their timezone (creates one if none exists).
 * Deduplicates concurrent in-process loads so only one AI call is made per user/day.
 */
export async function getDailyQuest(
	userId: string,
	options: DailyQuestOptions = {}
): Promise<DailyQuestRecord> {
	const timeZone = await resolveUserTimeZone(userId, options.timeZone);
	const today = getDateOnlyInTimeZone(options.now ?? new Date(), timeZone);

	const pendingKey = `${userId}:${today}`;
	const inFlight = pendingQuestGenerations.get(pendingKey);
	if (inFlight) {
		return await inFlight;
	}

	// Keep the lookup and generation inside one shared in-flight promise so a
	// delayed empty lookup cannot start a second AI generation after a concurrent
	// request commits and clears the map entry.
	const loadOrGeneratePromise = (async () => {
		const existing = await findQuestForDate(userId, today, timeZone);
		if (existing) {
			return existing;
		}
		return await generateDailyQuest(userId, today, timeZone, options);
	})();

	pendingQuestGenerations.set(pendingKey, loadOrGeneratePromise);

	try {
		return await loadOrGeneratePromise;
	} finally {
		pendingQuestGenerations.delete(pendingKey);
	}
}

function selectTemplateAvoidingRecent(
	allTemplates: Array<typeof questTemplates.$inferSelect>,
	recentTemplateIds: Array<string | null>,
	random: () => number
): typeof questTemplates.$inferSelect {
	const recentSet = new Set(recentTemplateIds.filter((id): id is string => Boolean(id)));
	const unused = allTemplates.filter((template) => !recentSet.has(template.id));

	if (unused.length > 0) {
		return unused[Math.floor(random() * unused.length)];
	}

	// All templates were used recently; prefer the least recently used ones.
	const lastSeenIndex = new Map<string, number>();
	recentTemplateIds.forEach((id, index) => {
		if (id && !lastSeenIndex.has(id)) {
			lastSeenIndex.set(id, index);
		}
	});

	const sortedOldestFirst = [...allTemplates].sort((a, b) => {
		const aIdx = lastSeenIndex.get(a.id) ?? Number.POSITIVE_INFINITY;
		const bIdx = lastSeenIndex.get(b.id) ?? Number.POSITIVE_INFINITY;
		return bIdx - aIdx;
	});

	const poolSize = Math.min(3, Math.max(1, sortedOldestFirst.length - 1));
	const pool = sortedOldestFirst.slice(0, poolSize);
	return pool[Math.floor(random() * pool.length)];
}

/**
 * Generate a new daily quest for a user (AI-written when configured, static bank fallback on failure).
 */
async function generateDailyQuest(
	userId: string,
	questDate: string,
	timeZone: string,
	options: DailyQuestOptions = {}
): Promise<DailyQuestRecord> {
	const random = options.aiOptions?.random ?? Math.random;

	const allTemplates = await db.select().from(questTemplates);
	if (allTemplates.length === 0) {
		throw new Error('No quest templates available');
	}

	const recentQuests = await db
		.select({
			id: questInstances.id,
			templateId: questInstances.templateId,
			title: questInstances.title
		})
		.from(questInstances)
		.where(eq(questInstances.userId, userId))
		.orderBy(desc(questInstances.createdAt))
		.limit(RECENT_QUEST_HISTORY_LIMIT);

	const template = selectTemplateAvoidingRecent(
		allTemplates,
		recentQuests.map((q) => q.templateId),
		random
	);

	const recentQuestIds = recentQuests.map((q) => q.id);
	const recentQuestions =
		recentQuestIds.length > 0
			? (
					await db
						.select({ questionText: questQuestions.questionText })
						.from(questQuestions)
						.where(inArray(questQuestions.questInstanceId, recentQuestIds))
						.orderBy(desc(questQuestions.createdAt))
						.limit(RECENT_QUESTION_HISTORY_LIMIT)
				).map((row) => row.questionText)
			: [];

	const [creatureRow] = await db
		.select({
			id: creature.id,
			name: creature.name,
			race: creature.race,
			class: creature.class,
			level: creature.level,
			background: creature.background
		})
		.from(creature)
		.where(eq(creature.userId, userId))
		.limit(1);

	// Never send free-text customBackground to external AI providers, and omit the
	// literal 'custom' selector token so it does not pollute the prompt.
	const resolvedBackground =
		creatureRow?.background && creatureRow.background !== 'custom'
			? creatureRow.background
			: null;

	const [statsRow] = creatureRow
		? await db
				.select()
				.from(creatureStats)
				.where(eq(creatureStats.creatureId, creatureRow.id))
				.limit(1)
		: [];

	const stats: CreatureStats = statsRow
		? {
				strength: statsRow.strength,
				dexterity: statsRow.dexterity,
				constitution: statsRow.constitution,
				intelligence: statsRow.intelligence,
				wisdom: statsRow.wisdom,
				charisma: statsRow.charisma
			}
		: {
				strength: 10,
				dexterity: 10,
				constitution: 10,
				intelligence: 10,
				wisdom: 10,
				charisma: 10
			};

	let questTitle = template.title;
	let questDescription = template.description;
	let questNarrative = `Welcome to "${template.title}"! ${template.description}`;
	let questionDrafts: QuestionDraft[] | null = null;

	if (isAiConfigured(options.aiOptions?.config)) {
		try {
			const generated = await generateQuestContent(
				{
					template: {
						title: template.title,
						description: template.description,
						setting: template.setting,
						difficulty: template.difficulty
					},
					creature: {
						name: creatureRow?.name ?? 'Adventurer',
						race: creatureRow?.race ?? 'human',
						class: creatureRow?.class ?? 'warrior',
						level: creatureRow?.level ?? 1,
						background: resolvedBackground
					},
					stats,
					recentQuestions,
					recentTitles: recentQuests.map((q) => q.title)
				},
				options.aiOptions
			);

			questTitle = generated.content.title;
			questDescription = generated.content.description;
			questNarrative = generated.content.narrative;
			questionDrafts = generated.content.questions;

			const analytics = buildQuestAiAnalyticsEvent({
				source: 'ai',
				telemetry: generated.telemetry,
				templateSetting: template.setting,
				templateDifficulty: template.difficulty
			});
			captureServerEvent(analytics.event, analytics.properties, userId);
		} catch (error) {
			const aiConfig = getAiConfig(options.aiOptions?.config);
			const reason =
				error instanceof QuestGenerationError ? error.reason : 'AI_UNEXPECTED_ERROR';
			const telemetry =
				error instanceof QuestGenerationError
					? error.telemetry
					: {
							model: aiConfig.model,
							provider: 'unknown',
							baseUrl: aiConfig.baseUrl,
							httpStatus: null,
							latencySeconds: 0,
							usage: { ...EMPTY_AI_USAGE }
						};

			logger.warn('AI quest generation failed; falling back to static question bank', {
				reason,
				model: telemetry.model,
				provider: telemetry.provider,
				httpStatus: telemetry.httpStatus
			});

			const analytics = buildQuestAiAnalyticsEvent({
				source: 'fallback',
				fallbackReason: reason,
				telemetry,
				templateSetting: template.setting,
				templateDifficulty: template.difficulty
			});
			captureServerEvent(analytics.event, analytics.properties, userId);
		}
	} else {
		const aiConfig = getAiConfig(options.aiOptions?.config);
		const analytics = buildQuestAiAnalyticsEvent({
			source: 'fallback',
			fallbackReason: 'AI_NOT_CONFIGURED',
			telemetry: {
				model: aiConfig.model,
				provider: 'none',
				baseUrl: aiConfig.baseUrl,
				httpStatus: null,
				latencySeconds: 0,
				usage: { ...EMPTY_AI_USAGE }
			},
			templateSetting: template.setting,
			templateDifficulty: template.difficulty
		});
		captureServerEvent(analytics.event, analytics.properties, userId);
	}

	if (!questionDrafts) {
		const staticTemplates = generateQuestionTemplates(5);
		questionDrafts = staticTemplates.map((item) => ({
			questionText: item.questionText,
			choiceA: item.choiceA,
			choiceB: item.choiceB,
			choiceAOutcome: null,
			choiceBOutcome: null,
			correctChoice: (random() < 0.5 ? 'A' : 'B') as 'A' | 'B',
			requiredStat: item.requiredStat as QuestStatName
		}));
	}

	try {
		const questInstance = await db.transaction(async (tx) => {
			const [inserted] = await tx
				.insert(questInstances)
				.values({
					userId,
					templateId: template.id,
					questDate,
					title: questTitle,
					description: questDescription,
					narrative: questNarrative,
					totalQuestions: questionDrafts.length,
					status: 'available'
				})
				.returning();

			const baseThreshold = getQuestDifficultyBaseThreshold(template.difficulty);
			const questions = questionDrafts.map((draft, index) => {
				// Anchor difficulty threshold to the quest difficulty tier (+/-2 variance)
				// instead of the player's own stat so raising stats and equipping gear meaningfully improves odds.
				const difficultyThreshold = Math.max(8, baseThreshold - 2 + Math.floor(random() * 5));

				return {
					questInstanceId: inserted.id,
					questionNumber: index + 1,
					questionText: draft.questionText,
					choiceA: draft.choiceA,
					choiceB: draft.choiceB,
					choiceAOutcome: draft.choiceAOutcome,
					choiceBOutcome: draft.choiceBOutcome,
					correctChoice: draft.correctChoice,
					requiredStat: draft.requiredStat,
					difficultyThreshold
				};
			});

			await tx.insert(questQuestions).values(questions);
			return inserted;
		});

		return {
			...questInstance,
			difficulty: template.difficulty
		};
	} catch (error) {
		if (isUniqueConstraintError(error)) {
			const existing = await findQuestForDate(userId, questDate, timeZone);
			if (existing) {
				return existing;
			}
		}
		throw error;
	}
}

/**
 * Activate a quest for a user
 */
export async function activateQuest(questId: string, userId: string) {
	// Distinguish "does not exist / not owned" (404) from "wrong state" (409)
	// before mutating, so the handler can map the failure correctly.
	const [existing] = await db
		.select()
		.from(questInstances)
		.where(and(eq(questInstances.id, questId), eq(questInstances.userId, userId)))
		.limit(1);

	if (!existing) {
		throw new QuestError('Quest not found', 404, 'QUEST_NOT_FOUND');
	}

	if (existing.status !== 'available') {
		throw new QuestError('Quest is not available to activate', 409, 'QUEST_NOT_ACTIVATABLE');
	}

	const [updatedQuest] = await db
		.update(questInstances)
		.set({
			status: 'active',
			activatedAt: formatSqliteTimestamp()
		})
		.where(
			and(
				eq(questInstances.id, questId),
				eq(questInstances.userId, userId),
				eq(questInstances.status, 'available')
			)
		)
		.returning();

	if (!updatedQuest) {
		// Lost a race with another activation between the check and the update.
		throw new QuestError('Quest is not available to activate', 409, 'QUEST_NOT_ACTIVATABLE');
	}

	// Get the first question
	const firstQuestion = await db
		.select()
		.from(questQuestions)
		.where(and(eq(questQuestions.questInstanceId, questId), eq(questQuestions.questionNumber, 1)))
		.limit(1);

	return {
		quest: updatedQuest,
		firstQuestion: firstQuestion[0] ? toSafeQuestion(firstQuestion[0]) : null
	};
}

/**
 * Load quest progress and sanitized questions for an owned quest instance.
 */
export async function getQuestProgress(questId: string, userId: string) {
	const [quest] = await db
		.select()
		.from(questInstances)
		.where(and(eq(questInstances.id, questId), eq(questInstances.userId, userId)))
		.limit(1);

	if (!quest) {
		throw new QuestError('Quest not found', 404, 'QUEST_NOT_FOUND');
	}

	const questions = await db
		.select()
		.from(questQuestions)
		.where(eq(questQuestions.questInstanceId, questId))
		.orderBy(asc(questQuestions.questionNumber));

	return {
		status: quest.status,
		currentQuestion: quest.currentQuestion,
		totalQuestions: quest.totalQuestions,
		correctAnswers: quest.correctAnswers,
		statChecksPassed: quest.statChecksPassed,
		questions: questions.map(toSafeQuestion)
	};
}

/**
 * Answer a quest question.
 *
 * Validation, answer insertion, progress update, and final reward completion
 * all execute inside a single transaction so partial updates and duplicate
 * completion rewards cannot occur.
 */
export async function answerQuestion(
	questId: string,
	questionId: string,
	choice: 'A' | 'B',
	userId: string,
	random: () => number = Math.random
) {
	const result = await db.transaction(
		async (tx) => {
		const [questInstance] = await tx
			.select()
			.from(questInstances)
			.where(and(eq(questInstances.id, questId), eq(questInstances.userId, userId)))
			.limit(1);

		if (!questInstance) {
			throw new QuestError('Quest not found', 404, 'QUEST_NOT_FOUND');
		}

		if (questInstance.status !== 'active') {
			throw new QuestError('Quest is not active', 409, 'QUEST_NOT_ACTIVE');
		}

		const [question] = await tx
			.select()
			.from(questQuestions)
			.where(and(eq(questQuestions.id, questionId), eq(questQuestions.questInstanceId, questId)))
			.limit(1);

		if (!question) {
			throw new QuestError('Question not found', 404, 'QUESTION_NOT_FOUND');
		}

		const expectedQuestionNumber = questInstance.currentQuestion + 1;
		if (question.questionNumber !== expectedQuestionNumber) {
			// Do not leak the internal question counters in the public message.
			throw new QuestError(
				'Question is not the next one to answer',
				409,
				'QUESTION_OUT_OF_ORDER'
			);
		}

		const existingAnswer = await tx
			.select({ id: questAnswers.id })
			.from(questAnswers)
			.where(
				and(eq(questAnswers.questInstanceId, questId), eq(questAnswers.questionId, questionId))
			)
			.limit(1);

		if (existingAnswer.length > 0) {
			throw new QuestError('Question has already been answered', 409, 'QUESTION_ALREADY_ANSWERED');
		}

		const userCreatureRows = await tx
			.select({
				creature,
				stats: creatureStats
			})
			.from(creatureStats)
			.innerJoin(creature, eq(creature.id, creatureStats.creatureId))
			.where(eq(creature.userId, userId))
			.limit(1);

		const userCreatureRow = userCreatureRows[0];
		if (!userCreatureRow?.stats) {
			throw new Error('User stats not found');
		}

		const stats = userCreatureRow.stats;
		const creatureRecord = userCreatureRow.creature;
		const equippedItems = await tx
			.select({
				slot: creatureEquipment.slot,
				itemId: creatureEquipment.itemId
			})
			.from(creatureEquipment)
			.where(
				and(
					eq(creatureEquipment.creatureId, creatureRecord.id),
					eq(creatureEquipment.equipped, 1)
				)
			);

		const effectiveStats = getEffectiveStats(
			{
				strength: stats.strength,
				dexterity: stats.dexterity,
				constitution: stats.constitution,
				intelligence: stats.intelligence,
				wisdom: stats.wisdom,
				charisma: stats.charisma
			},
			creatureRecord.race as CreatureRaceType,
			creatureRecord.class as CreatureClassType,
			equippedItems.map((item) => ({
				slot: item.slot,
				bonuses: equipmentDefinitions[item.itemId]?.bonuses
			}))
		);

		const wasCorrect = choice === question.correctChoice;

		// Stat checks are probability based: a single roll per question using effective
		// stats (base + race + class + equipped gear). Reused for future boss battles.
		const userStatValue = effectiveStats[question.requiredStat as keyof CreatureStats];
		const successChance = calculateStatCheckChance(userStatValue, question.difficultyThreshold);
		const passedStatCheck = random() < successChance;
		const outcome = choice === 'A' ? question.choiceAOutcome : question.choiceBOutcome;

		try {
			await tx.insert(questAnswers).values({
				questInstanceId: questId,
				questionId,
				userChoice: choice,
				wasCorrect,
				passedStatCheck
			});
		} catch (error) {
			if (isUniqueConstraintError(error)) {
				throw new QuestError(
					'Question has already been answered',
					409,
					'QUESTION_ALREADY_ANSWERED'
				);
			}
			throw error;
		}

		const newCorrectAnswers = questInstance.correctAnswers + (wasCorrect ? 1 : 0);
		const newCurrentQuestion = questInstance.currentQuestion + 1;
		const newStatChecksPassed =
			(questInstance.statChecksPassed || 0) + (passedStatCheck ? 1 : 0);
		const totalQuestions = questInstance.totalQuestions || 5;
		const questComplete = newCurrentQuestion >= totalQuestions;

		const updatedRows = await tx
			.update(questInstances)
			.set({
				currentQuestion: newCurrentQuestion,
				correctAnswers: newCorrectAnswers,
				statChecksPassed: newStatChecksPassed,
				...(questComplete
					? {
							status: 'completed' as const,
							completedAt: formatSqliteTimestamp()
						}
					: {})
			})
			.where(
				and(
					eq(questInstances.id, questId),
					eq(questInstances.currentQuestion, questInstance.currentQuestion),
					eq(questInstances.status, 'active')
				)
			)
			.returning({ id: questInstances.id });

		if (updatedRows.length === 0) {
			throw new QuestError('Question has already been answered', 409, 'QUESTION_ALREADY_ANSWERED');
		}

		let rewards: { exp: number; gold: number; statBoostPoints: number } | null = null;
		let totalGoldAfterReward: number | null = null;

		if (questComplete) {
			const baseExp = questInstance.expRewardBase ?? 50;
			const bonusExp = newCorrectAnswers >= 3 ? (questInstance.expRewardBonus ?? 100) : 0;
			const totalExp = baseExp + bonusExp;
			const goldEarned = calculateQuestGold(
				newCorrectAnswers,
				newStatChecksPassed,
				totalQuestions
			);

			let statBoostPoints = 0;
			if (newCorrectAnswers >= 3) {
				statBoostPoints += 1;
			}
			if (newStatChecksPassed >= totalQuestions) {
				statBoostPoints += 1;
			}

			// Re-read creature & stats under the active write lock so concurrent habit XP
			// or stat spends cannot be overwritten.
			const [freshCreature] = await tx
				.select({ id: creature.id, experience: creature.experience, gold: creature.gold })
				.from(creature)
				.where(eq(creature.id, creatureRecord.id))
				.limit(1);
			const currentExperience = freshCreature?.experience ?? creatureRecord.experience ?? 0;
			const newExperience = currentExperience + totalExp;
			const newLevel = getLevelFromXp(newExperience);

			const [updatedCreature] = await tx
				.update(creature)
				.set({
					experience: newExperience,
					level: newLevel,
					gold: sql`${creature.gold} + ${goldEarned}`
				})
				.where(eq(creature.id, creatureRecord.id))
				.returning({ gold: creature.gold });
			totalGoldAfterReward =
				updatedCreature?.gold ?? (freshCreature?.gold ?? creatureRecord.gold ?? 0) + goldEarned;

			let creditedBoostPoints = 0;
			if (statBoostPoints > 0) {
				const [freshStats] = await tx
					.select({ statBoostPoints: creatureStats.statBoostPoints })
					.from(creatureStats)
					.where(eq(creatureStats.id, stats.id))
					.limit(1);
				const currentBoostPoints = freshStats?.statBoostPoints ?? stats.statBoostPoints ?? 0;
				creditedBoostPoints = Math.max(
					0,
					Math.min(statBoostPoints, STAT_BOOST_POINT_CAP - currentBoostPoints)
				);

				if (creditedBoostPoints > 0) {
					await tx
						.update(creatureStats)
						.set({
							statBoostPoints: sql`MIN(${creatureStats.statBoostPoints} + ${creditedBoostPoints}, ${STAT_BOOST_POINT_CAP})`,
							updatedAt: formatSqliteTimestamp()
						})
						.where(eq(creatureStats.id, stats.id));
				}
			}

			rewards = {
				exp: totalExp,
				gold: goldEarned,
				statBoostPoints: creditedBoostPoints
			};
		}

		let nextQuestion = null;
		if (!questComplete) {
			const nextQuestions = await tx
				.select()
				.from(questQuestions)
				.where(
					and(
						eq(questQuestions.questInstanceId, questId),
						eq(questQuestions.questionNumber, newCurrentQuestion + 1)
					)
				)
				.orderBy(asc(questQuestions.questionNumber))
				.limit(1);

			nextQuestion = nextQuestions[0] ? toSafeQuestion(nextQuestions[0]) : null;
		}

		return {
			correct: wasCorrect,
			passedStatCheck,
			outcome: outcome ?? null,
			currentQuestion: newCurrentQuestion,
			correctAnswers: newCorrectAnswers,
			statChecksPassed: newStatChecksPassed,
			nextQuestion,
			questComplete,
			rewards,
			totalGoldAfterReward
		};
		},
		{ behavior: 'immediate' }
	);

	if (result.questComplete && result.rewards && result.rewards.gold > 0) {
		const goldEvent = buildGoldEarnedEvent({
			source: 'quest',
			amount: result.rewards.gold,
			totalGold: result.totalGoldAfterReward ?? result.rewards.gold,
			questId
		});
		captureServerEvent(goldEvent.event, goldEvent.properties, userId);
	}

	const { totalGoldAfterReward: _unusedGold, ...publicResult } = result;
	return publicResult;
}

/**
 * Source of the points being spent on a stat.
 * - `boost`: quest stat boost points (`stat_boost_points`).
 * - `level`: allocatable level points (`floor(level / 5) - level_stat_points_spent`).
 */
export type StatPointSource = 'auto' | 'boost' | 'level';

/**
 * Spend stat points to permanently raise a base stat.
 *
 * Enforced against the level-scaled base stat cap (`getBaseStatCap(level)`).
 * By default (`source = 'auto'`), draws from available level points first and
 * then quest boost points inside one transaction so players have a single
 * unified pool. Explicit `'boost'` or `'level'` remains supported for callers.
 */
export async function spendStatBoostPoints(
	userId: string,
	stat: string,
	points: number,
	source: StatPointSource = 'auto'
) {
	if (!Number.isInteger(points) || points <= 0) {
		throw new QuestError('Points must be a positive whole number', 400, 'INVALID_POINTS');
	}

	const validStats = [
		'strength',
		'dexterity',
		'constitution',
		'intelligence',
		'wisdom',
		'charisma'
	];
	if (!validStats.includes(stat)) {
		throw new QuestError('Invalid stat type', 400, 'INVALID_STAT');
	}

	if (source !== 'auto' && source !== 'boost' && source !== 'level') {
		throw new QuestError('Invalid point source', 400, 'INVALID_SOURCE');
	}

	const statKey = stat as keyof CreatureStats;

	return await db.transaction(
		async (tx) => {
			// Read the stats and creature level under an IMMEDIATE write lock.
			const userStats = await tx
				.select()
				.from(creatureStats)
				.innerJoin(creature, eq(creature.id, creatureStats.creatureId))
				.where(eq(creature.userId, userId))
				.limit(1);

			if (userStats.length === 0) {
				// Internal data-integrity fault, not a client error: handled as a 500.
				throw new Error('User stats not found');
			}

			const currentStats = userStats[0].creature_stats;
			const currentLevel =
				userStats[0].creature.level ?? getLevelFromXp(userStats[0].creature.experience ?? 0);
			const currentValue = currentStats[statKey] as number;
			const baseStatCap = getBaseStatCap(currentLevel);
			const totalLevelPointsEarned = getLevelStatPoints(currentLevel);

			if (currentValue + points > baseStatCap) {
				throw new QuestError(
					`Stat cannot exceed your Level ${currentLevel} maximum of ${baseStatCap}`,
					409,
					'STAT_CAP_REACHED'
				);
			}

			const currentBoostPoints = currentStats.statBoostPoints || 0;
			const currentLevelSpent = currentStats.levelStatPointsSpent || 0;
			const currentAvailableLevel = getAvailableLevelPoints(currentLevel, currentLevelSpent);

			let fromLevel = 0;
			let fromBoost = 0;

			if (source === 'auto') {
				if (currentAvailableLevel + currentBoostPoints < points) {
					throw new QuestError('Insufficient stat points', 409, 'INSUFFICIENT_POINTS');
				}
				fromLevel = Math.min(currentAvailableLevel, points);
				fromBoost = points - fromLevel;
			} else if (source === 'boost') {
				if (currentBoostPoints < points) {
					throw new QuestError('Insufficient stat boost points', 409, 'INSUFFICIENT_POINTS');
				}
				fromBoost = points;
			} else {
				if (currentAvailableLevel < points) {
					throw new QuestError('Insufficient level points', 409, 'INSUFFICIENT_POINTS');
				}
				fromLevel = points;
			}

			const updateObj: Record<string, unknown> = {
				[stat]: sql`${creatureStats[statKey]} + ${points}`,
				updatedAt: formatSqliteTimestamp()
			};
			const wherePredicates = [
				eq(creatureStats.id, currentStats.id),
				lte(sql`${creatureStats[statKey]} + ${points}`, baseStatCap)
			];

			if (fromLevel > 0) {
				updateObj.levelStatPointsSpent = sql`${creatureStats.levelStatPointsSpent} + ${fromLevel}`;
				wherePredicates.push(
					lte(sql`${creatureStats.levelStatPointsSpent} + ${fromLevel}`, totalLevelPointsEarned)
				);
			}
			if (fromBoost > 0) {
				updateObj.statBoostPoints = sql`${creatureStats.statBoostPoints} - ${fromBoost}`;
				wherePredicates.push(gte(creatureStats.statBoostPoints, fromBoost));
			}

			const [updated] = await tx
				.update(creatureStats)
				.set(updateObj)
				.where(and(...wherePredicates))
				.returning();

			if (!updated) {
				throw new QuestError(
					'Stat points changed concurrently; please refresh and try again',
					409,
					'CONCURRENT_MODIFICATION'
				);
			}

			const nextBoostPoints = updated.statBoostPoints;
			const nextLevelSpent = updated.levelStatPointsSpent;
			const nextAvailableLevel = getAvailableLevelPoints(currentLevel, nextLevelSpent);
			const totalAvailablePoints = nextAvailableLevel + nextBoostPoints;
			const remainingPoints =
				source === 'boost'
					? nextBoostPoints
					: source === 'level'
						? nextAvailableLevel
						: totalAvailablePoints;

			return {
				success: true,
				newStatValue: updated[statKey] as number,
				baseStatCap,
				remainingPoints,
				totalAvailablePoints,
				statBoostPoints: nextBoostPoints,
				source,
				levelStatPointsSpent: nextLevelSpent,
				availableLevelPoints: nextAvailableLevel
			};
		},
		{ behavior: 'immediate' }
	);
}

/**
 * Resets the daily quest for the user's current local day (development only)
 */
export async function resetDailyQuest(
	userId: string,
	options: { timeZone?: string | null; now?: Date } = {}
) {
	const timeZone = await resolveUserTimeZone(userId, options.timeZone);
	const today = getDateOnlyInTimeZone(options.now ?? new Date(), timeZone);

	const todayQuest = await findQuestForDate(userId, today, timeZone);

	if (!todayQuest) {
		return { success: false, message: 'No quest found for today' };
	}

	const questId = todayQuest.id;

	await db.transaction(async (tx) => {
		await tx.delete(questAnswers).where(eq(questAnswers.questInstanceId, questId));
		await tx.delete(questQuestions).where(eq(questQuestions.questInstanceId, questId));
		await tx.delete(questInstances).where(eq(questInstances.id, questId));
	});

	return { success: true, message: 'Quest reset successfully' };
}
