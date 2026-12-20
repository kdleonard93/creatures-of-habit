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
	import { classIcons } from '$lib/assets/classIcons';
	import { raceIcons } from '$lib/assets/raceIcons';
	import type { CreatureClassType, CreatureRaceType } from '$lib/types';
	import { ScanEye, ShieldAlert, Plus, Filter, Calendar, Swords } from '@lucide/svelte';
	import XPBar from '$lib/components/character/XPBar.svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import DailyProgressSummary from '$lib/components/dashboard/DailyProgressSummary.svelte';
	import HabitCard from '$lib/components/habits/HabitCard.svelte';

	const props = $props<{ data: PageData }>();

	const formattedDate = $derived(
		new Date().toLocaleDateString('en-US', {
			weekday: 'long',
			year: 'numeric',
			month: 'long',
			day: 'numeric'
		})
	);

	const displayedHabits = $derived(props.data.habits?.slice(0, 6) || []);
	const totalHabits = $derived(props.data.habits?.length || 0);
	const hasMoreHabits = $derived(totalHabits > 6);

	async function completeHabit(habitId: string) {
		try {
			const response = await fetch(`/api/habits/${habitId}/complete`, {
				method: 'POST'
			});

			if (!response.ok) {
				throw new Error('Failed to complete habit');
			}

			const data = await response.json();

			toast.success(`Gained ${data.experienceEarned} XP!`);
			if (data.newLevel > data.previousLevel) {
				toast.success(`Level up! Now level ${data.newLevel}`);
			}

			await invalidateAll();
		} catch (error) {
			console.error('Error completing habit:', error);
			toast.error('Failed to complete habit');
		}
	}

	function editHabit(habitId: string) {
		goto(`/habits/${habitId}/edit`);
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

			toast.success(`${habitTitle} deleted successfully`);
			await invalidateAll();
		} catch (error) {
			toast.error(`Error deleting habit: ${error}`);
		}
	}
</script>

<div class="space-y-8">
	<!-- Top Hero Row -->
	<div class="grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
		<div class="space-y-2 lg:col-span-7">
			<div class="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary">
				<Calendar class="h-3.5 w-3.5" />
				<span>{formattedDate}</span>
			</div>
			<h1 class="font-display text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
				Welcome back, {props.data.user.username}
			</h1>
			<p class="max-w-xl text-sm text-muted-foreground sm:text-base">
				Check off today's habits to earn XP, build streaks, and grow your creature companion.
			</p>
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
					<CardDescription>Complete active habits to build streaks and level up</CardDescription>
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
							onDelete={deleteHabit}
							onComplete={completeHabit}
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
				<div class="rounded-xl border border-dashed border-border bg-surface/40 px-6 py-12 text-center">
					<p class="font-display text-lg font-semibold text-foreground">No habits yet</p>
					<p class="mt-1 text-sm text-muted-foreground">
						Create your first habit to start earning XP for your creature.
					</p>
					<Button
						variant="default"
						class="mt-5"
						onclick={() => goto('/habits/new')}
					>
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
								Daily Quests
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
							<dd class="font-mono font-medium text-foreground tabular-nums">{props.data.user.age}</dd>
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
