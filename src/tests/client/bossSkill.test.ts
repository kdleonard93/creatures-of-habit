import { describe, expect, it } from 'vitest';
import { describeBossSkillResult } from '$lib/client/bossSkill';
import type { BossSkillUseResult } from '$lib/shared/boss';

function result(overrides: Partial<BossSkillUseResult> = {}): BossSkillUseResult {
	return {
		skillName: 'Finishing Blow',
		damage: 15,
		missesRestored: 1,
		healthRestored: 6,
		empoweredHitsAdded: 0,
		remainingHealth: 335,
		result: null,
		rewards: null,
		encounter: { bossName: 'Ironhorn the Minotaur' } as BossSkillUseResult['encounter'],
		...overrides
	};
}

describe('describeBossSkillResult', () => {
	it('describes health restored and damage dealt', () => {
		expect(describeBossSkillResult(result())).toBe(
			'Finishing Blow restored 6 health and dealt 15 damage! 335 boss health left.'
		);
	});

	it('uses misses for legacy fights without tracked health', () => {
		expect(describeBossSkillResult(result({ healthRestored: 0 }))).toBe(
			'Finishing Blow restored 1 miss and dealt 15 damage! 335 boss health left.'
		);
	});

	it('describes empowerment for skills without a strike', () => {
		expect(
			describeBossSkillResult(
				result({
					skillName: 'Overcharge',
					damage: 0,
					empoweredHitsAdded: 2,
					remainingHealth: 350
				})
			)
		).toBe('Overcharge restored 6 health and empowered your next 2 hits! 350 boss health left.');
	});

	it('includes the win and rewards when the skill ends the fight', () => {
		expect(
			describeBossSkillResult(
				result({
					result: 'won',
					remainingHealth: 0,
					rewards: { xp: 150, gold: 100 }
				})
			)
		).toBe(
			'Finishing Blow restored 6 health and dealt 15 damage! Ironhorn the Minotaur is defeated! +150 XP and +100 Gold.'
		);
	});
});
