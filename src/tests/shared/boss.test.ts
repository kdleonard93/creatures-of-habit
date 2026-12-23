import { describe, expect, it } from 'vitest';
import {
	BOSS_MAX_HITS_PER_DAY,
	BOSS_MIN_PLANNED_HITS,
	buildBossFightEndedEvent,
	buildBossFightStartedEvent,
	calculateBossBonus,
	calculateBossDamage,
	calculateBossHealth,
	calculateBossHearts,
	calculateBossMissedHits,
	calculateBossPlayerHealth,
	calculateBossRewards,
	getBossWeekEnd,
	getBossWeekStart
} from '$lib/shared/boss';
import { calculateHealth } from '$lib/shared/stats';
import type { CreatureClassType, CreatureStats } from '$lib/types';

const BASE_STATS: CreatureStats = {
	strength: 10,
	dexterity: 10,
	constitution: 10,
	intelligence: 10,
	wisdom: 10,
	charisma: 10
};

describe('boss combat math', () => {
	it('uses Monday to Sunday week boundaries in day-key strings', () => {
		expect(getBossWeekStart('2026-01-12')).toBe('2026-01-12');
		expect(getBossWeekStart('2026-01-10')).toBe('2026-01-05');
		expect(getBossWeekStart('2026-01-11')).toBe('2026-01-05');
		expect(getBossWeekEnd('2026-01-05')).toBe('2026-01-11');
		expect(getBossWeekStart('2026-01-18')).toBe('2026-01-12');
		expect(getBossWeekEnd('2026-01-12')).toBe('2026-01-18');
		expect(BOSS_MIN_PLANNED_HITS).toBe(5);
		expect(BOSS_MAX_HITS_PER_DAY).toBe(10);
	});

	it('derives boss health from total planned hits', () => {
		expect(calculateBossHealth(5)).toBe(350);
		expect(calculateBossHealth(70)).toBe(4900);
	});

	it('turns character health into the number of misses that ends the fight', () => {
		const survived = (constitution: number, classType: CreatureClassType, level = 5) =>
			calculateBossHearts(20, calculateHealth(constitution, level, classType), level) - 1;
		expect(survived(10, 'wizard')).toBe(4);
		expect(survived(14, 'wizard')).toBe(6);
		expect(survived(14, 'warrior')).toBe(9);
		for (const level of [1, 5, 20, 50]) {
			expect(survived(10, 'cleric', level)).toBe(6);
			expect(survived(1, 'wizard', level)).toBe(4);
			expect(survived(40, 'brawler', level)).toBe(10);
		}
	});

	it('never gives fewer survivable misses for more constitution', () => {
		for (const level of [1, 5, 20]) {
			let previous = 0;
			for (let constitution = 1; constitution <= 40; constitution++) {
				const hearts = calculateBossHearts(30, calculateHealth(constitution, level, 'wizard'), level);
				expect(hearts).toBeGreaterThanOrEqual(previous);
				previous = hearts;
			}
		}
	});

	it('scales displayed health with misses left and only reaches zero on defeat', () => {
		expect(calculateBossPlayerHealth(22, 5, 5)).toBe(22);
		expect(calculateBossPlayerHealth(22, 3, 5)).toBe(14);
		expect(calculateBossPlayerHealth(1, 1, 20)).toBe(1);
		expect(calculateBossPlayerHealth(22, 0, 5)).toBe(0);
		expect(calculateBossPlayerHealth(0, 0, 0)).toBe(0);
	});

	it('calculates the bonus from the average of the two primary effective stats and clamps it', () => {
		expect(calculateBossBonus(BASE_STATS, 'warrior')).toBe(0);
		expect(calculateBossBonus({ ...BASE_STATS, strength: 20, constitution: 20 }, 'warrior')).toBe(10);
		expect(calculateBossBonus({ ...BASE_STATS, intelligence: 16, wisdom: 19 }, 'wizard')).toBe(7);
		expect(
			calculateBossBonus(
				{ ...BASE_STATS, strength: 4, constitution: 5 },
				'warrior'
			)
		).toBe(0);
		expect(
			calculateBossBonus(
				{ ...BASE_STATS, dexterity: 40, intelligence: 90 },
				'assassin'
			)
		).toBe(25);
		expect(calculateBossDamage({ ...BASE_STATS, strength: 20, constitution: 20 }, 'warrior')).toBe(
			110
		);
	});

	it('counts missed hits without going negative and pays the exact rewards', () => {
		expect(calculateBossMissedHits(10, 7)).toBe(3);
		expect(calculateBossMissedHits(10, 12)).toBe(0);
		expect(calculateBossRewards('won', 3)).toEqual({ xp: 150, gold: 100 });
		expect(calculateBossRewards('lost', 1)).toEqual({ xp: 50, gold: 25 });
		expect(calculateBossRewards('lost', 0)).toEqual({ xp: 0, gold: 0 });
	});

	it('never ends a still winnable fight for average health with no bonus or maximum health with the full bonus', () => {
		for (let plannedHits = 5; plannedHits <= 70; plannedHits++) {
			const bossHealth = calculateBossHealth(plannedHits);
			for (const [health, damage] of [
				[calculateHealth(10, 5, 'cleric'), 100],
				[calculateHealth(40, 5, 'brawler'), 125]
			]) {
				const hitsLeft = plannedHits - calculateBossHearts(plannedHits, health, 5);
				expect(hitsLeft, `plan size ${plannedHits}, damage ${damage}`).toBeLessThan(
					Math.ceil(bossHealth / damage)
				);
			}
		}
	});

	it('builds privacy-safe analytics event payloads', () => {
		expect(
			buildBossFightStartedEvent({
				bossKey: 'ironhorn',
				plannedHits: 12,
				storySource: 'fallback'
			})
		).toEqual({
			event: 'boss_fight_started',
			properties: {
				boss_key: 'ironhorn',
				planned_hits: 12,
				story_source: 'fallback'
			}
		});
		expect(
			buildBossFightEndedEvent({
				bossKey: 'ironhorn',
				result: 'won',
				plannedHits: 12,
				actualHits: 9,
				storySource: 'ai',
				skillUses: 0
			})
		).toEqual({
			event: 'boss_fight_ended',
			properties: {
				boss_key: 'ironhorn',
				result: 'won',
				planned_hits: 12,
				actual_hits: 9,
				story_source: 'ai',
				skill_uses: 0
			}
		});
	});
});
