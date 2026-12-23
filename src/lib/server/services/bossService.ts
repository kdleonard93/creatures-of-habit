import { db } from '$lib/server/db';
import { bossEncounter, bossEncounterDay, creature, creatureStats } from '$lib/server/db/schema';
import { and, desc, eq, sql } from 'drizzle-orm';
import { getEquipmentBonuses } from '$lib/data/equipment';
import { bossCatalog, getBossDefinition, pickBossAvoiding } from '$lib/data/bosses';
import {
	addDays,
	isScheduledOn,
	parseCustomDays,
	type HabitFrequencyName,
	type HabitSchedule
} from '$lib/shared/streaks/schedule';
import {
	BOSS_MAX_HITS_PER_DAY,
	BOSS_MIN_PLANNED_HITS,
	buildBossFightEndedEvent,
	buildBossFightStartedEvent,
	buildBossSkillUsedEvent,
	buildBossSkillView,
	calculateBossDamage,
	calculateBossEmpoweredDamage,
	calculateBossHealth,
	calculateBossHearts,
	calculateBossMissedHits,
	calculateBossPlayerHealth,
	calculateBossRewards,
	calculateBossSkillChargesAvailable,
	calculateBossSkillChargesEarned,
	getBossWeekEnd,
	getBossWeekStart,
	type BossCompletionResponse,
	type BossEncounterView,
	type BossOverview,
	type BossResult,
	type BossRewards,
	type BossSkillUseResult,
	type BossStatus,
	type BossStorySource
} from '$lib/shared/boss';
import { calculateHealth, DEFAULT_BASE_STATS, getEffectiveStats, pickCoreStats } from '$lib/shared/stats';
import type { CreatureClassType, CreatureRaceType } from '$lib/types';
import { formatSqliteTimestamp } from '$lib/utils/date';
import { captureServerEvent } from '$lib/server/observability';
import { buildGoldEarnedEvent } from '$lib/shared/economy';
import { getLevelFromXp } from '$lib/shared/xp/calculations';
import { isUniqueConstraintError } from '$lib/server/db/errors';
import { getUserToday } from '$lib/server/services/userDay';
import { withUserWriteLock } from '$lib/server/db/userLock';
import { logger } from '$lib/utils/logger';
import type { AiClientConfig } from '$lib/server/ai/client';
import { getAiCreatureName } from '$lib/server/ai/questGenerator';
import { generateBossStory } from '$lib/server/ai/bossStoryGenerator';
export class BossError extends Error {
	constructor(message: string, public readonly statusCode: number, public readonly code: string) {
		super(message);
		this.name = 'BossError';
	}
}
type TransactionClient = Parameters<Parameters<typeof db.transaction>[0]>[0];
type BossDb = typeof db | TransactionClient;
type EncounterRow = typeof bossEncounter.$inferSelect;
interface EndedEncounterInfo {
	bossKey: string;
	plannedHits: number;
	storySource: BossStorySource;
	bossHealth: number;
	result: BossResult;
	actualHits: number;
	rewards: BossRewards;
	skillUses: number;
}
type EndedRow = { bossKey: string; plannedHits: number; storySource: BossStorySource; skillUses: number };
type PlanHabitRow = { id: string; startDate: string; endDate: string | null; frequency: HabitFrequencyName | null; days: string | null };
export interface BossCompletionOutcome {
	boss: BossCompletionResponse | null;
	xp: number;
	gold: number;
	ended: EndedEncounterInfo[];
}
export interface BossFightStartOptions {
	now?: Date;
	expectedToday?: string;
	expectedWeekStart?: string;
	aiOptions?: {
		config?: Partial<AiClientConfig>;
		fetchImpl?: typeof fetch;
		random?: () => number;
	};
}
interface BossPlanDay {
	day: string;
	habitIds: string[];
	plannedHits: number;
}
const pendingBossStarts = new Map<string, Promise<BossEncounterView>>();
function assertExpectedCalendar(
	expected: { expectedToday?: string; expectedWeekStart?: string },
	today: string,
	weekStart: string
) {
	if (
		(expected.expectedToday && expected.expectedToday !== today) ||
		(expected.expectedWeekStart && expected.expectedWeekStart !== weekStart)
	) {
		throw new BossError('The date or time zone changed. Reload to continue.', 409, 'CALENDAR_CHANGED');
	}
}
function bossName(key: string): string {
	return getBossDefinition(key)?.name ?? key;
}
function parsePlannedHabitIds(raw: string): string[] {
	try {
		const parsed: unknown = JSON.parse(raw);
		return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
	} catch {
		return [];
	}
}
async function getLatestEncounter(exec: BossDb, userId: string) {
	const [row] = await exec
		.select()
		.from(bossEncounter)
		.where(eq(bossEncounter.userId, userId))
		.orderBy(desc(bossEncounter.weekStart), desc(bossEncounter.createdAt))
		.limit(1);
	return row;
}
async function computeBossPlan(exec: BossDb, userId: string, today: string) {
	const weekStart = getBossWeekStart(today);
	const weekEnd = getBossWeekEnd(weekStart);
	const days: string[] = [];
	for (let day = today; day <= weekEnd; day = addDays(day, 1)) days.push(day);
	const rows = await exec.all<PlanHabitRow>(sql`SELECT h.id, h.start_date AS startDate, h.end_date AS endDate, f.name AS frequency, f.days AS days FROM habit h LEFT JOIN habit_frequency f ON f.id = h.frequency_id WHERE h.user_id = ${userId} AND h.is_active = 1 AND h.is_archived = 0 ORDER BY h.created_at ASC, h.id ASC`);
	const habits = rows.map((row) => {
		const startDate = row.startDate.slice(0, 10);
		const frequency = row.frequency ?? 'daily';
		const days = frequency === 'custom' ? parseCustomDays(row.days) : null;
		const schedule: HabitSchedule = { frequency, days, startDate };
		return { id: row.id, startDate, endDate: row.endDate?.slice(0, 10) ?? null, schedule };
	});
	const completions = await exec.all<{ habitId: string; completedAt: string }>(
		sql`SELECT habit_id AS habitId, completed_at AS completedAt FROM habit_completion WHERE user_id = ${userId} AND completed_at >= ${today} AND completed_at <= ${weekEnd}`
	);
	const done = new Set(completions.map((c) => `${c.completedAt.slice(0, 10)}:${c.habitId}`));
	const planDays: BossPlanDay[] = days.map((day) => {
		const habitIds = habits
			.filter(
				(h) =>
					h.startDate <= day &&
					(!h.endDate || day <= h.endDate) &&
					isScheduledOn(day, h.schedule) &&
					!done.has(`${day}:${h.id}`)
			)
			.map((h) => h.id);
		return { day, habitIds, plannedHits: Math.min(BOSS_MAX_HITS_PER_DAY, habitIds.length) };
	});
	return { days: planDays, totalPlannedHits: planDays.reduce((s, d) => s + d.plannedHits, 0) };
}
async function sumActualHits(exec: BossDb, encounterId: string): Promise<number> {
	const [row] = await exec.all<{ total: number }>(
		sql`SELECT coalesce(sum(actual_hits), 0) AS total FROM boss_encounter_day WHERE encounter_id = ${encounterId}`
	);
	return Number(row?.total ?? 0);
}
async function hasSettlementWork(exec: BossDb, userId: string, today: string): Promise<boolean> {
	const rows = await exec.all<{ id: string }>(
		sql`SELECT e.id FROM boss_encounter e JOIN boss_encounter_day d ON d.encounter_id = e.id WHERE e.user_id = ${userId} AND e.status = 'active' AND d.settled = 0 AND d.day < ${today} LIMIT 1`
	);
	return rows.length > 0;
}
async function hasReconciliationWork(exec: BossDb, userId: string, today: string): Promise<boolean> {
	const rows = await exec.all<{ id: string }>(
		sql`SELECT d.id FROM boss_encounter_day d JOIN boss_encounter e ON e.id = d.encounter_id WHERE e.user_id = ${userId} AND e.status = 'active' AND d.settled = 0 AND d.day <= ${today} AND d.actual_hits < d.planned_hits AND d.actual_hits < (SELECT count(DISTINCT c.habit_id) FROM habit_completion c WHERE c.user_id = ${userId} AND substr(c.completed_at, 1, 10) = d.day AND instr(d.planned_habit_ids, '"' || c.habit_id || '"') > 0) LIMIT 1`
	);
	return rows.length > 0;
}
/** Credits accepted completions and settles past days in calendar order, so an earlier miss can still end the fight before a later hit. */
export async function reconcileAndSettleBossEncounters(exec: BossDb, userId: string, today: string): Promise<EndedEncounterInfo[]> {
	const active = await exec.all<{
		id: string;
		weekStart: string;
		hearts: number;
		bossHealth: number;
		bossKey: string;
		plannedHits: number;
		storySource: BossStorySource;
		skillUses: number;
		empoweredHits: number;
	}>(sql`SELECT id, week_start AS weekStart, hearts, boss_health AS bossHealth, boss_key AS bossKey, total_planned_hits AS plannedHits, story_source AS storySource, skill_uses AS skillUses, empowered_hits AS empoweredHits FROM boss_encounter WHERE user_id = ${userId} AND status = 'active' ORDER BY week_start ASC`);
	const ended: EndedEncounterInfo[] = [];
	let baseDamage: number | null | undefined;
	for (const enc of active) {
		let bossHealth = enc.bossHealth;
		let hearts = enc.hearts;
		let empoweredHits = enc.empoweredHits;
		let finished = false;
		const days = await exec.all<{
			id: string;
			day: string;
			plannedHabitIds: string;
			plannedHits: number;
			actualHits: number;
		}>(sql`SELECT id, day, planned_habit_ids AS plannedHabitIds, planned_hits AS plannedHits, actual_hits AS actualHits FROM boss_encounter_day WHERE encounter_id = ${enc.id} AND settled = 0 AND day <= ${today} ORDER BY day ASC`);
		for (const day of days) {
			if (day.actualHits < day.plannedHits) {
				const completed = await exec.all<{ habitId: string }>(
					sql`SELECT DISTINCT habit_id AS habitId FROM habit_completion WHERE user_id = ${userId} AND substr(completed_at, 1, 10) = ${day.day}`
				);
				const done = new Set(completed.map((row) => row.habitId));
				const target = Math.min(day.plannedHits, parsePlannedHabitIds(day.plannedHabitIds).filter((id) => done.has(id)).length);
				for (let hits = day.actualHits; hits < target; hits++) {
					if (baseDamage === undefined) {
						const hero = await loadHero(exec, userId);
						baseDamage = hero ? calculateBossDamage(hero.stats, hero.classType) : null;
					}
					if (baseDamage === null) break;
					const [hit] = await exec.all<{ id: string }>(
						sql`UPDATE boss_encounter_day SET actual_hits = actual_hits + 1 WHERE id = ${day.id} AND settled = 0 AND actual_hits < planned_hits RETURNING id`
					);
					if (!hit) break;
					const empowered = empoweredHits > 0;
					const damage = empowered ? calculateBossEmpoweredDamage(baseDamage) : baseDamage;
					if (empowered) empoweredHits--;
					bossHealth = Math.max(0, bossHealth - damage);
					if (bossHealth > 0) {
						await exec.run(sql`UPDATE boss_encounter SET boss_health = ${bossHealth}, empowered_hits = ${empoweredHits} WHERE id = ${enc.id} AND status = 'active'`);
						continue;
					}
					const [row] = await exec.all<EndedRow>(
						sql`UPDATE boss_encounter SET boss_health = 0, status = 'won', ended_at = ${formatSqliteTimestamp()}, empowered_hits = ${empoweredHits} WHERE id = ${enc.id} AND status = 'active' RETURNING boss_key AS bossKey, total_planned_hits AS plannedHits, story_source AS storySource, skill_uses AS skillUses`
					);
					if (row) {
						const actualHits = await sumActualHits(exec, enc.id);
						const rewards = calculateBossRewards('won', actualHits);
						ended.push({ ...row, bossHealth: 0, result: 'won', actualHits, rewards });
					}
					finished = true;
					break;
				}
			}
			if (finished) break;
			if (day.day >= today) continue;
			const [settled] = await exec.all<{ plannedHits: number; actualHits: number }>(
				sql`UPDATE boss_encounter_day SET settled = 1 WHERE id = ${day.id} AND settled = 0 RETURNING planned_hits AS plannedHits, actual_hits AS actualHits`
			);
			if (settled) hearts = Math.max(0, hearts - calculateBossMissedHits(settled.plannedHits, settled.actualHits));
			if (hearts <= 0 || (day.day === getBossWeekEnd(enc.weekStart) && bossHealth > 0)) {
				const actualHits = await sumActualHits(exec, enc.id);
				const rewards = calculateBossRewards('lost', actualHits);
				const [row] = await exec.all<EndedRow>(
					sql`UPDATE boss_encounter SET hearts = ${hearts}, status = 'lost', ended_at = ${formatSqliteTimestamp()}, empowered_hits = ${empoweredHits} WHERE id = ${enc.id} AND status = 'active' RETURNING boss_key AS bossKey, total_planned_hits AS plannedHits, story_source AS storySource, skill_uses AS skillUses`
				);
				if (row) ended.push({ ...row, bossHealth, result: 'lost', actualHits, rewards });
				finished = true;
				break;
			}
			if (hearts !== enc.hearts) {
				await exec.run(sql`UPDATE boss_encounter SET hearts = ${hearts} WHERE id = ${enc.id} AND status = 'active'`);
			}
		}
	}
	return ended;
}
async function payBossRewards(exec: BossDb, userId: string, xp: number, gold: number) {
	if (xp <= 0 && gold <= 0) return null;
	const [current] = await exec.all<{ id: string; experience: number; gold: number }>(
		sql`SELECT id, experience, gold FROM creature WHERE user_id = ${userId} LIMIT 1`
	);
	if (!current) throw new Error('Creature not found for user');
	const newExperience = (current.experience || 0) + xp;
	const [row] =
		xp > 0
			? await exec.all<{ gold: number }>(
					sql`UPDATE creature SET experience = ${newExperience}, level = ${getLevelFromXp(newExperience)}, gold = gold + ${gold} WHERE id = ${current.id} RETURNING gold`
				)
			: await exec.all<{ gold: number }>(sql`UPDATE creature SET gold = gold + ${gold} WHERE id = ${current.id} RETURNING gold`);
	return row?.gold ?? (current.gold || 0) + gold;
}
async function settleAndPay(exec: BossDb, userId: string, today: string) {
	const ended = await reconcileAndSettleBossEncounters(exec, userId, today);
	const xp = ended.reduce((s, item) => s + item.rewards.xp, 0);
	const gold = ended.reduce((s, item) => s + item.rewards.gold, 0);
	return { ended, finalGold: await payBossRewards(exec, userId, xp, gold) };
}
async function checkCanStart(exec: BossDb, userId: string, weekStart: string, today: string) {
	const latest = await getLatestEncounter(exec, userId);
	if (latest && latest.weekStart >= weekStart) {
		throw new BossError('A boss fight has already been started for this week.', 409, 'ALREADY_STARTED');
	}
	const plan = await computeBossPlan(exec, userId, today);
	if (plan.totalPlannedHits < BOSS_MIN_PLANNED_HITS) {
		throw new BossError(`You need at least ${BOSS_MIN_PLANNED_HITS} planned hits to start a boss fight. This week has ${plan.totalPlannedHits}.`, 400, 'NOT_ENOUGH_HABITS');
	}
	return { latest, plan };
}
async function loadHero(exec: BossDb, userId: string) {
	const [hero] = await exec
		.select({ creature, stats: creatureStats })
		.from(creature)
		.leftJoin(creatureStats, eq(creatureStats.creatureId, creature.id))
		.where(eq(creature.userId, userId))
		.limit(1);
	if (!hero) return null;
	const equipped = await exec.all<{ slot: string; itemId: string }>(
		sql`SELECT slot, item_id AS itemId FROM creature_equipment WHERE creature_id = ${hero.creature.id} AND equipped = 1`
	);
	const classType = hero.creature.class as CreatureClassType;
	const baseStats = pickCoreStats(hero.stats ?? DEFAULT_BASE_STATS);
	const stats = getEffectiveStats(baseStats, hero.creature.race as CreatureRaceType, classType, getEquipmentBonuses(equipped));
	const level = hero.creature.level ?? getLevelFromXp(hero.creature.experience);
	return { stats, classType, level, healthMax: calculateHealth(stats.constitution, level, classType) };
}
function getFightHealthMax(healthAtStart: number, currentHealthMax?: number): number {
	// Older fights with no saved HP still show their miss allowance directly.
	return healthAtStart > 0 ? (currentHealthMax ?? healthAtStart) : 0;
}
async function applyBossHit(exec: BossDb, params: { userId: string; today: string; habitId: string }) {
	const [encounter] = await exec.all<{
		id: string;
		bossKey: string;
		bossHealth: number;
		totalPlannedHits: number;
		skillUses: number;
		empoweredHits: number;
	}>(sql`SELECT id, boss_key AS bossKey, boss_health AS bossHealth, total_planned_hits AS totalPlannedHits, skill_uses AS skillUses, empowered_hits AS empoweredHits FROM boss_encounter WHERE user_id = ${params.userId} AND status = 'active' ORDER BY week_start DESC LIMIT 1`);
	if (!encounter) return null;
	const [day] = await exec.all<{
		id: string;
		plannedHabitIds: string;
		plannedHits: number;
		actualHits: number;
		settled: number;
	}>(sql`SELECT id, planned_habit_ids AS plannedHabitIds, planned_hits AS plannedHits, actual_hits AS actualHits, settled FROM boss_encounter_day WHERE encounter_id = ${encounter.id} AND day = ${params.today} LIMIT 1`);
	if (!day || day.settled || day.actualHits >= day.plannedHits) return null;
	if (!parsePlannedHabitIds(day.plannedHabitIds).includes(params.habitId)) return null;
	const hero = await loadHero(exec, params.userId);
	if (!hero) throw new Error('Creature not found for user');
	const baseDamage = calculateBossDamage(hero.stats, hero.classType);
	const empowered = encounter.empoweredHits > 0;
	const damage = empowered ? calculateBossEmpoweredDamage(baseDamage) : baseDamage;
	const nextEmpoweredHits = Math.max(0, encounter.empoweredHits - (empowered ? 1 : 0));
	const [updated] = await exec.all<{ id: string }>(
		sql`UPDATE boss_encounter_day SET actual_hits = actual_hits + 1 WHERE id = ${day.id} AND settled = 0 AND actual_hits < planned_hits RETURNING id`
	);
	if (!updated) return null;
	const actualHits = await sumActualHits(exec, encounter.id);
	const earnedBefore = calculateBossSkillChargesEarned(actualHits - 1, encounter.totalPlannedHits, hero.classType);
	const earnedAfter = calculateBossSkillChargesEarned(actualHits, encounter.totalPlannedHits, hero.classType);
	const remainingHealth = Math.max(0, encounter.bossHealth - damage);
	const skillChargeReady = remainingHealth > 0 && earnedAfter > earnedBefore;
	const response: BossCompletionResponse = {
		bossKey: encounter.bossKey,
		bossName: bossName(encounter.bossKey),
		damage,
		remainingHealth,
		result: null,
		rewards: null,
		skillChargeReady
	};
	if (remainingHealth > 0) {
		await exec.run(sql`UPDATE boss_encounter SET boss_health = ${remainingHealth}, empowered_hits = ${nextEmpoweredHits} WHERE id = ${encounter.id} AND status = 'active'`);
		return { response, ended: null };
	}
	const [row] = await exec.all<EndedRow>(
		sql`UPDATE boss_encounter SET boss_health = 0, status = 'won', ended_at = ${formatSqliteTimestamp()}, empowered_hits = ${nextEmpoweredHits} WHERE id = ${encounter.id} AND status = 'active' RETURNING boss_key AS bossKey, total_planned_hits AS plannedHits, story_source AS storySource, skill_uses AS skillUses`
	);
	if (!row) throw new Error('Boss encounter changed concurrently');
	const rewards = calculateBossRewards('won', actualHits);
	response.result = 'won';
	response.rewards = rewards;
	return { response, ended: { ...row, bossHealth: 0, result: 'won' as const, actualHits, rewards } };
}
export async function resolveBossOnCompletion(
	exec: BossDb,
	params: { userId: string; today: string; habitId: string; settled?: EndedEncounterInfo[] }
): Promise<BossCompletionOutcome> {
	const hit = await applyBossHit(exec, params);
	const ended = [...(params.settled ?? []), ...(hit?.ended ? [hit.ended] : [])];
	const lastEnded = !hit && ended.length > 0 ? ended[ended.length - 1] : null;
	return {
		boss: hit?.response ?? (lastEnded ? {
			bossKey: lastEnded.bossKey, bossName: bossName(lastEnded.bossKey), damage: 0,
			remainingHealth: lastEnded.bossHealth, result: lastEnded.result, rewards: lastEnded.rewards,
			skillChargeReady: false
		} : null),
		xp: ended.reduce((s, item) => s + item.rewards.xp, 0),
		gold: ended.reduce((s, item) => s + item.rewards.gold, 0),
		ended
	};
}
export function captureBossCompletionAnalytics(userId: string, ended: EndedEncounterInfo[], finalGold: number | null) {
	if (ended.length === 0) return;
	try {
		for (const item of ended) {
			const event = buildBossFightEndedEvent({
				bossKey: item.bossKey,
				result: item.result,
				plannedHits: item.plannedHits,
				actualHits: item.actualHits,
				storySource: item.storySource,
				skillUses: item.skillUses
			});
			captureServerEvent(event.event, event.properties, userId);
		}
		const gold = ended.reduce((s, item) => s + item.rewards.gold, 0);
		if (gold > 0) {
			const event = buildGoldEarnedEvent({ source: 'boss', amount: gold, totalGold: finalGold ?? gold });
			captureServerEvent(event.event, event.properties, userId);
		}
	} catch (error) {
		logger.warn('Failed to capture boss fight analytics', {
			error: error instanceof Error ? error.message : String(error)
		});
	}
}
async function buildEncounterView(
	exec: BossDb,
	encounter: EncounterRow,
	today: string,
	heroOverride?: Awaited<ReturnType<typeof loadHero>>
): Promise<BossEncounterView> {
	const days = await exec.all<{ day: string; actualHits: number; plannedHits: number; settled: number }>(
		sql`SELECT day, actual_hits AS actualHits, planned_hits AS plannedHits, settled FROM boss_encounter_day WHERE encounter_id = ${encounter.id} ORDER BY day ASC`
	);
	const totalActualHits = days.reduce((s, d) => s + d.actualHits, 0);
	const todayRow = days.find((d) => d.day === today);
	const def = getBossDefinition(encounter.bossKey) ?? bossCatalog[0];
	const status = encounter.status as BossStatus;
	const todayHits = { actual: todayRow?.actualHits ?? 0, planned: todayRow?.plannedHits ?? 0 };
	const hero = heroOverride === undefined && status === 'active'
		? await loadHero(exec, encounter.userId)
		: heroOverride;
	const playerHealthMax = getFightHealthMax(encounter.playerHealthMax, hero?.healthMax);
	let skill: BossEncounterView['skill'] = null;
	if (status === 'active' && hero) {
		skill = buildBossSkillView({
			classType: hero.classType,
			plannedHits: encounter.totalPlannedHits,
			bossHealth: encounter.bossHealth,
			bossHealthMax: encounter.bossHealthMax,
			hearts: encounter.hearts,
			heartsMax: encounter.heartsMax,
			playerHealthMax,
			landedHits: totalActualHits,
			skillUses: encounter.skillUses,
			todayHits,
			currentDamage: calculateBossDamage(hero.stats, hero.classType)
		});
	}
	return {
		id: encounter.id,
		today,
		weekStart: encounter.weekStart,
		weekEnd: getBossWeekEnd(encounter.weekStart),
		bossKey: encounter.bossKey,
		bossName: def.name,
		bossIcon: def.icon,
		bossTheme: def.theme,
		story: { intro: encounter.storyIntro, win: encounter.storyWin, loss: encounter.storyLoss },
		storySource: encounter.storySource as BossStorySource,
		totalPlannedHits: encounter.totalPlannedHits,
		bossHealth: encounter.bossHealth,
		bossHealthMax: encounter.bossHealthMax,
		hearts: encounter.hearts,
		heartsMax: encounter.heartsMax,
		playerHealth: calculateBossPlayerHealth(playerHealthMax, encounter.hearts, encounter.heartsMax),
		playerHealthMax,
		status,
		daysLeft: status === 'active' ? days.filter((d) => !d.settled && d.day >= today).length : 0,
		todayHits,
		rewards: status === 'active' ? null : calculateBossRewards(status, totalActualHits),
		skill
	};
}
async function buildBossOverviewTx(exec: BossDb, userId: string, today: string): Promise<BossOverview> {
	const weekStart = getBossWeekStart(today);
	const weekEnd = getBossWeekEnd(weekStart);
	const latest = await getLatestEncounter(exec, userId);
	if (latest?.status === 'active' || (latest && latest.weekStart >= weekStart)) {
		return {
			state: latest.status as BossStatus,
			weekStart,
			weekEnd,
			minPlannedHits: BOSS_MIN_PLANNED_HITS,
			preview: null,
			encounter: await buildEncounterView(exec, latest, today)
		};
	}
	const plan = await computeBossPlan(exec, userId, today);
	return {
		state: plan.totalPlannedHits < BOSS_MIN_PLANNED_HITS ? 'not_enough' : 'not_started',
		weekStart,
		weekEnd,
		minPlannedHits: BOSS_MIN_PLANNED_HITS,
		preview: { totalPlannedHits: plan.totalPlannedHits },
		encounter: latest ? await buildEncounterView(exec, latest, today) : null
	};
}
export async function getBossOverview(
	userId: string,
	options: { now?: Date; settle?: boolean; expectedToday?: string } = {}
): Promise<BossOverview> {
	const today = await getUserToday(db, userId, options.now);
	assertExpectedCalendar(options, today, getBossWeekStart(today));
	if (
		options.settle === false ||
		(!(await hasSettlementWork(db, userId, today)) && !(await hasReconciliationWork(db, userId, today)))
	) {
		return buildBossOverviewTx(db, userId, today);
	}
	const result = await withUserWriteLock(userId, () =>
		db.transaction(
			async (tx) => {
				const txToday = await getUserToday(tx, userId, options.now);
				assertExpectedCalendar(options, txToday, getBossWeekStart(txToday));
				const needsWork =
					(await hasSettlementWork(tx, userId, txToday)) ||
					(await hasReconciliationWork(tx, userId, txToday));
				const settled = needsWork
					? await settleAndPay(tx, userId, txToday)
					: { ended: [], finalGold: null };
				const overview = await buildBossOverviewTx(tx, userId, txToday);
				return { ...settled, overview };
			},
			{ behavior: 'immediate' }
		)
	);
	captureBossCompletionAnalytics(userId, result.ended, result.finalGold);
	return result.overview;
}
export async function startBossFight(userId: string, options: BossFightStartOptions = {}): Promise<BossEncounterView> {
	const today = await getUserToday(db, userId, options.now);
	const weekStart = getBossWeekStart(today);
	assertExpectedCalendar(options, today, weekStart);
	const inFlight = pendingBossStarts.get(userId);
	if (inFlight) return await inFlight;
	const startPromise = (async () => {
		const { latest } = await checkCanStart(db, userId, weekStart, today);
		const [hero] = await db.all<{
			name: string;
			username: string;
			race: string;
			class: string;
			level: number | null;
		}>(sql`SELECT c.name, u.username, c.race, c.class, c.level FROM creature c JOIN user u ON u.id = c.user_id WHERE c.user_id = ${userId} LIMIT 1`);
		const boss = pickBossAvoiding(latest?.bossKey ?? null, options.aiOptions?.random);
		const story = await generateBossStory(
			{
				boss,
				creature: {
					name: getAiCreatureName(hero?.name, hero?.username),
					race: hero?.race ?? 'human',
					class: hero?.class ?? 'warrior',
					level: hero?.level ?? 1
				}
			},
			{ config: options.aiOptions?.config, fetchImpl: options.aiOptions?.fetchImpl }
		);
		const txResult = await withUserWriteLock(userId, () =>
			db.transaction(
				async (tx) => {
					const txToday = await getUserToday(tx, userId, options.now);
					const txWeekStart = getBossWeekStart(txToday);
					assertExpectedCalendar(options, txToday, txWeekStart);
					const settled = await settleAndPay(tx, userId, txToday);
					const { latest: latestTx, plan } = await checkCanStart(tx, userId, txWeekStart, txToday);
					if (latestTx?.status === 'active') throw new BossError('Finish your active boss fight first.', 409, 'ACTIVE_EXISTS');
					if (latestTx?.bossKey === boss.key) {
						throw new BossError('A new boss could not be chosen. Please try again.', 409, 'BOSS_CHANGED');
					}
					const bossHealth = calculateBossHealth(plan.totalPlannedHits);
					const fighter = await loadHero(tx, userId);
					const level = fighter?.level ?? 1;
					const playerHealthMax = fighter?.healthMax ?? calculateHealth(10, level, 'cleric');
					const hearts = calculateBossHearts(plan.totalPlannedHits, playerHealthMax, level);
					const [created] = await tx
						.insert(bossEncounter)
						.values({
							userId, weekStart: txWeekStart, bossKey: boss.key, storyIntro: story.content.intro,
							storyWin: story.content.win, storyLoss: story.content.loss, storySource: story.source,
							totalPlannedHits: plan.totalPlannedHits, bossHealth, bossHealthMax: bossHealth,
							hearts, heartsMax: hearts, playerHealthMax, status: 'active'
						})
						.returning();
					await tx.insert(bossEncounterDay).values(
						plan.days.map((day) => ({
							encounterId: created.id, day: day.day, plannedHabitIds: JSON.stringify(day.habitIds),
							plannedHits: day.plannedHits, actualHits: 0, settled: false
						}))
					);
					return { ...settled, view: await buildEncounterView(tx, created, txToday, fighter) };
				},
				{ behavior: 'immediate' }
			)
		).catch((error) => {
			if (isUniqueConstraintError(error)) throw new BossError('A boss fight has already been started for this week.', 409, 'ALREADY_STARTED');
			throw error;
		});
		captureBossCompletionAnalytics(userId, txResult.ended, txResult.finalGold);
		const event = buildBossFightStartedEvent({
			bossKey: boss.key,
			plannedHits: txResult.view.totalPlannedHits,
			storySource: story.source
		});
		captureServerEvent(event.event, event.properties, userId);
		return txResult.view;
	})();
	pendingBossStarts.set(userId, startPromise);
	try { return await startPromise; } finally {
		if (pendingBossStarts.get(userId) === startPromise) pendingBossStarts.delete(userId);
	}
}
export interface BossSkillUseOptions {
	expectedToday: string;
	expectedUses: number;
	expectedEncounterId: string;
	expectedDamage: number;
	expectedRestoredMisses: number;
	expectedRestoredHealth: number;
	now?: Date;
}
export async function useBossSkill(
	userId: string,
	options: BossSkillUseOptions
): Promise<BossSkillUseResult> {
	const outcome = await withUserWriteLock(userId, () =>
		db.transaction(
			async (tx) => {
				const today = await getUserToday(tx, userId, options.now);
				if (options.expectedToday !== today) {
					throw new BossError('The date or time zone changed. Reload to continue.', 409, 'CALENDAR_CHANGED');
				}
				const settled = await reconcileAndSettleBossEncounters(tx, userId, today);
				if (settled.length > 0) {
					throw new BossError('The fight ended while past days settled. Reload to continue.', 409, 'FIGHT_ENDED');
				}
				const [encounter] = await tx
					.select()
					.from(bossEncounter)
					.where(and(eq(bossEncounter.userId, userId), eq(bossEncounter.status, 'active')))
					.orderBy(desc(bossEncounter.weekStart))
					.limit(1);
				if (!encounter) {
					throw new BossError('You do not have an active boss fight.', 409, 'NO_ACTIVE_FIGHT');
				}
				if (encounter.id !== options.expectedEncounterId) {
					throw new BossError('The fight changed. Reload and try again.', 409, 'ENCOUNTER_CHANGED');
				}
				if (encounter.skillUses !== options.expectedUses) {
					throw new BossError('The fight changed. Reload and try again.', 409, 'SKILL_USES_CHANGED');
				}
				const hero = await loadHero(tx, userId);
				if (!hero) throw new Error('Creature not found for user');
				const landedHits = await sumActualHits(tx, encounter.id);
				const chargesAvailable = calculateBossSkillChargesAvailable(
					landedHits,
					encounter.totalPlannedHits,
					encounter.skillUses,
					hero.classType
				);
				if (chargesAvailable <= 0) {
					throw new BossError('This skill has no charge ready. Land more planned hits first.', 409, 'NO_SKILL_CHARGE');
				}
				const [todayRow] = await tx.all<{ plannedHits: number; actualHits: number }>(
					sql`SELECT planned_hits AS plannedHits, actual_hits AS actualHits FROM boss_encounter_day WHERE encounter_id = ${encounter.id} AND day = ${today} LIMIT 1`
				);
				const currentDamage = calculateBossDamage(hero.stats, hero.classType);
				const preview = buildBossSkillView({
					classType: hero.classType,
					plannedHits: encounter.totalPlannedHits,
					bossHealth: encounter.bossHealth,
					bossHealthMax: encounter.bossHealthMax,
					hearts: encounter.hearts,
					heartsMax: encounter.heartsMax,
					playerHealthMax: getFightHealthMax(encounter.playerHealthMax, hero.healthMax),
					landedHits,
					skillUses: encounter.skillUses,
					todayHits: { actual: todayRow?.actualHits ?? 0, planned: todayRow?.plannedHits ?? 0 },
					currentDamage
				});
				if (
					options.expectedDamage !== preview.strikeDamage ||
					options.expectedRestoredMisses !== preview.restoredMisses ||
					options.expectedRestoredHealth !== preview.restoredHealth
				) {
					throw new BossError('The skill preview changed. Reload and try again.', 409, 'SKILL_PREVIEW_CHANGED');
				}
				const newHearts = encounter.hearts + preview.restoredMisses;
				const newBossHealth = Math.max(0, encounter.bossHealth - preview.strikeDamage);
				const newSkillUses = encounter.skillUses + 1;
				const newEmpoweredHits = encounter.empoweredHits + preview.empowerHits;
				const won = newBossHealth <= 0;
				let rewards: BossRewards | null = null;
				let ended: EndedEncounterInfo | null = null;
				let finalGold: number | null = null;
				const updates = won
					? { bossHealth: 0, hearts: newHearts, skillUses: newSkillUses, empoweredHits: newEmpoweredHits, status: 'won' as const, endedAt: formatSqliteTimestamp() }
					: { bossHealth: newBossHealth, hearts: newHearts, skillUses: newSkillUses, empoweredHits: newEmpoweredHits };
				const [updated] = await tx
					.update(bossEncounter)
					.set(updates)
					.where(and(eq(bossEncounter.id, encounter.id), eq(bossEncounter.status, 'active')))
					.returning();
				if (!updated) throw new Error('Boss encounter changed concurrently');
				if (won) {
					rewards = calculateBossRewards('won', landedHits);
					finalGold = await payBossRewards(tx, userId, rewards.xp, rewards.gold);
					ended = {
						bossKey: updated.bossKey,
						plannedHits: updated.totalPlannedHits,
						storySource: updated.storySource as BossStorySource,
						bossHealth: 0,
						result: 'won',
						actualHits: landedHits,
						rewards,
						skillUses: newSkillUses
					};
				}
				const encounterView = await buildEncounterView(tx, updated, today, hero);
				return {
					result: {
						skillName: preview.name,
						damage: preview.strikeDamage,
						missesRestored: preview.restoredMisses,
						healthRestored: preview.restoredHealth,
						empoweredHitsAdded: preview.empowerHits,
						remainingHealth: newBossHealth,
						result: won ? ('won' as const) : null,
						rewards,
						encounter: encounterView
					} satisfies BossSkillUseResult,
					creatureClass: hero.classType,
					skillKey: preview.key,
					useNumber: newSkillUses,
					conditionMet: preview.conditionMet,
					won,
					ended,
					finalGold
				};
			},
			{ behavior: 'immediate' }
		)
	);
	try {
		const skillEvent = buildBossSkillUsedEvent({
			creatureClass: outcome.creatureClass,
			skillKey: outcome.skillKey,
			useNumber: outcome.useNumber,
			bonusConditionMet: outcome.conditionMet,
			won: outcome.won
		});
		captureServerEvent(skillEvent.event, skillEvent.properties, userId);
	} catch (error) {
		logger.warn('Failed to capture boss skill analytics', {
			error: error instanceof Error ? error.message : String(error)
		});
	}
	if (outcome.ended) {
		captureBossCompletionAnalytics(userId, [outcome.ended], outcome.finalGold);
	}
	return outcome.result;
}
