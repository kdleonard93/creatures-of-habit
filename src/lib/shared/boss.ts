import type { CreatureClassType, CreatureStats } from '$lib/types';
import { classDefinitions } from '$lib/data/classes';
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
}) {
	return {
		event: 'boss_fight_ended' as const,
		properties: {
			boss_key: params.bossKey,
			result: params.result,
			planned_hits: params.plannedHits,
			actual_hits: params.actualHits,
			story_source: params.storySource
		}
	};
}
