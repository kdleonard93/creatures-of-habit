<script lang="ts">
	import type { PageData } from './$types';
	import {
		Card,
		CardContent,
		CardDescription,
		CardHeader,
		CardTitle
	} from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import ConfirmDialog from '$lib/components/ui/ConfirmDialog.svelte';
	import { classIcons } from '$lib/assets/classIcons';
	import { raceIcons } from '$lib/assets/raceIcons';
	import type { CreatureClassType, CreatureRaceType } from '$lib/types';
	import {
		ScanEye,
		ShieldAlert,
		Plus,
		Filter,
		Calendar,
		Swords,
		Flame,
		Sparkles
	} from '@lucide/svelte';
	import XPBar from '$lib/components/character/XPBar.svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import DailyProgressSummary from '$lib/components/dashboard/DailyProgressSummary.svelte';
	import HabitCard from '$lib/components/habits/HabitCard.svelte';
	import { notificationManager } from '$lib/notifications/NotificationManager';
	import { sortHabitsForDisplay } from '$lib/utils/habitSorting';

	const props = $props<{ data: PageData }>();

	const formattedDate = $derived(
		new Date().toLocaleDateString('en-US', {
			weekday: 'long',
			year: 'numeric',
			month: 'long',
			day: 'numeric'
		})
	);

	const sortedHabits = $derived(
		sortHabitsForDisplay<PageData['habits'][number]>(props.data.habits ?? [])
	);
	const displayedHabits = $derived(sortedHabits.slice(0, 6));
	const totalHabits = $derived(sortedHabits.length);
	const hasMoreHabits = $derived(totalHabits > 6);

	const bestActiveStreak = $derived(props.data.bestActiveStreak ?? 0);
	const unspentStatPoints = $derived(props.data.unspentStatPoints ?? 0);
	const dailyQuestStatus = $derived(props.data.dailyQuestStatus ?? 'available');

	const questStatusLabel = $derived(
		dailyQuestStatus === 'completed'
			? 'Done'
			: dailyQuestStatus === 'active'
				? 'In Progress'
				: 'Ready'
	);

	let completingIds = $state<Record<string, boolean>>({});
	let pendingDelete = $state<{ id: string; title: string } | null>(null);
	let isDeleting = $state(false);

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
					const errBody = await response.json();
					if (errBody && typeof errBody.error === 'string') {
						message = errBody.error;
					}
				} catch {
					// Keep fallback message when body is not JSON.
				}
				throw new Error(message);
			}

			const data = await response.json();

			toast.success(`Gained ${data.experienceEarned} XP!`);
			if (data.newLevel > data.previousLevel) {
				toast.success(`Level up! Now level ${data.newLevel}`);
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
</script>

<div class="space-y-8">
	<!-- Top Hero Row -->
	<div class="grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
		<div class="space-y-3 lg:col-span-7">
			<div
				class="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary"
			>
				<Calendar class="h-3.5 w-3.5" />
				<span>{formattedDate}</span>
			</div>
			<h1 class="font-display text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
				Welcome back, {props.data.user.username}
			</h1>
			<p class="max-w-xl text-sm text-muted-foreground sm:text-base">
				Check off today's habits to earn XP, build streaks, and grow your creature companion.
			</p>

			<!-- Quick Daily Loop Badges -->
			<div class="flex flex-wrap items-center gap-2 pt-1">
				<span
					class="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground shadow-sm"
				>
					<Flame class="h-3.5 w-3.5 text-medium" />
					<span>Best streak:</span>
					<strong class="font-mono tabular-nums">{bestActiveStreak}d</strong>
				</span>

				<a
					href="/quests"
					class="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground shadow-sm transition-colors hover:border-primary/40 hover:bg-surface"
				>
					<Swords class="h-3.5 w-3.5 text-accent" />
					<span>Daily Quest:</span>
					<strong
						class={dailyQuestStatus === 'completed'
							? 'text-success'
							: dailyQuestStatus === 'active'
								? 'text-primary'
								: 'text-accent'}
					>
						{questStatusLabel}
					</strong>
				</a>

				{#if unspentStatPoints > 0}
					<a
						href="/quests"
						class="inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/15 px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/20"
					>
						<Sparkles class="h-3.5 w-3.5" />
						<span class="font-mono tabular-nums">{unspentStatPoints}</span>
						<span>{unspentStatPoints === 1 ? 'stat point' : 'stat points'} to spend</span>
					</a>
				{/if}
			</div>
		</div>

		<div class="lg:col-span-5">
			<DailyProgressSummary data={props.data} />
		</div>
	</div>

	<!-- Today's Habits Section -->
	<Card>
		<CardHeader class="border-b border-border/70 pb-5">
			<div class="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
				<div class="space-y-1">
					<CardTitle class="text-xl sm:text-2xl">Today's Habits</CardTitle>
					<CardDescription>
						Actionable habits due today appear first so you can focus on what's next
					</CardDescription>
				</div>
				<div class="flex w-full flex-wrap items-center gap-2 sm:w-auto">
					<Button
						variant="outline"
						size="sm"
						class="flex flex-1 items-center justify-center gap-1.5 sm:flex-initial"
						onclick={() => goto('/habits')}
					>
						<Filter class="h-4 w-4" />
						View All
					</Button>
					<Button
						variant="default"
						size="sm"
						class="flex flex-1 items-center justify-center gap-1.5 sm:flex-initial"
						onclick={() => goto('/habits/new')}
					>
						<Plus class="h-4 w-4" />
						New Habit
					</Button>
				</div>
			</div>
		</CardHeader>
		<CardContent class="pt-6">
			{#if displayedHabits.length > 0}
				<div class="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
					{#each displayedHabits as habit (habit.id)}
						<HabitCard
							{habit}
							onEdit={editHabit}
							onDelete={requestDeleteHabit}
							onComplete={completeHabit}
							completing={Boolean(completingIds[habit.id])}
							showReminder={false}
						/>
					{/each}
				</div>

				{#if hasMoreHabits}
					<div class="mt-6 text-center">
						<Button
							variant="outline"
							onclick={() => goto('/habits')}
							class="w-full sm:w-auto"
						>
							View All {totalHabits} Habits
						</Button>
					</div>
				{/if}
			{:else}
				<div
					class="rounded-xl border border-dashed border-border bg-surface/40 px-6 py-12 text-center"
				>
					<p class="font-display text-lg font-semibold text-foreground">No habits yet</p>
					<p class="mt-1 text-sm text-muted-foreground">
						Create your first habit to start earning XP for your creature.
					</p>
					<Button variant="default" class="mt-5" onclick={() => goto('/habits/new')}>
						<Plus class="mr-1.5 h-4 w-4" />
						Create Your First Habit
					</Button>
				</div>
			{/if}
		</CardContent>
	</Card>

	<!-- Bottom Two-Column Summary -->
	<div class="grid grid-cols-1 gap-6 lg:grid-cols-12">
		<!-- Creature Info Card -->
		<Card class="lg:col-span-7">
			<CardHeader class="border-b border-border/70 pb-4">
				<div class="flex items-center justify-between gap-2">
					<div>
						<CardTitle class="text-xl">Your Creature</CardTitle>
						<CardDescription>Companion stats and progression</CardDescription>
					</div>
					{#if props.data.creature}
						<Badge variant="default" class="font-mono">
							Lvl {props.data.creature.level}
						</Badge>
					{/if}
				</div>
			</CardHeader>
			<CardContent class="pt-5">
				{#if props.data.creature}
					<div class="space-y-5">
						<div class="flex flex-wrap items-center justify-between gap-4">
							<div>
								<div class="font-display text-2xl font-bold capitalize text-foreground">
									{props.data.creature.name}
								</div>
								<div class="mt-2 flex flex-wrap items-center gap-2">
									<span
										class="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-medium capitalize text-foreground"
									>
										<span class="text-primary [&>svg]:h-4 [&>svg]:w-4">
											{@html raceIcons[props.data.creature.race as CreatureRaceType]}
										</span>
										{props.data.creature.race}
									</span>
									<span
										class="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-medium capitalize text-foreground"
									>
										<span class="text-accent [&>svg]:h-4 [&>svg]:w-4">
											{@html classIcons[props.data.creature.class as CreatureClassType]}
										</span>
										{props.data.creature.class}
									</span>
								</div>
							</div>
						</div>

						<div class="rounded-xl border border-border/80 bg-surface/60 p-4">
							<XPBar experience={props.data.creature.experience} />
						</div>

						<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
							<Button
								href="/character/details"
								variant="outline"
								size="sm"
								class="flex w-full items-center justify-center gap-2"
							>
								<ScanEye class="h-4 w-4" />
								View Character Sheet
							</Button>
							<Button
								href="/quests"
								variant="default"
								size="sm"
								class="flex w-full items-center justify-center gap-2"
							>
								<Swords class="h-4 w-4" />
								<span>Daily Quests</span>
								<span
									class="rounded-full bg-primary-foreground/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider"
								>
									{questStatusLabel}
								</span>
							</Button>
						</div>
					</div>
				{:else}
					<p class="text-sm text-muted-foreground">No creature found. Create one to get started!</p>
				{/if}
			</CardContent>
		</Card>

		<!-- User Info Card -->
		<Card class="lg:col-span-5">
			<CardHeader class="border-b border-border/70 pb-4">
				<CardTitle class="text-xl">Your Profile</CardTitle>
				<CardDescription>Account summary and security</CardDescription>
			</CardHeader>
			<CardContent class="pt-5">
				<div class="space-y-5">
					<dl class="divide-y divide-border/60 text-sm">
						<div class="flex items-center justify-between gap-4 py-2.5">
							<dt class="text-muted-foreground">Username</dt>
							<dd class="font-medium text-foreground">{props.data.user.username}</dd>
						</div>
						<div class="flex items-center justify-between gap-4 py-2.5">
							<dt class="text-muted-foreground">Email</dt>
							<dd class="truncate font-medium text-foreground">{props.data.user.email}</dd>
						</div>
						<div class="flex items-center justify-between gap-4 py-2.5">
							<dt class="text-muted-foreground">Age</dt>
							<dd class="font-mono font-medium text-foreground tabular-nums">
								{props.data.user.age}
							</dd>
						</div>
						<div class="flex items-center justify-between gap-4 py-2.5">
							<dt class="text-muted-foreground">Member since</dt>
							<dd class="font-mono text-xs font-medium text-foreground tabular-nums">
								{new Date(props.data.user.createdAt).toLocaleDateString()}
							</dd>
						</div>
					</dl>

					<Button
						href="/settings/password"
						variant="outline"
						size="sm"
						class="flex w-full items-center justify-center gap-2"
					>
						<ShieldAlert class="h-4 w-4" />
						Change Password
					</Button>
				</div>
			</CardContent>
		</Card>
	</div>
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
