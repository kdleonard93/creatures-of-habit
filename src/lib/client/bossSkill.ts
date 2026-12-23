import type { BossSkillUseResult } from '$lib/shared/boss';

/** Builds the toast text for a boss skill use from the server result. */
export function describeBossSkillResult(result: BossSkillUseResult): string {
	const parts: string[] = [];
	if (result.healthRestored > 0) {
		parts.push(`restored ${result.healthRestored} health`);
	} else if (result.missesRestored > 0) {
		const misses = result.missesRestored;
		parts.push(`restored ${misses} ${misses === 1 ? 'miss' : 'misses'}`);
	}
	if (result.damage > 0) parts.push(`dealt ${result.damage} damage`);
	if (result.empoweredHitsAdded > 0) {
		const hits = result.empoweredHitsAdded;
		parts.push(`empowered your next ${hits} ${hits === 1 ? 'hit' : 'hits'}`);
	}
	const effect =
		parts.length > 0 ? `${result.skillName} ${parts.join(' and ')}!` : `${result.skillName} used!`;
	if (result.result === 'won') {
		const rewards = result.rewards;
		const payout = rewards ? `+${rewards.xp} XP and +${rewards.gold} Gold.` : '';
		return `${effect} ${result.encounter.bossName} is defeated! ${payout}`.trim();
	}
	return `${effect} ${result.remainingHealth} boss health left.`;
}
