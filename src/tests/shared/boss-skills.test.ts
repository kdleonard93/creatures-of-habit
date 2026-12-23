import { describe, expect, it } from 'vitest';
import {
	buildBossSkillUsedEvent,
	buildBossSkillView,
	calculateBossEmpoweredDamage,
	calculateBossHealth,
	calculateBossSkillChargeCost,
	calculateBossSkillChargesAvailable,
	calculateBossSkillChargesEarned,
	calculateBossSkillEffect
} from '$lib/shared/boss';
import { classSkills, describeClassSkill } from '$lib/data/classSkills';
import { CreatureClass, type CreatureClassType } from '$lib/types';

const ALL_CLASSES = Object.values(CreatureClass);

const BASE_INPUT = {
	plannedHits: 20,
	bossHealth: 491,
	bossHealthMax: 1400,
	hearts: 6,
	heartsMax: 10,
	todayHits: { actual: 0, planned: 0 },
	currentDamage: 100
};

function effect(classType: CreatureClassType, overrides: Partial<typeof BASE_INPUT> = {}) {
	return calculateBossSkillEffect({ ...BASE_INPUT, classType, ...overrides });
}

describe('class boss skills', () => {
	it('gives every class a skill with the standard charge rules except the Engineer', () => {
		expect(Object.keys(classSkills).sort()).toEqual([...ALL_CLASSES].sort());
		for (const classType of ALL_CLASSES) {
			const skill = classSkills[classType];
			expect(skill.key.trim().length).toBeGreaterThan(0);
			expect(skill.name.trim().length).toBeGreaterThan(0);
			expect(describeClassSkill(skill).trim().length).toBeGreaterThan(0);
			if (classType === 'engineer') {
				expect(skill.chargePercent).toBe(20);
				expect(skill.maxUses).toBe(3);
			} else {
				expect(skill.chargePercent).toBe(25);
				expect(skill.maxUses).toBe(2);
			}
		}
	});

	it('calculates each skill exact effect and every condition threshold', () => {
		expect(effect('warrior')).toMatchObject({
			conditionMet: false,
			restorePercent: 3,
			restoreMisses: 1,
			strikePercent: 3,
			strikeDamage: 60,
			empowerHits: 0
		});
		expect(effect('warrior', { bossHealth: 490 })).toMatchObject({
			conditionMet: true,
			restorePercent: 3,
			restoreMisses: 1,
			strikePercent: 5,
			strikeDamage: 100
		});
		expect(effect('warrior', { bossHealth: 491 }).conditionMet).toBe(false);

		expect(effect('brawler', { hearts: 5, heartsMax: 10 })).toMatchObject({
			conditionMet: true,
			restorePercent: 3,
			restoreMisses: 1,
			strikePercent: 5,
			strikeDamage: 100
		});
		expect(effect('brawler', { hearts: 6, heartsMax: 10 })).toMatchObject({
			conditionMet: false,
			restorePercent: 3,
			restoreMisses: 1,
			strikePercent: 3,
			strikeDamage: 60
		});
		expect(effect('brawler', { hearts: 4, heartsMax: 9 })).toMatchObject({
			conditionMet: true,
			restoreMisses: 1
		});
		expect(effect('brawler', { hearts: 5, heartsMax: 9 }).conditionMet).toBe(false);

		expect(effect('wizard', { plannedHits: 20 })).toMatchObject({
			conditionMet: false,
			restoreMisses: 1,
			strikePercent: null,
			strikeDamage: 0,
			empowerPercent: 50,
			empowerHits: 2
		});
		expect(effect('wizard', { plannedHits: 10 }).empowerHits).toBe(1);
		expect(effect('wizard', { plannedHits: 11 }).empowerHits).toBe(2);

		expect(effect('cleric')).toMatchObject({
			conditionMet: false,
			restorePercent: 6,
			restoreMisses: 2,
			strikePercent: 4,
			strikeDamage: 80
		});
		expect(effect('cleric', { currentDamage: 111 }).strikeDamage).toBe(88);

		expect(effect('assassin', { todayHits: { actual: 5, planned: 5 } })).toMatchObject({
			conditionMet: true,
			restorePercent: 3,
			restoreMisses: 1,
			strikePercent: 5,
			strikeDamage: 100
		});
		expect(effect('assassin', { todayHits: { actual: 4, planned: 5 } })).toMatchObject({
			conditionMet: false,
			restorePercent: 3,
			restoreMisses: 1,
			strikePercent: 3,
			strikeDamage: 60
		});
		expect(effect('assassin', { todayHits: { actual: 0, planned: 0 } }).conditionMet).toBe(false);
		expect(effect('assassin', { todayHits: { actual: 1, planned: 0 } }).conditionMet).toBe(false);

		expect(effect('archer', { bossHealth: 701 })).toMatchObject({
			conditionMet: true,
			restorePercent: 3,
			restoreMisses: 1,
			strikePercent: 5,
			strikeDamage: 100
		});
		expect(effect('archer', { bossHealth: 700 })).toMatchObject({
			conditionMet: false,
			restorePercent: 3,
			restoreMisses: 1,
			strikePercent: 3,
			strikeDamage: 60
		});

		expect(effect('alchemist', { hearts: 6, heartsMax: 10 })).toMatchObject({
			conditionMet: false,
			restorePercent: 3,
			restoreMisses: 1,
			strikePercent: 5,
			strikeDamage: 100
		});
		expect(effect('alchemist', { hearts: 5, heartsMax: 10 })).toMatchObject({
			conditionMet: true,
			restorePercent: 6,
			restoreMisses: 2,
			strikePercent: 3,
			strikeDamage: 60
		});
		expect(effect('alchemist', { hearts: 4, heartsMax: 9 }).conditionMet).toBe(true);
		expect(effect('alchemist', { hearts: 5, heartsMax: 9 }).conditionMet).toBe(false);

		expect(effect('engineer')).toMatchObject({
			conditionMet: false,
			restorePercent: 3,
			restoreMisses: 1,
			strikePercent: 3,
			strikeDamage: 60
		});
	});

	it('restores by plan size and distinguishes 3% from 6% after rounding', () => {
		for (const classType of ['warrior', 'brawler', 'wizard', 'assassin', 'archer', 'engineer'] as const) {
			expect(effect(classType, { plannedHits: 34 }).restoreMisses, classType).toBe(2);
		}
		expect(effect('cleric', { plannedHits: 34 }).restoreMisses).toBe(3);
		expect(effect('alchemist', { plannedHits: 34, hearts: 6 }).restoreMisses).toBe(2);
		expect(effect('alchemist', { plannedHits: 34, hearts: 5 }).restoreMisses).toBe(3);
	});

	it('rounds empowered hit damage down', () => {
		expect(calculateBossEmpoweredDamage(100)).toBe(150);
		expect(calculateBossEmpoweredDamage(101)).toBe(151);
		expect(calculateBossEmpoweredDamage(103)).toBe(154);
		expect(calculateBossEmpoweredDamage(125)).toBe(187);
	});

	it('calculates charge cost, saved charges, and max uses for every plan size from 5 to 70', () => {
		for (let planned = 5; planned <= 70; planned++) {
			for (const [classType, percent, maxUses] of [
				['warrior', 25, 2],
				['engineer', 20, 3]
			] as const) {
				const cost = Math.max(2, Math.ceil((planned * percent) / 100));
				expect(calculateBossSkillChargeCost(planned, classType), `${classType} plan ${planned}`).toBe(cost);
				const maxLanded = maxUses * cost;
				for (let landed = 0; landed <= maxLanded + cost; landed++) {
					const earned = Math.min(maxUses, Math.floor(landed / cost));
					expect(
						calculateBossSkillChargesEarned(landed, planned, classType),
						`${classType} plan ${planned} landed ${landed}`
					).toBe(earned);
					for (let uses = 0; uses <= maxUses; uses++) {
						expect(
							calculateBossSkillChargesAvailable(landed, planned, uses, classType),
							`${classType} plan ${planned} landed ${landed} uses ${uses}`
						).toBe(Math.max(0, earned - uses));
					}
				}
				expect(calculateBossSkillChargesAvailable(maxLanded, planned, 0, classType)).toBe(maxUses);
				expect(calculateBossSkillChargesAvailable(maxLanded, planned, 1, classType)).toBe(maxUses - 1);
				expect(calculateBossSkillChargesAvailable(maxLanded + cost, planned, maxUses, classType)).toBe(0);
			}
		}
	});

	it('proves no class can win with fewer than 50% of planned hits landed for bonuses 0 to 25', () => {
		for (let planned = 10; planned <= 70; planned++) {
			const bossHealth = calculateBossHealth(planned);
			const maxLanded = Math.ceil(planned / 2) - 1;
			for (let bonus = 0; bonus <= 25; bonus++) {
				const damage = 100 + bonus;
				for (const classType of ALL_CLASSES) {
					const earned = calculateBossSkillChargesEarned(maxLanded, planned, classType);
					const states = [
						{
							bossHealth,
							bossHealthMax: bossHealth,
							hearts: 10,
							heartsMax: 10,
							todayHits: { actual: 0, planned: 0 }
						},
						{
							bossHealth: 1,
							bossHealthMax: bossHealth,
							hearts: 1,
							heartsMax: 10,
							todayHits: { actual: 1, planned: 1 }
						}
					];
					const effects = states.map((state) =>
						calculateBossSkillEffect({
							classType,
							plannedHits: planned,
							currentDamage: damage,
							...state
						})
					);
					const maxStrike = Math.max(...effects.map((item) => item.strikeDamage));
					const empowerHits = effects[0].empowerHits;
					const totalDamage =
						empowerHits > 0
							? maxLanded * damage +
								Math.min(maxLanded, earned * empowerHits) *
									(calculateBossEmpoweredDamage(damage) - damage)
							: maxLanded * damage + earned * maxStrike;
					expect(
						totalDamage,
						`${classType} planned ${planned} bonus ${bonus}`
					).toBeLessThan(bossHealth);
				}
			}
		}
	});

	it('builds the card skill view with charge progress, uses, reasons, and health or misses text', () => {
		const ready = buildBossSkillView({
			classType: 'warrior',
			plannedHits: 20,
			bossHealth: 491,
			bossHealthMax: 1400,
			hearts: 6,
			heartsMax: 10,
			playerHealthMax: 20,
			landedHits: 5,
			skillUses: 0,
			todayHits: { actual: 0, planned: 0 },
			currentDamage: 100
		});
		expect(ready.description).toContain(
			'Restore 3% of planned hits as whole misses (rounded up), converted to health.'
		);
		expect(ready).toMatchObject({
			key: 'finishing_blow',
			name: 'Finishing Blow',
			effectText: 'Restore 2 health. Strike for 60 damage.',
			chargeCost: 5,
			chargeHits: 0,
			chargesAvailable: 1,
			uses: 0,
			usesLeft: 2,
			canUse: true,
			disabledReason: null
		});

		const notCharged = buildBossSkillView({
			classType: 'warrior',
			plannedHits: 20,
			bossHealth: 491,
			bossHealthMax: 1400,
			hearts: 6,
			heartsMax: 10,
			playerHealthMax: 20,
			landedHits: 3,
			skillUses: 0,
			todayHits: { actual: 0, planned: 0 },
			currentDamage: 100
		});
		expect(notCharged).toMatchObject({
			chargeHits: 3,
			chargesAvailable: 0,
			canUse: false,
			disabledReason: 'Not charged yet. Land 2 more planned hits.'
		});

		const spent = buildBossSkillView({
			classType: 'engineer',
			plannedHits: 20,
			bossHealth: 1400,
			bossHealthMax: 1400,
			hearts: 6,
			heartsMax: 10,
			playerHealthMax: 20,
			landedHits: 12,
			skillUses: 3,
			todayHits: { actual: 0, planned: 0 },
			currentDamage: 100
		});
		expect(spent).toMatchObject({
			usesLeft: 0,
			canUse: false,
			disabledReason: 'No uses left this fight.'
		});

		const legacy = buildBossSkillView({
			classType: 'warrior',
			plannedHits: 20,
			bossHealth: 491,
			bossHealthMax: 1400,
			hearts: 6,
			heartsMax: 10,
			playerHealthMax: 0,
			landedHits: 3,
			skillUses: 0,
			todayHits: { actual: 0, planned: 0 },
			currentDamage: 100
		});
		expect(legacy.effectText).toBe('Restore 1 miss. Strike for 60 damage.');
		expect(legacy.description).toContain(
			'Restore 3% of planned hits as whole misses (rounded up).'
		);
		expect(legacy.description).not.toContain('converted to health');
	});

	it('builds a privacy-safe boss_skill_used analytics payload', () => {
		expect(
			buildBossSkillUsedEvent({
				creatureClass: 'warrior',
				skillKey: 'finishing_blow',
				useNumber: 1,
				bonusConditionMet: true,
				won: false
			})
		).toEqual({
			event: 'boss_skill_used',
			properties: {
				class: 'warrior',
				skill: 'finishing_blow',
				use_number: 1,
				bonus_condition_met: true,
				won: false
			}
		});
	});
});
