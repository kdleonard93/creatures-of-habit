import { invalidateAll } from '$app/navigation';
import { toast } from 'svelte-sonner';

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
			newLevel: number;
			previousLevel: number;
		};

		const rewardMessage =
			typeof result.goldEarned === 'number' && result.goldEarned > 0
				? `Gained ${result.experienceEarned} XP and ${result.goldEarned} Gold!`
				: `Gained ${result.experienceEarned} XP!`;
		toast.success(rewardMessage);
		if (result.newLevel > result.previousLevel) {
			toast.success(`Level up! Now level ${result.newLevel}`);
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
