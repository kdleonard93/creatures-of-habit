import { invalidateAll } from '$app/navigation';
import { toast } from 'svelte-sonner';
import { DAILY_REWARDED_HABIT_LIMIT, formatGold } from '$lib/shared/economy';

export async function extractApiError(response: Response, fallback: string): Promise<string> {
	try {
		const data = (await response.json()) as { error?: unknown; message?: unknown };
		if (typeof data?.error === 'string' && data.error.trim()) {
			return data.error.trim();
		}
		if (typeof data?.message === 'string' && data.message.trim()) {
			return data.message.trim();
		}
	} catch {
		// Non-JSON response body (e.g. proxy error); fall back to caller message.
	}
	return fallback;
}

export async function completeHabitAction(habitId: string): Promise<boolean> {
	try {
		const response = await fetch(`/api/habits/${habitId}/complete`, {
			method: 'POST'
		});

		if (!response.ok) {
			throw new Error(await extractApiError(response, 'Failed to complete habit'));
		}

		const result = (await response.json()) as {
			experienceEarned: number;
			goldEarned?: number;
			rewardLimitReached?: boolean;
			milestoneGoldEarned?: number;
			unlockedMilestones?: Array<{ name: string; days: number; gold: number }>;
			newGold?: number;
			newLevel: number;
			previousLevel: number;
			boss?: {
				bossName?: string;
				damage: number;
				remainingHealth: number;
				result: 'won' | 'lost' | null;
				rewards?: { xp: number; gold: number } | null;
			} | null;
		};

		const rewardMessage = result.rewardLimitReached
			? `Habit completed! Daily limit of ${DAILY_REWARDED_HABIT_LIMIT} rewarded habits has been reached.`
			: typeof result.goldEarned === 'number' && result.goldEarned > 0
				? `Gained ${result.experienceEarned} XP and ${result.goldEarned} Gold!`
				: `Gained ${result.experienceEarned} XP!`;
		toast.success(rewardMessage);
		if (result.newLevel > result.previousLevel) {
			toast.success(`Level up! Now level ${result.newLevel}`);
		}
		if (result.unlockedMilestones && result.unlockedMilestones.length > 0) {
			const milestoneGold =
				result.milestoneGoldEarned ??
				result.unlockedMilestones.reduce((sum, milestone) => sum + milestone.gold, 0);
			const labels = result.unlockedMilestones
				.map((milestone) => `${milestone.name} (${milestone.days} active days)`)
				.join(', ');
			toast.success(`Milestone unlocked: ${labels}! +${formatGold(milestoneGold)} Gold`);
		}
		if (result.boss) {
			const { bossName = 'The boss', damage, remainingHealth, result: outcome, rewards } = result.boss;
			if (damage > 0) toast.success(`${bossName} takes ${damage} damage! ${remainingHealth} health left.`);
			if (outcome === 'won') {
				const r = rewards ?? { xp: 150, gold: 100 };
				toast.success(`Victory! ${bossName} is defeated. +${r.xp} XP and +${r.gold} Gold.`);
			} else if (outcome === 'lost') {
				const r = rewards ?? { xp: 50, gold: 25 };
				const line = r.xp > 0 || r.gold > 0 ? `+${r.xp} XP and +${r.gold} Gold.` : 'No rewards this time, but your habits still count.';
				toast.info(`Boss fight ended. ${line}`);
			}
		}

		await invalidateAll();
		return true;
	} catch (error) {
		toast.error(error instanceof Error ? error.message : 'Failed to complete habit');
		return false;
	}
}

export async function archiveHabitAction(habitId: string, habitTitle: string): Promise<boolean> {
	try {
		const response = await fetch(`/api/habits/${habitId}`, {
			method: 'DELETE'
		});

		if (!response.ok) {
			throw new Error(await extractApiError(response, 'Failed to delete habit'));
		}

		toast.success(`${habitTitle} moved to deleted habits`);
		await invalidateAll();
		return true;
	} catch (error) {
		toast.error(`Error deleting habit: ${error instanceof Error ? error.message : error}`);
		return false;
	}
}

/** Save a daily reminder time (`HH:MM`), or pass null to remove it. */
export async function setHabitReminderAction(
	habitId: string,
	time: string | null
): Promise<boolean> {
	try {
		const response = await fetch(`/api/habits/${habitId}/reminder`, {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ time })
		});

		if (!response.ok) {
			throw new Error(await extractApiError(response, 'Failed to update reminder'));
		}

		toast.success(time ? `Reminder set for ${time}` : 'Reminder removed');
		await invalidateAll();
		return true;
	} catch (error) {
		toast.error(error instanceof Error ? error.message : 'Failed to update reminder');
		return false;
	}
}
