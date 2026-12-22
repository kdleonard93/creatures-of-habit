import { describe, it, expect } from 'vitest';
import {
	buildEquipmentEquippedEvent,
	buildEquipmentPurchasedEvent,
	buildGoldEarnedEvent,
	calculateHabitGold,
	calculateQuestGold,
	canPurchaseEquipment,
	formatGold,
	isEquipmentEligibleForClass
} from '$lib/shared/economy';
import { equipmentDefinitions } from '$lib/data/equipment';
import { CreatureClass } from '$lib/types';

describe('shared Gold economy & equipment helpers', () => {
	describe('calculateHabitGold', () => {
		it('computes base gold per difficulty at 0 streak', () => {
			expect(calculateHabitGold('easy', 0)).toBe(5);
			expect(calculateHabitGold('medium', 0)).toBe(10);
			expect(calculateHabitGold('hard', 0)).toBe(20);
		});

		it('applies +5% per streak step and caps at +50% (10+ streak)', () => {
			expect(calculateHabitGold('hard', 4)).toBe(24); // 20 * 1.2
			expect(calculateHabitGold('hard', 10)).toBe(30); // 20 * 1.5
			expect(calculateHabitGold('hard', 25)).toBe(30); // capped
			expect(calculateHabitGold('medium', 10)).toBe(15); // 10 * 1.5
			expect(calculateHabitGold('easy', 10)).toBe(7); // floor(5 * 1.5)
		});

		it('handles negative or non-finite streak safely', () => {
			expect(calculateHabitGold('medium', -5)).toBe(10);
			expect(calculateHabitGold('medium', Number.NaN)).toBe(10);
		});
	});

	describe('calculateQuestGold', () => {
		it('awards base 15 Gold for completing a quest below 3 correct', () => {
			expect(calculateQuestGold(0, 0, 5)).toBe(15);
			expect(calculateQuestGold(2, 4, 5)).toBe(15);
		});

		it('awards +25 Gold bonus when 3 or more answers are correct', () => {
			expect(calculateQuestGold(3, 2, 5)).toBe(40);
			expect(calculateQuestGold(5, 4, 5)).toBe(40);
		});

		it('awards an additional +15 Gold when all stat checks pass', () => {
			expect(calculateQuestGold(3, 5, 5)).toBe(55);
			expect(calculateQuestGold(1, 5, 5)).toBe(30);
		});
	});

	describe('eligibility & purchase checks', () => {
		it('enforces classRestrictions and allows unrestricted items for all classes', () => {
			const warriorSword = equipmentDefinitions['uncommon-steel-blade'];
			const charm = equipmentDefinitions['common-vitality-charm'];

			expect(isEquipmentEligibleForClass(warriorSword, CreatureClass.WARRIOR)).toBe(true);
			expect(isEquipmentEligibleForClass(warriorSword, CreatureClass.WIZARD)).toBe(false);
			expect(isEquipmentEligibleForClass(charm, CreatureClass.WIZARD)).toBe(true);
			expect(isEquipmentEligibleForClass(charm, CreatureClass.ENGINEER)).toBe(true);
		});

		it('reports ALREADY_OWNED, CLASS_RESTRICTED, INSUFFICIENT_GOLD, and ok', () => {
			const item = equipmentDefinitions['uncommon-steel-blade'];

			expect(
				canPurchaseEquipment({
					item,
					creatureClass: CreatureClass.WARRIOR,
					gold: 500,
					ownedItemIds: new Set([item.id])
				})
			).toMatchObject({ ok: false, reason: 'ALREADY_OWNED' });

			expect(
				canPurchaseEquipment({
					item,
					creatureClass: CreatureClass.WIZARD,
					gold: 500,
					ownedItemIds: new Set()
				})
			).toMatchObject({ ok: false, reason: 'CLASS_RESTRICTED' });

			expect(
				canPurchaseEquipment({
					item,
					creatureClass: CreatureClass.WARRIOR,
					gold: item.price - 1,
					ownedItemIds: new Set()
				})
			).toMatchObject({ ok: false, reason: 'INSUFFICIENT_GOLD' });

			expect(
				canPurchaseEquipment({
					item,
					creatureClass: CreatureClass.WARRIOR,
					gold: item.price,
					ownedItemIds: new Set()
				})
			).toEqual({ ok: true });
		});

		it('formats Gold cleanly', () => {
			expect(formatGold(0)).toBe('0');
			expect(formatGold(1250)).toBe('1,250');
			expect(formatGold(-50)).toBe('0');
		});
	});

	describe('PostHog analytics event builders (zero PII)', () => {
		it('builds well-shaped gold_earned, equipment_purchased, and equipment_equipped payloads', () => {
			const earned = buildGoldEarnedEvent({
				source: 'habit',
				amount: 20,
				totalGold: 120,
				difficulty: 'hard',
				habitId: 'h-1'
			});
			expect(earned).toEqual({
				event: 'gold_earned',
				properties: {
					source: 'habit',
					amount: 20,
					total_gold: 120,
					difficulty: 'hard',
					habit_id: 'h-1'
				}
			});

			const bought = buildEquipmentPurchasedEvent({
				itemId: 'uncommon-steel-blade',
				slot: 'weapon',
				tier: 'uncommon',
				price: 115,
				remainingGold: 5,
				autoEquipped: true
			});
			expect(bought).toEqual({
				event: 'equipment_purchased',
				properties: {
					item_id: 'uncommon-steel-blade',
					slot: 'weapon',
					tier: 'uncommon',
					price: 115,
					remaining_gold: 5,
					auto_equipped: true
				}
			});

			const equipped = buildEquipmentEquippedEvent({
				itemId: 'uncommon-steel-blade',
				slot: 'weapon',
				tier: 'uncommon',
				action: 'equip'
			});
			expect(equipped).toEqual({
				event: 'equipment_equipped',
				properties: {
					item_id: 'uncommon-steel-blade',
					slot: 'weapon',
					tier: 'uncommon',
					action: 'equip'
				}
			});

			for (const payload of [earned, bought, equipped]) {
				for (const forbidden of ['email', 'username', 'password', 'token', 'name']) {
					expect(payload.properties).not.toHaveProperty(forbidden);
				}
			}
		});
	});
});
