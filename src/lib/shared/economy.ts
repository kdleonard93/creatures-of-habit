import type {
	CreatureClassType,
	Equipment,
	EquipmentSlot,
	EquipmentTier,
	HabitDifficulty
} from '$lib/types';

/** Shared Gold economy and equipment shop rules for server and client. */

export const EQUIPMENT_SLOTS: readonly EquipmentSlot[] = ['weapon', 'armor', 'accessory'] as const;

export const EQUIPMENT_TIERS: readonly EquipmentTier[] = [
	'common',
	'uncommon',
	'rare',
	'epic'
] as const;

export const HABIT_BASE_GOLD: Record<HabitDifficulty, number> = {
	easy: 5,
	medium: 10,
	hard: 20
};

export const QUEST_BASE_GOLD = 15;
export const QUEST_SUCCESS_BONUS_GOLD = 25;
export const QUEST_PERFECT_STATS_BONUS_GOLD = 15;

export const MAX_STREAK_GOLD_MULTIPLIER = 1.5;
export const STREAK_GOLD_STEP = 0.05;

/**
 * Gold awarded for completing a scheduled habit occurrence.
 * Uses the same capped streak bonus curve as XP (+5% per prior streak step, up to +50%).
 */
export function calculateHabitGold(difficulty: HabitDifficulty, streak: number): number {
	const base = HABIT_BASE_GOLD[difficulty] ?? HABIT_BASE_GOLD.medium;
	const safeStreak = Number.isFinite(streak) ? Math.max(0, Math.floor(streak)) : 0;
	const multiplier = Math.min(1 + safeStreak * STREAK_GOLD_STEP, MAX_STREAK_GOLD_MULTIPLIER);
	return Math.floor(base * multiplier);
}

/**
 * Gold awarded upon completing a daily quest.
 * Base 15 Gold for finishing, +25 Gold for 3+ correct choices, +15 Gold for passing all stat checks.
 */
export function calculateQuestGold(
	correctAnswers: number,
	statChecksPassed: number,
	totalQuestions = 5
): number {
	let gold = QUEST_BASE_GOLD;
	if (correctAnswers >= 3) {
		gold += QUEST_SUCCESS_BONUS_GOLD;
	}
	if (totalQuestions > 0 && statChecksPassed >= totalQuestions) {
		gold += QUEST_PERFECT_STATS_BONUS_GOLD;
	}
	return gold;
}

/** Returns true when the given creature class is allowed to buy and equip an item. */
export function isEquipmentEligibleForClass(
	item: Pick<Equipment, 'classRestrictions'>,
	creatureClass: CreatureClassType
): boolean {
	if (!item.classRestrictions || item.classRestrictions.length === 0) {
		return true;
	}
	return item.classRestrictions.includes(creatureClass);
}

export type PurchaseCheckResult =
	| { ok: true }
	| {
			ok: false;
			reason: 'ALREADY_OWNED' | 'CLASS_RESTRICTED' | 'INSUFFICIENT_GOLD';
			message: string;
	  };

/** Shared purchase validation used by both the server transaction and shop UI. */
export function canPurchaseEquipment(params: {
	item: Equipment;
	creatureClass: CreatureClassType;
	gold: number;
	ownedItemIds: ReadonlySet<string>;
}): PurchaseCheckResult {
	const { item, creatureClass, gold, ownedItemIds } = params;

	if (ownedItemIds.has(item.id)) {
		return {
			ok: false,
			reason: 'ALREADY_OWNED',
			message: 'You already own this item'
		};
	}

	if (!isEquipmentEligibleForClass(item, creatureClass)) {
		return {
			ok: false,
			reason: 'CLASS_RESTRICTED',
			message: `Your class cannot equip ${item.name}`
		};
	}

	if (gold < item.price) {
		return {
			ok: false,
			reason: 'INSUFFICIENT_GOLD',
			message: `Not enough gold (need ${item.price}, have ${gold})`
		};
	}

	return { ok: true };
}

export function formatGold(amount: number): string {
	const safe = Number.isFinite(amount) ? Math.max(0, Math.floor(amount)) : 0;
	return safe.toLocaleString('en-US');
}

export function getTierSortOrder(tier: EquipmentTier): number {
	return EQUIPMENT_TIERS.indexOf(tier);
}

/** Pure builder for PostHog `gold_earned` event properties (zero PII). */
export function buildGoldEarnedEvent(params: {
	source: 'habit' | 'quest';
	amount: number;
	totalGold: number;
	difficulty?: HabitDifficulty;
	habitId?: string;
	questId?: string;
}): { event: 'gold_earned'; properties: Record<string, unknown> } {
	return {
		event: 'gold_earned',
		properties: {
			source: params.source,
			amount: params.amount,
			total_gold: params.totalGold,
			...(params.difficulty ? { difficulty: params.difficulty } : {}),
			...(params.habitId ? { habit_id: params.habitId } : {}),
			...(params.questId ? { quest_id: params.questId } : {})
		}
	};
}

/** Pure builder for PostHog `equipment_purchased` event properties (zero PII). */
export function buildEquipmentPurchasedEvent(params: {
	itemId: string;
	slot: EquipmentSlot;
	tier: EquipmentTier;
	price: number;
	remainingGold: number;
	autoEquipped: boolean;
}): { event: 'equipment_purchased'; properties: Record<string, unknown> } {
	return {
		event: 'equipment_purchased',
		properties: {
			item_id: params.itemId,
			slot: params.slot,
			tier: params.tier,
			price: params.price,
			remaining_gold: params.remainingGold,
			auto_equipped: params.autoEquipped
		}
	};
}

/** Pure builder for PostHog `equipment_equipped` event properties (zero PII). */
export function buildEquipmentEquippedEvent(params: {
	itemId: string;
	slot: EquipmentSlot;
	tier: EquipmentTier;
	action: 'equip' | 'unequip';
}): { event: 'equipment_equipped'; properties: Record<string, unknown> } {
	return {
		event: 'equipment_equipped',
		properties: {
			item_id: params.itemId,
			slot: params.slot,
			tier: params.tier,
			action: params.action
		}
	};
}
