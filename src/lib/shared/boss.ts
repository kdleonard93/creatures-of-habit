import type { CreatureClassType, CreatureStats } from '$lib/types';
import { classDefinitions } from '$lib/data/classes';
import {
	BOSS_SKILL_EMPOWER_PERCENT,
	describeClassSkill,
	getClassSkill,
	type ClassSkillCondition,
	type ClassSkillKey
} from '$lib/data/classSkills';
import { calculateHealth } from '$lib/shared/stats';
import { addDays, getWeekday } from '$lib/shared/streaks/schedule';
/** Shared weekly boss combat math and event builders. Whole numbers only, no randomness. */
export const BOSS_HEALTH_PER_PLANNED_HIT = 70;
export const BOSS_BASE_DAMAGE = 100;
export const BOSS_BONUS_BASELINE = 10;
export const BOSS_MIN_BONUS = 0;
export const BOSS_MAX_BONUS = 25;
/** Percent of planned hits a player can miss: average health for the level, then the lowest and highest limits. */
export const BOSS_AVERAGE_MISS_PERCENT = 30;
export const BOSS_MIN_MISS_PERCENT = 20;
export const BOSS_MAX_MISS_PERCENT = 50;
export const BOSS_MIN_PLANNED_HITS = 5;
export const BOSS_MAX_HITS_PER_DAY = 10;
export const BOSS_WIN_REWARD = { xp: 150, gold: 100 } as const;
export const BOSS_LOSS_REWARD = { xp: 50, gold: 25 } as const;
export const BOSS_LOSS_NO_HITS_REWARD = { xp: 0, gold: 0 } as const;
export type BossResult = 'won' | 'lost';
export type BossStatus = 'active' | BossResult;
export type BossStorySource = 'ai' | 'fallback';
export interface BossRewards {
	xp: number;
	gold: number;
}
export interface BossEncounterView {
	id: string;
	today: string;
	weekStart: string;
	weekEnd: string;
	bossKey: string;
	bossName: string;
	bossIcon: string;
	bossTheme: string;
	story: { intro: string; win: string; loss: string };
	storySource: BossStorySource;
	totalPlannedHits: number;
	bossHealth: number;
	bossHealthMax: number;
	hearts: number;
	heartsMax: number;
	playerHealth: number;
	playerHealthMax: number;
	status: BossStatus;
	daysLeft: number;
	todayHits: { actual: number; planned: number };
	rewards: BossRewards | null;
	skill: BossSkillView | null;
}
export interface BossOverview {
	state: 'not_started' | 'not_enough' | 'active' | 'won' | 'lost';
	weekStart: string;
	weekEnd: string;
	minPlannedHits: number;
	preview: { totalPlannedHits: number } | null;
	encounter: BossEncounterView | null;
}
export interface BossCompletionResponse {
	bossKey: string;
	bossName: string;
	damage: number;
	remainingHealth: number;
	result: BossResult | null;
	rewards: BossRewards | null;
	skillChargeReady: boolean;
}
export interface BossSkillEffectInput {
	classType: CreatureClassType;
	plannedHits: number;
	bossHealth: number;
	bossHealthMax: number;
	hearts: number;
	heartsMax: number;
	todayHits: { actual: number; planned: number };
	currentDamage: number;
}
export interface BossSkillEffect {
	skillKey: ClassSkillKey;
	skillName: string;
	conditionMet: boolean;
	restorePercent: number;
	restoreMisses: number;
	strikePercent: number | null;
	strikeDamage: number;
	empowerPercent: number | null;
	empowerHits: number;
}
export interface BossSkillViewInput extends BossSkillEffectInput {
	playerHealthMax: number;
	landedHits: number;
	skillUses: number;
}
export interface BossSkillView {
	key: ClassSkillKey;
	name: string;
	description: string;
	effectText: string;
	conditionMet: boolean;
	restoredMisses: number;
	restoredHealth: number;
	strikeDamage: number;
	empowerHits: number;
	uses: number;
	maxUses: number;
	usesLeft: number;
	chargeCost: number;
	chargeHits: number;
	chargeMaxed: boolean;
	chargesAvailable: number;
	canUse: boolean;
	disabledReason: string | null;
}
export interface BossSkillUseResult {
	skillName: string;
	damage: number;
	missesRestored: number;
	healthRestored: number;
	empoweredHitsAdded: number;
	remainingHealth: number;
	result: BossResult | null;
	rewards: BossRewards | null;
	encounter: BossEncounterView;
}
function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}
export function calculateBossHealth(totalPlannedHits: number): number {
	const planned = Number.isFinite(totalPlannedHits) ? Math.max(0, Math.floor(totalPlannedHits)) : 0;
	return BOSS_HEALTH_PER_PLANNED_HIT * planned;
}
/** The missed hit that ends the fight. Health is compared to a base-8 class with 10 constitution at the same level. */
export function calculateBossHearts(totalPlannedHits: number, playerHealth: number, level: number): number {
	const averageHealth = calculateHealth(10, level, 'cleric');
	const missPercent = clamp(
		Math.floor((BOSS_AVERAGE_MISS_PERCENT * playerHealth) / averageHealth),
		BOSS_MIN_MISS_PERCENT,
		BOSS_MAX_MISS_PERCENT
	);
	return Math.floor((totalPlannedHits * missPercent) / 100) + 1;
}
export function calculateBossPlayerHealth(healthMax: number, hearts: number, heartsMax: number): number {
	return heartsMax > 0 ? Math.ceil((healthMax * hearts) / heartsMax) : 0;
}
export function calculateBossBonus(effectiveStats: CreatureStats, classType: CreatureClassType): number {
	const primary = classDefinitions[classType]?.primaryStats ?? [];
	if (primary.length === 0) return 0;
	const total = primary.reduce((sum, stat) => sum + (effectiveStats[stat] ?? 0), 0);
	return clamp(Math.floor(total / primary.length) - BOSS_BONUS_BASELINE, BOSS_MIN_BONUS, BOSS_MAX_BONUS);
}
export function calculateBossDamage(effectiveStats: CreatureStats, classType: CreatureClassType): number {
	return BOSS_BASE_DAMAGE + calculateBossBonus(effectiveStats, classType);
}
export function getBossWeekStart(day: string): string {
	return addDays(day, -((getWeekday(day) + 6) % 7));
}
export function getBossWeekEnd(weekStart: string): string {
	return addDays(weekStart, 6);
}
export function calculateBossMissedHits(plannedHits: number, actualHits: number): number {
	return Math.max(0, Math.floor(plannedHits) - Math.floor(actualHits));
}
export function calculateBossRewards(result: BossResult, totalActualHits: number): BossRewards {
	if (result === 'won') return { ...BOSS_WIN_REWARD };
	return totalActualHits > 0 ? { ...BOSS_LOSS_REWARD } : { ...BOSS_LOSS_NO_HITS_REWARD };
}
function safeWhole(value: number): number {
	return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}
export function calculateBossEmpoweredDamage(baseDamage: number): number {
	const damage = safeWhole(baseDamage);
	return damage + Math.floor((damage * BOSS_SKILL_EMPOWER_PERCENT) / 100);
}
export function calculateBossSkillChargeCost(
	totalPlannedHits: number,
	classType: CreatureClassType
): number {
	const planned = safeWhole(totalPlannedHits);
	const skill = getClassSkill(classType);
	return Math.max(2, Math.ceil((planned * skill.chargePercent) / 100));
}
export function calculateBossSkillChargesEarned(
	totalLandedHits: number,
	totalPlannedHits: number,
	classType: CreatureClassType
): number {
	const cost = calculateBossSkillChargeCost(totalPlannedHits, classType);
	const skill = getClassSkill(classType);
	return Math.min(skill.maxUses, Math.floor(safeWhole(totalLandedHits) / cost));
}
export function calculateBossSkillChargesAvailable(
	totalLandedHits: number,
	totalPlannedHits: number,
	skillUses: number,
	classType: CreatureClassType
): number {
	const earned = calculateBossSkillChargesEarned(totalLandedHits, totalPlannedHits, classType);
	return Math.max(0, earned - safeWhole(skillUses));
}
function isBossSkillConditionMet(condition: ClassSkillCondition, input: BossSkillEffectInput): boolean {
	switch (condition.type) {
		case 'boss_health_at_or_below':
			return input.bossHealth * 100 <= input.bossHealthMax * condition.percent;
		case 'boss_health_above':
			return input.bossHealth * 100 > input.bossHealthMax * condition.percent;
		case 'misses_at_or_below_half':
			return input.hearts * 2 <= input.heartsMax;
		case 'today_perfect':
			return input.todayHits.planned > 0 && input.todayHits.actual >= input.todayHits.planned;
	}
}
export function calculateBossSkillEffect(input: BossSkillEffectInput): BossSkillEffect {
	const skill = getClassSkill(input.classType);
	const conditionMet = skill.bonus ? isBossSkillConditionMet(skill.bonus.condition, input) : false;
	const restorePercent =
		conditionMet && skill.bonus?.restorePercent !== undefined
			? skill.bonus.restorePercent
			: skill.restorePercent;
	const strikePercent =
		conditionMet && skill.bonus?.strikePercent !== undefined
			? skill.bonus.strikePercent
			: skill.strikePercent;
	const planned = safeWhole(input.plannedHits);
	const damage = safeWhole(input.currentDamage);
	return {
		skillKey: skill.key,
		skillName: skill.name,
		conditionMet,
		restorePercent,
		restoreMisses: Math.ceil((planned * restorePercent) / 100),
		strikePercent,
		strikeDamage:
			strikePercent === null ? 0 : Math.floor((planned * strikePercent * damage) / 100),
		empowerPercent: skill.empower?.percent ?? null,
		empowerHits: skill.empower ? Math.ceil(planned / skill.empower.hitsDivisor) : 0
	};
}
export function buildBossSkillView(input: BossSkillViewInput): BossSkillView {
	const skill = getClassSkill(input.classType);
	const effect = calculateBossSkillEffect(input);
	const uses = safeWhole(input.skillUses);
	const maxUses = skill.maxUses;
	const usesLeft = Math.max(0, maxUses - uses);
	const chargeCost = calculateBossSkillChargeCost(input.plannedHits, input.classType);
	const earned = calculateBossSkillChargesEarned(input.landedHits, input.plannedHits, input.classType);
	const chargesAvailable = Math.max(0, earned - uses);
	const chargeHits = safeWhole(input.landedHits) % chargeCost;
	const chargeMaxed = earned >= maxUses;
	const missesRestored = Math.min(
		effect.restoreMisses,
		Math.max(0, input.heartsMax - input.hearts)
	);
	const usesHealth = input.playerHealthMax > 0;
	const restoredHealth = usesHealth
		? calculateBossPlayerHealth(input.playerHealthMax, input.hearts + missesRestored, input.heartsMax) -
			calculateBossPlayerHealth(input.playerHealthMax, input.hearts, input.heartsMax)
		: 0;

	const parts: string[] = [];
	if (missesRestored > 0) {
		const amount = usesHealth ? restoredHealth : missesRestored;
		const unit = usesHealth ? 'health' : missesRestored === 1 ? 'miss' : 'misses';
		parts.push(`Restore ${amount} ${unit}.`);
	} else {
		parts.push(usesHealth ? 'Already at full health.' : 'No misses to restore.');
	}
	if (effect.strikePercent !== null) {
		parts.push(`Strike for ${effect.strikeDamage} damage.`);
	}
	if (effect.empowerPercent !== null) {
		const hits = effect.empowerHits;
		parts.push(
			`Empower your next ${hits} ${hits === 1 ? 'hit' : 'hits'} (+${effect.empowerPercent}% damage).`
		);
	}

	let disabledReason: string | null = null;
	if (usesLeft <= 0) {
		disabledReason = 'No uses left this fight.';
	} else if (chargesAvailable <= 0) {
		const remaining = Math.max(1, chargeCost - chargeHits);
		disabledReason = `Not charged yet. Land ${remaining} more planned ${remaining === 1 ? 'hit' : 'hits'}.`;
	}

	return {
		key: effect.skillKey,
		name: effect.skillName,
		description: describeClassSkill(skill, { useMisses: input.playerHealthMax <= 0 }),
		effectText: parts.join(' '),
		conditionMet: effect.conditionMet,
		restoredMisses: missesRestored,
		restoredHealth,
		strikeDamage: effect.strikeDamage,
		empowerHits: effect.empowerHits,
		uses,
		maxUses,
		usesLeft,
		chargeCost,
		chargeHits,
		chargeMaxed,
		chargesAvailable,
		canUse: disabledReason === null,
		disabledReason
	};
}
export function buildBossFightStartedEvent(params: { bossKey: string; plannedHits: number; storySource: BossStorySource }) {
	return {
		event: 'boss_fight_started' as const,
		properties: { boss_key: params.bossKey, planned_hits: params.plannedHits, story_source: params.storySource }
	};
}
export function buildBossFightEndedEvent(params: {
	bossKey: string;
	result: BossResult;
	plannedHits: number;
	actualHits: number;
	storySource: BossStorySource;
	skillUses: number;
}) {
	return {
		event: 'boss_fight_ended' as const,
		properties: {
			boss_key: params.bossKey,
			result: params.result,
			planned_hits: params.plannedHits,
			actual_hits: params.actualHits,
			story_source: params.storySource,
			skill_uses: params.skillUses
		}
	};
}
export function buildBossSkillUsedEvent(params: {
	creatureClass: CreatureClassType;
	skillKey: ClassSkillKey;
	useNumber: number;
	bonusConditionMet: boolean;
	won: boolean;
}) {
	return {
		event: 'boss_skill_used' as const,
		properties: {
			class: params.creatureClass,
			skill: params.skillKey,
			use_number: params.useNumber,
			bonus_condition_met: params.bonusConditionMet,
			won: params.won
		}
	};
}
