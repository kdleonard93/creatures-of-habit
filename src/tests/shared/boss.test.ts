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
	calculateBossRewards,
	getBossWeekEnd,
	getBossWeekStart
} from '$lib/shared/boss';
import type { CreatureStats } from '$lib/types';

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

	it('derives boss health and hearts from total planned hits', () => {
		expect(calculateBossHealth(5)).toBe(350);
		expect(calculateBossHealth(70)).toBe(4900);
		expect(calculateBossHearts(5)).toBe(3);
		expect(calculateBossHearts(6)).toBe(3);
		expect(calculateBossHearts(7)).toBe(4);
		expect(calculateBossHearts(70)).toBe(35);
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

	it('proves for every plan size 5 to 70 that hearts cannot run out while a win is still possible with the full bonus', () => {
		for (let plannedHits = 5; plannedHits <= 70; plannedHits++) {
			const health = calculateBossHealth(plannedHits);
			const hearts = calculateBossHearts(plannedHits);
			const maxHitsWithHeartsGone = plannedHits - hearts;
			const hitsNeededAtFullBonus = Math.ceil(health / (100 + 25));
			expect(
				maxHitsWithHeartsGone,
				`plan size ${plannedHits} can still win after hearts run out`
			).toBeLessThan(hitsNeededAtFullBonus);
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
				storySource: 'ai'
			})
		).toEqual({
			event: 'boss_fight_ended',
			properties: {
				boss_key: 'ironhorn',
				result: 'won',
				planned_hits: 12,
				actual_hits: 9,
				story_source: 'ai'
			}
		});
	});
});
