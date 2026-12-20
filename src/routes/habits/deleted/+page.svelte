<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { Trash2, RotateCcw, ArrowLeft } from '@lucide/svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import type { PageData } from './$types';
	import { toast } from 'svelte-sonner';

	export let data: PageData;

	async function permanentlyDeleteHabit(habitId: string, habitTitle: string) {
		if (
			!confirm(
				`Are you sure you want to permanently delete "${habitTitle}"? This cannot be undone.`
			)
		)
			return;

		try {
			const response = await fetch(`/api/habits/${habitId}/permanent-delete`, {
				method: 'DELETE'
			});

			if (!response.ok) {
				throw new Error('Failed to delete habit');
			}

			toast.success(`${habitTitle} permanently deleted`);
			await invalidateAll();
		} catch (error) {
			toast.error(`Error deleting habit: ${error}`);
		}
	}

	async function restoreHabit(habitId: string, habitTitle: string) {
		try {
			const response = await fetch(`/api/habits/${habitId}`, {
				method: 'PUT',
				headers: {
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({ isArchived: false })
			});

			if (!response.ok) {
				throw new Error('Failed to restore habit');
			}

			toast.success(`${habitTitle} restored`);
			await invalidateAll();
		} catch (error) {
			toast.error(`Error restoring habit: ${error}`);
		}
	}
</script>

<div class="space-y-6">
	<div class="flex flex-col items-start justify-between gap-4 border-b border-border/70 pb-6 sm:flex-row sm:items-end">
		<div class="space-y-1">
			<h1 class="font-display text-3xl font-bold tracking-tight text-foreground">Deleted Habits</h1>
			<p class="text-sm text-muted-foreground">
				Archived habits you can restore to active duty or permanently remove.
			</p>
		</div>
		<Button variant="outline" size="sm" onclick={() => goto('/habits')} class="w-full sm:w-auto">
			<ArrowLeft class="mr-1.5 h-4 w-4" />
			Back to Active Habits
		</Button>
	</div>

	{#if data.deletedHabits?.length > 0}
		<div class="space-y-3">
			{#each data.deletedHabits as habit}
				<div
					class="flex flex-col items-start justify-between gap-4 rounded-xl border border-border/80 bg-card/80 p-5 shadow-card sm:flex-row sm:items-center"
				>
					<div class="min-w-0 flex-1">
						<h3 class="break-words text-base font-semibold text-foreground/80 line-through">
							{habit.title}
						</h3>
						{#if habit.description}
							<p class="mt-1 line-clamp-2 text-sm text-muted-foreground">{habit.description}</p>
						{/if}
						<div class="mt-2 font-mono text-xs text-muted-foreground tabular-nums">
							Deleted on {new Date(habit.updatedAt).toLocaleDateString()}
						</div>
					</div>

					<div class="flex w-full gap-2 sm:w-auto">
						<Button
							variant="outline"
							size="sm"
							onclick={() => restoreHabit(habit.id, habit.title)}
							class="flex flex-1 items-center justify-center gap-1.5 sm:flex-none"
						>
							<RotateCcw class="h-3.5 w-3.5" />
							Restore
						</Button>
						<Button
							variant="destructive"
							size="sm"
							onclick={() => permanentlyDeleteHabit(habit.id, habit.title)}
							class="flex flex-1 items-center justify-center gap-1.5 sm:flex-none"
						>
							<Trash2 class="h-3.5 w-3.5" />
							Delete
						</Button>
					</div>
				</div>
			{/each}
		</div>
	{:else}
		<div class="rounded-xl border border-dashed border-border bg-card/60 px-6 py-16 text-center shadow-card">
			<p class="font-display text-lg font-semibold text-foreground">Archive is empty</p>
			<p class="mt-1 text-sm text-muted-foreground">
				No deleted habits. All your habits are active!
			</p>
		</div>
	{/if}
</div>
