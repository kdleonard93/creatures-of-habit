<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { Badge, type Variant as BadgeVariant } from '$lib/components/ui/badge';
	import { CircleCheck, Flame, Pen, Trophy, Trash2 } from '@lucide/svelte';
	import HabitReminder from './HabitReminder.svelte';
	import HabitCountdown from './HabitCountdown.svelte';
	import { calculateHabitXp } from '$lib/shared/xp/calculations';
	import type { HabitFrequency } from '$lib/types';

	interface Habit {
		id: string;
		title: string;
		description?: string | null;
		frequency: HabitFrequency | null;
		difficulty: string;
		customFrequency?: { days: number[] } | null;
		category?: { id: string; name: string } | null;
		isActiveToday: boolean;
		completedToday: boolean;
		availabilityMessage: string;
		nextActiveDate: string | null;
		currentStreak?: number;
		longestStreak?: number;
		reminderTime?: string | null;
	}

	interface Props {
		habit: Habit;
		onEdit: (habitId: string) => void;
		onDelete: (habitId: string, habitTitle: string) => void;
		onComplete: (habitId: string) => void;
		onExpire?: () => void;
		showReminder?: boolean;
		completing?: boolean;
	}

	let {
		habit,
		onEdit,
		onDelete,
		onComplete,
		onExpire,
		showReminder = true,
		completing = false
	}: Props = $props();

	const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

	function formatCustomDays(days: number[] | undefined): string {
		if (!days || !days.length) return 'Custom';

		const validDays = Array.from(
			new Set(days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
		).sort((a, b) => a - b);

		if (validDays.length === 0) return 'Custom';
		return validDays.map((d) => DAY_NAMES[d]).join(', ');
	}

	function difficultyVariant(difficulty: string): BadgeVariant {
		const lower = difficulty.toLowerCase();
		if (lower === 'easy') return 'easy';
		if (lower === 'medium') return 'medium';
		if (lower === 'hard') return 'hard';
		return 'secondary';
	}

	function formatStreakBadge(count: number, frequency: HabitFrequency | null): string {
		if (frequency === 'weekly') return `${count}w streak`;
		if (frequency === 'custom') return `${count}x streak`;
		return `${count}d streak`;
	}

	function formatBestStreakTitle(count: number, frequency: HabitFrequency | null): string {
		if (frequency === 'weekly') {
			return `Best streak: ${count} ${count === 1 ? 'week' : 'weeks'}`;
		}
		if (frequency === 'custom') {
			return `Best streak: ${count} ${count === 1 ? 'session' : 'sessions'}`;
		}
		return `Best streak: ${count} ${count === 1 ? 'day' : 'days'}`;
	}

	const currentStreak = $derived(habit.currentStreak ?? 0);
	const longestStreak = $derived(Math.max(habit.longestStreak ?? 0, currentStreak));

	const expectedXp = $derived.by(() => {
		const lower = habit.difficulty.toLowerCase();
		const diff = lower === 'easy' || lower === 'hard' ? lower : 'medium';
		return calculateHabitXp(diff, currentStreak);
	});

	// Avoid duplicating/contradicting HabitCountdown ("2d 12h" vs "Available in 3 days"):
	// show text when there is no countdown or when it provides custom-weekday schedule info.
	const showAvailabilityText = $derived(
		Boolean(habit.availabilityMessage) &&
			(!habit.nextActiveDate || habit.availabilityMessage.startsWith('Available on:'))
	);
</script>

<article
	class="flex h-full flex-col justify-between rounded-xl border border-border/90 bg-card p-5 shadow-card transition-all duration-150 hover:border-foreground/20 {!habit.isActiveToday
		? 'opacity-75'
		: ''}"
>
	<div class="space-y-3.5">
		<div class="flex items-start justify-between gap-3">
			<div class="min-w-0">
				<h3 class="break-words text-base font-semibold leading-snug text-foreground">
					{habit.title}
				</h3>
				{#if habit.description}
					<p class="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground md:text-sm">
						{habit.description}
					</p>
				{/if}
			</div>
			<Badge variant={difficultyVariant(habit.difficulty)} class="shrink-0 gap-1 capitalize">
				<span>{habit.difficulty}</span>
				<span class="opacity-60">·</span>
				<span class="font-mono tabular-nums">{expectedXp} XP</span>
			</Badge>
		</div>

		<div class="flex flex-wrap gap-1.5">
			<Badge variant="secondary" class="capitalize font-medium">
				{habit.frequency === 'custom' && habit.customFrequency?.days
					? formatCustomDays(habit.customFrequency.days)
					: habit.frequency}
			</Badge>
			<Badge
				variant="outline"
				class="max-w-[150px] truncate capitalize font-medium text-muted-foreground"
			>
				{habit.category?.name ?? 'Uncategorized'}
			</Badge>
			{#if currentStreak > 0}
				<Badge
					variant="medium"
					class="gap-1 font-mono tabular-nums"
					title={formatBestStreakTitle(longestStreak, habit.frequency)}
				>
					<Flame class="h-3 w-3" />
					<span>{formatStreakBadge(currentStreak, habit.frequency)}</span>
				</Badge>
			{/if}
		</div>

		{#if habit.completedToday}
			<div
				class="inline-flex items-center gap-1.5 rounded-lg border border-success/30 bg-success/10 px-2.5 py-1 text-xs font-medium text-success"
			>
				<Trophy class="h-3.5 w-3.5 shrink-0" />
				<span>Completed today</span>
			</div>
		{/if}

		{#if !habit.isActiveToday}
			<div class="space-y-1.5">
				{#if habit.nextActiveDate}
					<HabitCountdown
						nextActiveDate={habit.nextActiveDate}
						isActive={habit.isActiveToday}
						{onExpire}
					/>
				{/if}
				{#if showAvailabilityText}
					<p class="text-xs text-muted-foreground">{habit.availabilityMessage}</p>
				{/if}
			</div>
		{/if}
	</div>

	<div class="mt-5 space-y-3 border-t border-border/70 pt-3.5">
		<div class="flex items-center gap-2">
			<Button
				variant={habit.completedToday ? 'secondary' : 'default'}
				size="sm"
				onclick={() => onComplete(habit.id)}
				disabled={completing || habit.completedToday || !habit.isActiveToday}
				class="flex flex-1 items-center justify-center gap-1.5"
			>
				{#if completing}
					<span
						class="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
					></span>
					<span>Completing...</span>
				{:else}
					<CircleCheck class="h-4 w-4" />
					<span>{habit.completedToday ? 'Completed' : 'Complete'}</span>
				{/if}
			</Button>

			<Button
				variant="outline"
				size="icon"
				onclick={() => onEdit(habit.id)}
				aria-label={`Edit ${habit.title}`}
				title="Edit habit"
				class="h-9 w-9 shrink-0"
			>
				<Pen class="h-3.5 w-3.5" />
			</Button>

			<Button
				variant="outline"
				size="icon"
				onclick={() => onDelete(habit.id, habit.title)}
				aria-label={`Delete ${habit.title}`}
				title="Delete habit"
				class="h-9 w-9 shrink-0 text-muted-foreground hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
			>
				<Trash2 class="h-3.5 w-3.5" />
			</Button>
		</div>

		{#if showReminder}
			<div class="w-full">
				<HabitReminder habitId={habit.id} reminderTime={habit.reminderTime ?? null} />
			</div>
		{/if}
	</div>
</article>
