<script lang="ts">
	import HabitCard from '$lib/components/habits/HabitCard.svelte';
	import ConfirmDialog from '$lib/components/ui/ConfirmDialog.svelte';
	import type { PageData } from './$types';
	import { goto, invalidateAll } from '$app/navigation';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { CirclePlus, FolderCheck, Search, X } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import { notificationManager } from '$lib/notifications/NotificationManager';
	import {
		sortHabitsForDisplay,
		filterHabits,
		countHabitsByStatus,
		type HabitStatusFilter
	} from '$lib/utils/habitSorting';

	const { data } = $props<{ data: PageData }>();

	let statusFilter = $state<HabitStatusFilter>('all');
	let difficultyFilter = $state<string>('all');
	let categoryFilter = $state<string>('all');
	let searchQuery = $state<string>('');

	let completingIds = $state<Record<string, boolean>>({});
	let pendingDelete = $state<{ id: string; title: string } | null>(null);
	let isDeleting = $state(false);

	const allHabits = $derived(
		sortHabitsForDisplay<PageData['habits'][number]>(data.habits ?? [])
	);
	const statusCounts = $derived(countHabitsByStatus(allHabits));
	const filteredHabits = $derived(
		filterHabits(allHabits, {
			status: statusFilter,
			difficulty: difficultyFilter,
			categoryId: categoryFilter,
			search: searchQuery
		})
	);

	const hasActiveFilters = $derived(
		statusFilter !== 'all' ||
			difficultyFilter !== 'all' ||
			categoryFilter !== 'all' ||
			searchQuery.trim().length > 0
	);

	const statusTabs: Array<{ id: HabitStatusFilter; label: string }> = [
		{ id: 'all', label: 'All' },
		{ id: 'due', label: 'Due Today' },
		{ id: 'completed', label: 'Completed' },
		{ id: 'upcoming', label: 'Upcoming' }
	];

	function resetFilters() {
		statusFilter = 'all';
		difficultyFilter = 'all';
		categoryFilter = 'all';
		searchQuery = '';
	}

	function navigateToNewHabit() {
		goto('/habits/new');
	}

	function requestDeleteHabit(habitId: string, habitTitle: string) {
		pendingDelete = { id: habitId, title: habitTitle };
	}

	async function confirmDeleteHabit() {
		if (!pendingDelete || isDeleting) return;
		const target = pendingDelete;
		isDeleting = true;

		try {
			const response = await fetch(`/api/habits/${target.id}`, {
				method: 'DELETE'
			});

			if (!response.ok) {
				throw new Error('Failed to delete habit');
			}

			// Cancel any active timer while archived, but preserve localStorage so restoring
			// the habit from Deleted Habits brings its reminder back.
			notificationManager.clearNotification(`habit-reminder-${target.id}`);
			toast.success(`${target.title} moved to deleted habits`);
			pendingDelete = null;
			await invalidateAll();
		} catch (error) {
			toast.error(`Error deleting habit: ${error instanceof Error ? error.message : error}`);
		} finally {
			isDeleting = false;
		}
	}

	async function completeHabit(habitId: string) {
		if (completingIds[habitId]) return;
		completingIds = { ...completingIds, [habitId]: true };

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
		} finally {
			const next = { ...completingIds };
			delete next[habitId];
			completingIds = next;
		}
	}

	function editHabit(habitId: string) {
		goto(`/habits/${habitId}/edit`);
	}
</script>

<div class="space-y-6">
	<div
		class="flex flex-col items-start justify-between gap-4 border-b border-border/70 pb-6 sm:flex-row sm:items-end"
	>
		<div class="space-y-1">
			<h1 class="font-display text-3xl font-bold tracking-tight text-foreground">Your Habits</h1>
			<p class="text-sm text-muted-foreground">
				Manage your active routines, track streaks, and earn XP on completion.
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

	{#if allHabits.length > 0}
		<!-- Filter & Search Bar -->
		<div class="space-y-3 rounded-xl border border-border/80 bg-card/80 p-4 shadow-card">
			<div class="flex flex-wrap items-center justify-between gap-3">
				<!-- Status Tabs -->
				<div class="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filter by status">
					{#each statusTabs as tab}
						{@const active = statusFilter === tab.id}
						<button
							type="button"
							role="tab"
							aria-selected={active}
							onclick={() => (statusFilter = tab.id)}
							class="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors {active
								? 'bg-primary text-primary-foreground shadow-sm'
								: 'bg-surface text-muted-foreground hover:text-foreground'}"
						>
							<span>{tab.label}</span>
							<span
								class="rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums {active
									? 'bg-primary-foreground/20 text-primary-foreground'
									: 'bg-muted text-muted-foreground'}"
							>
								{statusCounts[tab.id]}
							</span>
						</button>
					{/each}
				</div>

				{#if hasActiveFilters}
					<Button variant="ghost" size="sm" class="h-8 gap-1 text-xs" onclick={resetFilters}>
						<X class="h-3.5 w-3.5" />
						Clear filters
					</Button>
				{/if}
			</div>

			<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
				<div class="relative sm:col-span-6">
					<Search
						class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
					/>
					<Input
						type="search"
						placeholder="Search habits..."
						aria-label="Search habits"
						bind:value={searchQuery}
						class="h-9 pl-9 text-sm"
					/>
				</div>

				<div class="sm:col-span-3">
					<select
						aria-label="Filter by difficulty"
						bind:value={difficultyFilter}
						class="h-9 w-full rounded-lg border border-input bg-surface/60 px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
					>
						<option value="all">All difficulties</option>
						<option value="easy">Easy</option>
						<option value="medium">Medium</option>
						<option value="hard">Hard</option>
					</select>
				</div>

				<div class="sm:col-span-3">
					<select
						aria-label="Filter by category"
						bind:value={categoryFilter}
						class="h-9 w-full rounded-lg border border-input bg-surface/60 px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
					>
						<option value="all">All categories</option>
						{#each data.categories ?? [] as category (category.id)}
							<option value={category.id}>{category.name}</option>
						{/each}
					</select>
				</div>
			</div>
		</div>

		{#if filteredHabits.length > 0}
			<div class="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
				{#each filteredHabits as habit (habit.id)}
					<HabitCard
						{habit}
						onEdit={editHabit}
						onDelete={requestDeleteHabit}
						onComplete={completeHabit}
						completing={Boolean(completingIds[habit.id])}
					/>
				{/each}
			</div>
		{:else}
			<div
				class="rounded-xl border border-dashed border-border bg-card/60 px-6 py-12 text-center shadow-card"
			>
				<p class="font-display text-lg font-semibold text-foreground">No matching habits</p>
				<p class="mt-1 text-sm text-muted-foreground">
					Try adjusting your status tab, search query, or filters.
				</p>
				<Button variant="outline" size="sm" class="mt-4" onclick={resetFilters}>
					Reset Filters
				</Button>
			</div>
		{/if}
	{:else}
		<div
			class="rounded-xl border border-dashed border-border bg-card/60 px-6 py-16 text-center shadow-card"
		>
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

<ConfirmDialog
	open={pendingDelete !== null}
	title="Delete habit?"
	description={pendingDelete
		? `Move "${pendingDelete.title}" to Deleted Habits? You can restore it later if you change your mind.`
		: ''}
	confirmLabel="Delete Habit"
	variant="destructive"
	loading={isDeleting}
	onConfirm={confirmDeleteHabit}
	onCancel={() => (pendingDelete = null)}
/>
