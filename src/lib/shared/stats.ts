import type { CreatureStats, CreatureRaceType, CreatureClassType } from '$lib/types';
import { raceDefinitions } from '$lib/data/races';
import { classDefinitions } from '$lib/data/classes';

/** Shared stats rules for server and client. See Developer Runbook, "Stats and point pools". */

/** Lowest value a base stat can be allocated to at character creation. */
export const STAT_MIN = 8;

/** Highest value a base stat can be allocated to during character creation. */
export const CREATION_STAT_MAX = 15;

/** Backwards-compatible alias for the character creation stat cap. */
export const STAT_MAX = CREATION_STAT_MAX;

/** Points granted at character creation to spend above the floor. */
export const INITIAL_STAT_POINTS = 27;

/** Maximum number of quest stat boost points that can be banked. */
export const STAT_BOOST_POINT_CAP = 20;

/** Every this many levels a creature earns one allocatable stat point. */
export const LEVEL_STAT_POINT_INTERVAL = 5;

/** Bounds and per-point slope for linear-clamped stat check probability. */
export const STAT_CHECK_MIN_CHANCE = 0.15;
export const STAT_CHECK_MAX_CHANCE = 0.9;
export const STAT_CHECK_STEP_PER_POINT = 0.05;

export type QuestDifficulty = 'easy' | 'medium' | 'hard';

/** Base difficulty thresholds anchored to quest difficulty rather than player stats. */
export const QUEST_DIFFICULTY_BASE_THRESHOLDS: Record<QuestDifficulty, number> = {
	easy: 10,
	medium: 14,
	hard: 18
};

/**
 * Maximum value a base stat can reach at a given creature level.
 * Creation starts capped at 15, and each level raises the base cap by +1
 * (Level 1 = 16, Level 5 = 20, Level 20 = 35).
 */
export function getBaseStatCap(level: number): number {
	const normalizedLevel = Number.isFinite(level) ? Math.max(1, Math.floor(level)) : 1;
	return CREATION_STAT_MAX + normalizedLevel;
}

/**
 * Creates default initial stats, all at the floor. No points are spent.
 */
export function createInitialStats(): CreatureStats {
	return {
		strength: STAT_MIN,
		dexterity: STAT_MIN,
		constitution: STAT_MIN,
		intelligence: STAT_MIN,
		wisdom: STAT_MIN,
		charisma: STAT_MIN
	};
}

/**
 * Pick only the six core creature stats so DB rows carrying metadata fields
 * (id, creatureId, statBoostPoints, timestamps) never leak into computed objects.
 */
function pickCoreStats(stats: CreatureStats): CreatureStats {
	return {
		strength: stats.strength,
		dexterity: stats.dexterity,
		constitution: stats.constitution,
		intelligence: stats.intelligence,
		wisdom: stats.wisdom,
		charisma: stats.charisma
	};
}

/**
 * Total points spent on allocated stats (each point above the floor counts).
 */
export function getTotalStatPoints(stats: CreatureStats): number {
	return Object.values(pickCoreStats(stats)).reduce((total, value) => {
		return total + Math.max(0, value - STAT_MIN);
	}, 0);
}

/**
 * Allocate a single stat point during character creation.
 *
 * Recomputes remaining points from the supplied stats each call, refuses to
 * increment past CREATION_STAT_MAX or when the budget is exhausted, and refuses
 * to decrement below STAT_MIN.
 */
export function allocateStatPoints(
	currentStats: CreatureStats,
	statToModify: keyof CreatureStats,
	increment: boolean
): { stats: CreatureStats; remainingPoints: number } {
	const newStats = pickCoreStats(currentStats);
	let remainingPoints = INITIAL_STAT_POINTS - getTotalStatPoints(newStats);

	const currentValue = newStats[statToModify];
	if (increment) {
		const newValue = currentValue + 1;
		if (newValue > CREATION_STAT_MAX || remainingPoints <= 0) {
			return { stats: newStats, remainingPoints };
		}
		newStats[statToModify] = newValue;
		remainingPoints -= 1;
	} else {
		const newValue = currentValue - 1;
		if (newValue < STAT_MIN) {
			return { stats: newStats, remainingPoints };
		}
		newStats[statToModify] = newValue;
		remainingPoints += 1;
	}

	return { stats: newStats, remainingPoints };
}

/**
 * Ability modifier derived from a stat value, matching the classic curve.
 */
export function calculateStatModifier(statValue: number): number {
	return Math.floor((statValue - 10) / 2);
}

/**
 * Apply race bonuses at read time. Never persisted.
 */
export function applyRacialBonuses(stats: CreatureStats, race: CreatureRaceType): CreatureStats {
	const newStats = pickCoreStats(stats);
	const raceBonuses = raceDefinitions[race]?.statBonuses || {};

	for (const [stat, bonus] of Object.entries(raceBonuses)) {
		const statKey = stat as keyof CreatureStats;
		newStats[statKey] += bonus as number;
	}

	return newStats;
}

/**
 * Class-based modifiers at read time. Primary stats of the class get +1.
 */
export function getClassStatModifiers(classType: CreatureClassType): Partial<CreatureStats> {
	const classInfo = classDefinitions[classType];
	const modifiers: Partial<CreatureStats> = {};

	if (classInfo?.primaryStats) {
		for (const stat of classInfo.primaryStats) {
			modifiers[stat] = 1;
		}
	}

	return modifiers;
}

/**
 * Effective stats with race, class, and equipped gear bonuses applied at read
 * time. Base stats are never written back; the effective value may exceed the
 * base stat cap because of race, class, or equipment bonuses.
 */
export function getEffectiveStats(
	baseStats: CreatureStats,
	race: CreatureRaceType,
	classType: CreatureClassType,
	equipment: Array<{ slot: string; bonuses?: Partial<CreatureStats> }> = []
): CreatureStats {
	const withRace = applyRacialBonuses(pickCoreStats(baseStats), race);

	const classModifiers = getClassStatModifiers(classType);
	for (const [stat, modifier] of Object.entries(classModifiers)) {
		const statKey = stat as keyof CreatureStats;
		if (modifier) withRace[statKey] += modifier;
	}

	for (const item of equipment) {
		if (item.bonuses) {
			for (const [stat, bonus] of Object.entries(item.bonuses)) {
				const statKey = stat as keyof CreatureStats;
				if (bonus) withRace[statKey] += bonus;
			}
		}
	}

	return withRace;
}

/**
 * Health based on constitution, level, and class. Floored at 1.
 */
export function calculateHealth(
	constitution: number,
	level: number,
	classType: CreatureClassType
): number {
	const safeCon = Number.isFinite(constitution) ? constitution : STAT_MIN;
	const safeLevel = Number.isFinite(level) ? Math.max(1, Math.floor(level)) : 1;
	const constitutionModifier = calculateStatModifier(safeCon);

	const baseHealth =
		{
			warrior: 10,
			brawler: 12,
			wizard: 6,
			cleric: 8,
			assassin: 8,
			archer: 8,
			alchemist: 6,
			engineer: 8
		}[classType] || 8;

	const firstLevelHealth = baseHealth + constitutionModifier;
	const additionalLevels = safeLevel - 1;
	const levelUpHealth = additionalLevels * (baseHealth / 2 + 1 + constitutionModifier);

	return Math.max(1, Math.floor(firstLevelHealth + levelUpHealth));
}

/**
 * Total allocatable stat points earned from leveling: one point per five
 * levels. Level 1-4 gives 0, level 5-9 gives 1, and so on.
 */
export function getLevelStatPoints(level: number): number {
	const safeLevel = Number.isFinite(level) ? Math.max(0, Math.floor(level)) : 0;
	return Math.floor(safeLevel / LEVEL_STAT_POINT_INTERVAL);
}

/**
 * Level points still available to spend, given how many have been spent.
 */
export function getAvailableLevelPoints(level: number, spent: number): number {
	const safeSpent = Number.isFinite(spent) ? Math.max(0, Math.floor(spent)) : 0;
	return Math.max(0, getLevelStatPoints(level) - safeSpent);
}

/**
 * Unified total spendable stat points across both quest boost points and
 * leveling points.
 */
export function getTotalAvailableStatPoints(
	boostPoints: number,
	level: number,
	levelSpent: number
): number {
	const safeBoost = Number.isFinite(boostPoints) ? Math.max(0, Math.floor(boostPoints)) : 0;
	return safeBoost + getAvailableLevelPoints(level, levelSpent);
}

/**
 * Base stat-check difficulty threshold for a quest difficulty tier.
 */
export function getQuestDifficultyBaseThreshold(difficulty: QuestDifficulty): number {
	return QUEST_DIFFICULTY_BASE_THRESHOLDS[difficulty] ?? QUEST_DIFFICULTY_BASE_THRESHOLDS.medium;
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

/**
 * Probability that a stat check succeeds: linear-clamped at 50% when stat
 * equals threshold, changing by +/-5% per point difference, clamped to
 * [0.15, 0.90]. Designed for quests and future boss battles.
 */
export function calculateStatCheckChance(statValue: number, threshold: number): number {
	if (!Number.isFinite(statValue) || !Number.isFinite(threshold)) {
		return 0.5;
	}
	const raw = 0.5 + (statValue - threshold) * STAT_CHECK_STEP_PER_POINT;
	return clamp(raw, STAT_CHECK_MIN_CHANCE, STAT_CHECK_MAX_CHANCE);
}
