<script lang="ts">
	import HabitCard from '$lib/components/habits/HabitCard.svelte';
	import type { PageData } from './$types';
	import { goto, invalidateAll } from '$app/navigation';
	import { Button } from '$lib/components/ui/button';
	import { CirclePlus, FolderCheck } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';

	export let data: PageData;

	function navigateToNewHabit() {
		goto('/habits/new');
	}

	async function deleteHabit(habitId: string, habitTitle: string) {
		if (!confirm('Are you sure you want to delete this habit?')) return;

		try {
			const response = await fetch(`/api/habits/${habitId}`, {
				method: 'DELETE'
			});

			if (!response.ok) {
				throw new Error('Failed to delete habit');
			}

			toast.success(`${habitTitle} deleted successfully`, { duration: 10000 });
			await invalidateAll();
		} catch (error) {
			toast.error(`Error deleting habit: ${error}`);
		}
	}

	async function completeHabit(habitId: string) {
		try {
			const response = await fetch(`/api/habits/${habitId}/complete`, {
				method: 'POST'
			});

			if (!response.ok) {
				let message = 'Failed to complete habit';
				try {
					const errorData = await response.json();
					if (errorData && typeof errorData.error === 'string') {
						message = errorData.error;
					}
				} catch {
					// Keep default message when response is not JSON.
				}
				throw new Error(message);
			}

			const result = await response.json();

			toast.success(`Gained ${result.experienceEarned} XP!`);
			if (result.newLevel > result.previousLevel) {
				toast.success(`Level up! Now level ${result.newLevel}`);
			}

			await invalidateAll();
		} catch (error) {
			console.error('Error completing habit:', error);
			toast.error(error instanceof Error ? error.message : 'Failed to complete habit');
		}
	}

	function editHabit(habitId: string) {
		goto(`/habits/${habitId}/edit`);
	}
</script>

<div class="space-y-6">
	<div class="flex flex-col items-start justify-between gap-4 border-b border-border/70 pb-6 sm:flex-row sm:items-end">
		<div class="space-y-1">
			<h1 class="font-display text-3xl font-bold tracking-tight text-foreground">Your Habits</h1>
			<p class="text-sm text-muted-foreground">
				Manage your active routines, set daily reminders, and earn XP on completion.
			</p>
		</div>
		<div class="flex w-full flex-wrap items-center gap-2.5 sm:w-auto">
			<Button
				variant="outline"
				size="sm"
				class="flex flex-1 items-center justify-center gap-2 sm:flex-initial"
				onclick={() => goto('/habits/deleted')}
			>
				<FolderCheck class="h-4 w-4" />
				Deleted Habits
			</Button>
			<Button
				variant="default"
				size="sm"
				onclick={navigateToNewHabit}
				class="flex flex-1 items-center justify-center gap-2 sm:flex-initial"
			>
				<CirclePlus class="h-4 w-4" />
				Create New Habit
			</Button>
		</div>
	</div>

	{#if data.habits?.length > 0}
		<div class="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
			{#each data.habits as habit (habit.id)}
				<HabitCard
					{habit}
					onEdit={editHabit}
					onDelete={deleteHabit}
					onComplete={completeHabit}
				/>
			{/each}
		</div>
	{:else}
		<div class="rounded-xl border border-dashed border-border bg-card/60 px-6 py-16 text-center shadow-card">
			<p class="font-display text-xl font-semibold text-foreground">No habits created yet</p>
			<p class="mx-auto mt-1.5 max-w-md text-sm text-muted-foreground">
				Start small with one daily habit and watch your creature level up as your streak grows.
			</p>
			<Button onclick={navigateToNewHabit} variant="default" class="mt-6">
				<CirclePlus class="mr-2 h-4 w-4" />
				Create Your First Habit
			</Button>
		</div>
	{/if}
</div>
