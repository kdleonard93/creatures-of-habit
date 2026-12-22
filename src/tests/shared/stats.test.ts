import { describe, it, expect } from 'vitest';
import {
	STAT_MIN,
	STAT_MAX,
	CREATION_STAT_MAX,
	INITIAL_STAT_POINTS,
	STAT_BOOST_POINT_CAP,
	LEVEL_STAT_POINT_INTERVAL,
	QUEST_DIFFICULTY_BASE_THRESHOLDS,
	createInitialStats,
	allocateStatPoints,
	getBaseStatCap,
	getTotalStatPoints,
	calculateStatModifier,
	applyRacialBonuses,
	getClassStatModifiers,
	getEffectiveStats,
	calculateHealth,
	getLevelStatPoints,
	getAvailableLevelPoints,
	getTotalAvailableStatPoints,
	getQuestDifficultyBaseThreshold,
	calculateStatCheckChance
} from '$lib/shared/stats';
import type { CreatureStats } from '$lib/types';

const ALL_TEN: CreatureStats = {
	strength: 10,
	dexterity: 10,
	constitution: 10,
	intelligence: 10,
	wisdom: 10,
	charisma: 10
};

describe('shared stats constants', () => {
	it('exposes the approved model constants', () => {
		expect(STAT_MIN).toBe(8);
		expect(CREATION_STAT_MAX).toBe(15);
		expect(STAT_MAX).toBe(15);
		expect(INITIAL_STAT_POINTS).toBe(27);
		expect(STAT_BOOST_POINT_CAP).toBe(20);
		expect(LEVEL_STAT_POINT_INTERVAL).toBe(5);
		expect(QUEST_DIFFICULTY_BASE_THRESHOLDS).toEqual({ easy: 10, medium: 14, hard: 18 });
	});

	it('creates initial stats at the floor with no points spent', () => {
		const stats = createInitialStats();
		expect(stats).toEqual({
			strength: 8,
			dexterity: 8,
			constitution: 8,
			intelligence: 8,
			wisdom: 8,
			charisma: 8
		});
		expect(getTotalStatPoints(stats)).toBe(0);
	});

	it('scales the base stat cap by level (15 + level)', () => {
		expect(getBaseStatCap(1)).toBe(16);
		expect(getBaseStatCap(5)).toBe(20);
		expect(getBaseStatCap(10)).toBe(25);
		expect(getBaseStatCap(20)).toBe(35);
		// Floor non-positive or invalid levels at level 1.
		expect(getBaseStatCap(0)).toBe(16);
		expect(getBaseStatCap(-3)).toBe(16);
	});
});

describe('allocateStatPoints', () => {
	it('spends and refunds one point per step', () => {
		let result = allocateStatPoints(createInitialStats(), 'strength', true);
		expect(result.stats.strength).toBe(9);
		expect(result.remainingPoints).toBe(INITIAL_STAT_POINTS - 1);

		result = allocateStatPoints(result.stats, 'strength', true);
		expect(result.stats.strength).toBe(10);
		expect(result.remainingPoints).toBe(INITIAL_STAT_POINTS - 2);

		result = allocateStatPoints(result.stats, 'strength', false);
		expect(result.stats.strength).toBe(9);
		expect(result.remainingPoints).toBe(INITIAL_STAT_POINTS - 1);
	});

	it('refuses to increment past CREATION_STAT_MAX', () => {
		const maxed: CreatureStats = { ...createInitialStats(), strength: CREATION_STAT_MAX };
		const result = allocateStatPoints(maxed, 'strength', true);
		expect(result.stats.strength).toBe(CREATION_STAT_MAX);
		expect(result.remainingPoints).toBe(INITIAL_STAT_POINTS - (CREATION_STAT_MAX - STAT_MIN));
	});

	it('refuses to decrement below the floor', () => {
		const result = allocateStatPoints(createInitialStats(), 'strength', false);
		expect(result.stats.strength).toBe(STAT_MIN);
		expect(result.remainingPoints).toBe(INITIAL_STAT_POINTS);
	});

	it('refuses to spend the budget into negative remaining points', () => {
		let stats: CreatureStats = { ...createInitialStats() };
		let remaining = INITIAL_STAT_POINTS;
		const keys = Object.keys(stats) as (keyof CreatureStats)[];
		for (const key of keys) {
			while (stats[key] < CREATION_STAT_MAX && remaining > 0) {
				const result = allocateStatPoints(stats, key, true);
				stats = result.stats;
				remaining = result.remainingPoints;
			}
		}
		expect(remaining).toBe(0);
		expect(getTotalStatPoints(stats)).toBe(INITIAL_STAT_POINTS);

		const refused = allocateStatPoints(stats, 'strength', true);
		expect(refused.remainingPoints).toBe(0);
		expect(getTotalStatPoints(refused.stats)).toBe(INITIAL_STAT_POINTS);
	});
});

describe('level and unified stat points', () => {
	it('grants one point per five levels', () => {
		expect(getLevelStatPoints(1)).toBe(0);
		expect(getLevelStatPoints(4)).toBe(0);
		expect(getLevelStatPoints(5)).toBe(1);
		expect(getLevelStatPoints(9)).toBe(1);
		expect(getLevelStatPoints(10)).toBe(2);
		expect(getLevelStatPoints(0)).toBe(0);
	});

	it('subtracts points already spent and never goes negative', () => {
		expect(getAvailableLevelPoints(5, 0)).toBe(1);
		expect(getAvailableLevelPoints(5, 1)).toBe(0);
		expect(getAvailableLevelPoints(10, 1)).toBe(1);
		expect(getAvailableLevelPoints(30, 6)).toBe(0);
		expect(getAvailableLevelPoints(10, 99)).toBe(0);
	});

	it('combines quest boost points and available level points into one total', () => {
		expect(getTotalAvailableStatPoints(4, 20, 2)).toBe(6);
		expect(getTotalAvailableStatPoints(0, 4, 0)).toBe(0);
		expect(getTotalAvailableStatPoints(-2, 10, 1)).toBe(1);
	});
});

describe('quest difficulty thresholds and calculateStatCheckChance', () => {
	it('maps quest difficulties to fixed base thresholds', () => {
		expect(getQuestDifficultyBaseThreshold('easy')).toBe(10);
		expect(getQuestDifficultyBaseThreshold('medium')).toBe(14);
		expect(getQuestDifficultyBaseThreshold('hard')).toBe(18);
	});

	it('gives 50 percent when the stat equals the threshold', () => {
		expect(calculateStatCheckChance(10, 10)).toBeCloseTo(0.5, 10);
		expect(calculateStatCheckChance(14, 14)).toBeCloseTo(0.5, 10);
	});

	it('adjusts by +/-5 percentage points per point difference', () => {
		expect(calculateStatCheckChance(18, 14)).toBeCloseTo(0.7, 10);
		expect(calculateStatCheckChance(10, 14)).toBeCloseTo(0.3, 10);
		expect(calculateStatCheckChance(15, 10)).toBeCloseTo(0.75, 10);
	});

	it('clamps to the [0.15, 0.90] range', () => {
		expect(calculateStatCheckChance(22, 14)).toBeCloseTo(0.9, 10);
		expect(calculateStatCheckChance(100, 10)).toBe(0.9);
		expect(calculateStatCheckChance(7, 14)).toBeCloseTo(0.15, 10);
		expect(calculateStatCheckChance(1, 100)).toBe(0.15);
	});

	it('is strictly monotonic within the unclamped range', () => {
		const low = calculateStatCheckChance(10, 14);
		const mid = calculateStatCheckChance(14, 14);
		const high = calculateStatCheckChance(18, 14);
		expect(mid).toBeGreaterThan(low);
		expect(high).toBeGreaterThan(mid);
	});
});

describe('modifiers, racial bonuses, and effective stats', () => {
	it('derives the classic ability modifier', () => {
		expect(calculateStatModifier(8)).toBe(-1);
		expect(calculateStatModifier(10)).toBe(0);
		expect(calculateStatModifier(11)).toBe(0);
		expect(calculateStatModifier(15)).toBe(2);
	});

	it('applies racial bonuses', () => {
		const withRace = applyRacialBonuses(ALL_TEN, 'orc');
		expect(withRace.strength).toBe(12);
		expect(withRace.constitution).toBe(11);
		expect(withRace.dexterity).toBe(10);
	});

	it('gives the class primary stats a +1 modifier', () => {
		const modifiers = getClassStatModifiers('warrior');
		expect(modifiers.strength).toBe(1);
		expect(modifiers.constitution).toBe(1);
		expect(modifiers.dexterity).toBeUndefined();
	});

	it('combines race, class, and equipment bonuses at read time', () => {
		const effective = getEffectiveStats(ALL_TEN, 'human', 'warrior');
		expect(effective).toEqual({
			strength: 12, // 10 + human +1 + warrior +1
			dexterity: 10,
			constitution: 12, // 10 + human +1 + warrior +1
			intelligence: 10,
			wisdom: 10,
			charisma: 11 // 10 + human +1
		});

		const withGear = getEffectiveStats(ALL_TEN, 'human', 'warrior', [
			{ slot: 'weapon', bonuses: { strength: 2 } }
		]);
		expect(withGear.strength).toBe(14);
	});

	it('strips non-stat DB row metadata fields from applyRacialBonuses and getEffectiveStats', () => {
		const fullDbRow = {
			...ALL_TEN,
			id: 'row-1',
			creatureId: 'creature-1',
			statBoostPoints: 4,
			levelStatPointsSpent: 1,
			createdAt: '2026-01-01',
			updatedAt: '2026-01-02'
		} as unknown as CreatureStats;

		const withRace = applyRacialBonuses(fullDbRow, 'human');
		const effective = getEffectiveStats(fullDbRow, 'human', 'warrior');

		expect(Object.keys(withRace).sort()).toEqual([
			'charisma',
			'constitution',
			'dexterity',
			'intelligence',
			'strength',
			'wisdom'
		]);
		expect(Object.keys(effective).sort()).toEqual([
			'charisma',
			'constitution',
			'dexterity',
			'intelligence',
			'strength',
			'wisdom'
		]);
		expect(effective).not.toHaveProperty('statBoostPoints');
		expect(effective).not.toHaveProperty('id');

		const allocated = allocateStatPoints(fullDbRow, 'strength', true);
		expect(allocated.stats.strength).toBe(11);
		expect(allocated.remainingPoints).toBe(14);
		expect(calculateStatCheckChance(Number.NaN, 10)).toBe(0.5);
		expect(getLevelStatPoints(-5)).toBe(0);
	});
});

describe('calculateHealth', () => {
	it('uses the class base health plus the constitution modifier', () => {
		expect(calculateHealth(10, 1, 'warrior')).toBe(10);
		expect(calculateHealth(14, 1, 'wizard')).toBe(8); // 6 + 2
	});

	it('never drops below 1', () => {
		expect(calculateHealth(1, 1, 'wizard')).toBeGreaterThanOrEqual(1);
	});
});
