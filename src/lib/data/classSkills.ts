import type { CreatureClassType } from '$lib/types';

export type ClassSkillKey =
	| 'finishing_blow'
	| 'counterblow'
	| 'overcharge'
	| 'radiant_mercy'
	| 'perfect_cut'
	| 'opening_shot'
	| 'unstable_elixir'
	| 'auto_turret';

export type ClassSkillCondition =
	| { type: 'boss_health_at_or_below'; percent: number }
	| { type: 'boss_health_above'; percent: number }
	| { type: 'misses_at_or_below_half' }
	| { type: 'today_perfect' };

export interface ClassSkillBonus {
	condition: ClassSkillCondition;
	restorePercent?: number;
	strikePercent?: number;
}

export interface ClassSkillDefinition {
	key: ClassSkillKey;
	name: string;
	chargePercent: number;
	maxUses: number;
	restorePercent: number;
	strikePercent: number | null;
	bonus: ClassSkillBonus | null;
	empower: { percent: number; hitsDivisor: number } | null;
}

const STANDARD_CHARGE_PERCENT = 25;
const STANDARD_MAX_USES = 2;
const ENGINEER_CHARGE_PERCENT = 20;
const ENGINEER_MAX_USES = 3;
const EMPOWER = { percent: 50, hitsDivisor: 10 } as const;
const HALF_MISSES: ClassSkillCondition = { type: 'misses_at_or_below_half' };

export const classSkills: Record<CreatureClassType, ClassSkillDefinition> = {
	warrior: {
		key: 'finishing_blow',
		name: 'Finishing Blow',
		chargePercent: STANDARD_CHARGE_PERCENT,
		maxUses: STANDARD_MAX_USES,
		restorePercent: 3,
		strikePercent: 3,
		bonus: {
			condition: { type: 'boss_health_at_or_below', percent: 35 },
			strikePercent: 5
		},
		empower: null
	},
	brawler: {
		key: 'counterblow',
		name: 'Counterblow',
		chargePercent: STANDARD_CHARGE_PERCENT,
		maxUses: STANDARD_MAX_USES,
		restorePercent: 3,
		strikePercent: 3,
		bonus: { condition: HALF_MISSES, strikePercent: 5 },
		empower: null
	},
	wizard: {
		key: 'overcharge',
		name: 'Overcharge',
		chargePercent: STANDARD_CHARGE_PERCENT,
		maxUses: STANDARD_MAX_USES,
		restorePercent: 3,
		strikePercent: null,
		bonus: null,
		empower: EMPOWER
	},
	cleric: {
		key: 'radiant_mercy',
		name: 'Radiant Mercy',
		chargePercent: STANDARD_CHARGE_PERCENT,
		maxUses: STANDARD_MAX_USES,
		restorePercent: 6,
		strikePercent: 4,
		bonus: null,
		empower: null
	},
	assassin: {
		key: 'perfect_cut',
		name: 'Perfect Cut',
		chargePercent: STANDARD_CHARGE_PERCENT,
		maxUses: STANDARD_MAX_USES,
		restorePercent: 3,
		strikePercent: 3,
		bonus: { condition: { type: 'today_perfect' }, strikePercent: 5 },
		empower: null
	},
	archer: {
		key: 'opening_shot',
		name: 'Opening Shot',
		chargePercent: STANDARD_CHARGE_PERCENT,
		maxUses: STANDARD_MAX_USES,
		restorePercent: 3,
		strikePercent: 3,
		bonus: {
			condition: { type: 'boss_health_above', percent: 50 },
			strikePercent: 5
		},
		empower: null
	},
	alchemist: {
		key: 'unstable_elixir',
		name: 'Unstable Elixir',
		chargePercent: STANDARD_CHARGE_PERCENT,
		maxUses: STANDARD_MAX_USES,
		restorePercent: 3,
		strikePercent: 5,
		bonus: { condition: HALF_MISSES, restorePercent: 6, strikePercent: 3 },
		empower: null
	},
	engineer: {
		key: 'auto_turret',
		name: 'Auto Turret',
		chargePercent: ENGINEER_CHARGE_PERCENT,
		maxUses: ENGINEER_MAX_USES,
		restorePercent: 3,
		strikePercent: 3,
		bonus: null,
		empower: null
	}
};

export const BOSS_SKILL_EMPOWER_PERCENT = EMPOWER.percent;

export function getClassSkill(classType: CreatureClassType): ClassSkillDefinition {
	return classSkills[classType] ?? classSkills.warrior;
}

function describeCondition(condition: ClassSkillCondition): string {
	switch (condition.type) {
		case 'boss_health_at_or_below':
			return `when the boss is at or below ${condition.percent}% health`;
		case 'boss_health_above':
			return `while the boss is above ${condition.percent}% health`;
		case 'misses_at_or_below_half':
			return 'when half or fewer of your misses are left';
		case 'today_perfect':
			return "when all of today's planned hits have landed";
	}
}

/** Generates skill text from the same fields the combat math uses. */
export function describeClassSkill(
	skill: ClassSkillDefinition,
	options: { useMisses?: boolean } = {}
): string {
	const conversion = options.useMisses ? '' : ', converted to health';
	const restore = (percent: number, capitalize = true) => {
		const text = `restore ${percent}% of planned hits as whole misses (rounded up)${conversion}`;
		return capitalize ? `${text[0].toUpperCase()}${text.slice(1)}` : text;
	};
	const strike = (percent: number) => `Strike for ${percent}% of the fight's planned-hit damage`;
	if (skill.bonus?.restorePercent !== undefined && skill.bonus.strikePercent !== undefined) {
		const condition = describeCondition(skill.bonus.condition).replace(/^when /, '');
		return `${restore(skill.restorePercent)} and ${strike(skill.strikePercent ?? 0).replace(/^Strike/, 'strike')}. If ${condition}, ${restore(skill.bonus.restorePercent, false)} and strike for ${skill.bonus.strikePercent}% of the fight's planned-hit damage instead.`;
	}
	const parts = [`${restore(skill.restorePercent)}.`];
	const bonus = skill.bonus;
	if (skill.strikePercent !== null) {
		parts.push(
			bonus?.strikePercent === undefined
				? `${strike(skill.strikePercent)}.`
				: `${strike(skill.strikePercent)}, or ${bonus.strikePercent}% ${describeCondition(bonus.condition)}.`
		);
	}
	if (skill.empower) {
		parts.push(
			`Empower your next hits (one per ${skill.empower.hitsDivisor} planned hits, rounded up) to deal ${skill.empower.percent}% more damage.`
		);
	}
	if (skill.key === 'auto_turret') {
		parts.push(`Charges faster (${skill.chargePercent}% per charge) and has ${skill.maxUses} uses.`);
	}
	return parts.join(' ');
}
