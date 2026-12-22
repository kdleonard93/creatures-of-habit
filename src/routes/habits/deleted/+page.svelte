<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import ConfirmDialog from '$lib/components/ui/ConfirmDialog.svelte';
	import { Trash2, RotateCcw, ArrowLeft } from '@lucide/svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import type { PageData } from './$types';
	import { toast } from 'svelte-sonner';
	import { notificationManager, removeSavedReminder } from '$lib/notifications/NotificationManager';
	import { extractApiError } from '$lib/client/habitActions';
	import { parseSqliteUtcTimestamp } from '$lib/utils/date';

	const { data } = $props<{ data: PageData }>();

	let pendingPermanentDelete = $state<{ id: string; title: string } | null>(null);
	let isDeleting = $state(false);
	let restoringIds = $state<Record<string, boolean>>({});

	function formatDeletedDate(value: string): string {
		const parsed = parseSqliteUtcTimestamp(value);
		return parsed ? parsed.toLocaleDateString() : '';
	}

	function requestPermanentDelete(habitId: string, habitTitle: string) {
		pendingPermanentDelete = { id: habitId, title: habitTitle };
	}

	async function confirmPermanentDelete() {
		if (!pendingPermanentDelete || isDeleting) return;
		const target = pendingPermanentDelete;
		isDeleting = true;

		try {
			const response = await fetch(`/api/habits/${target.id}/permanent-delete`, {
				method: 'DELETE'
			});

			if (!response.ok) {
				throw new Error(await extractApiError(response, 'Failed to delete habit'));
			}

			notificationManager.clearNotification(`habit-reminder-${target.id}`);
			removeSavedReminder(target.id);
			toast.success(`${target.title} permanently deleted`);
			pendingPermanentDelete = null;
			await invalidateAll();
		} catch (error) {
			toast.error(`Error deleting habit: ${error instanceof Error ? error.message : error}`);
		} finally {
			isDeleting = false;
		}
	}

	async function restoreHabit(habitId: string, habitTitle: string) {
		if (restoringIds[habitId]) return;
		restoringIds = { ...restoringIds, [habitId]: true };

		try {
			const response = await fetch(`/api/habits/${habitId}`, {
				method: 'PUT',
				headers: {
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({ isArchived: false })
			});

			if (!response.ok) {
				throw new Error(await extractApiError(response, 'Failed to restore habit'));
			}

			toast.success(`${habitTitle} restored`);
			await invalidateAll();
		} catch (error) {
			toast.error(`Error restoring habit: ${error instanceof Error ? error.message : error}`);
		} finally {
			const next = { ...restoringIds };
			delete next[habitId];
			restoringIds = next;
		}
	}
</script>

<svelte:head>
	<title>Deleted Habits | Creatures of Habit</title>
</svelte:head>

<div class="space-y-6">
	<div
		class="flex flex-col items-start justify-between gap-4 border-b border-border/70 pb-6 sm:flex-row sm:items-end"
	>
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
			{#each data.deletedHabits as habit (habit.id)}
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
							Deleted on {formatDeletedDate(habit.updatedAt)}
						</div>
					</div>

					<div class="flex w-full gap-2 sm:w-auto">
						<Button
							variant="outline"
							size="sm"
							disabled={Boolean(restoringIds[habit.id])}
							onclick={() => restoreHabit(habit.id, habit.title)}
							class="flex flex-1 items-center justify-center gap-1.5 sm:flex-none"
						>
							<RotateCcw class="h-3.5 w-3.5" />
							{restoringIds[habit.id] ? 'Restoring...' : 'Restore'}
						</Button>
						<Button
							variant="destructive"
							size="sm"
							disabled={Boolean(restoringIds[habit.id])}
							onclick={() => requestPermanentDelete(habit.id, habit.title)}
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
		<div
			class="rounded-xl border border-dashed border-border bg-card/60 px-6 py-16 text-center shadow-card"
		>
			<p class="font-display text-lg font-semibold text-foreground">Archive is empty</p>
			<p class="mt-1 text-sm text-muted-foreground">
				No deleted habits. All your habits are active!
			</p>
		</div>
	{/if}
</div>

<ConfirmDialog
	open={pendingPermanentDelete !== null}
	title="Permanently delete habit?"
	description={pendingPermanentDelete
		? `Permanently delete "${pendingPermanentDelete.title}" and its completion history? This action cannot be undone.`
		: ''}
	confirmLabel="Delete Forever"
	variant="destructive"
	loading={isDeleting}
	onConfirm={confirmPermanentDelete}
	onCancel={() => (pendingPermanentDelete = null)}
/>
