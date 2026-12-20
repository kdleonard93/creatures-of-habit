<script lang="ts">
	import type { HabitData } from '$lib/types';
	import { Progress } from '$lib/components/ui/progress';

	interface DashboardData {
		habits: Array<HabitData & { completedToday: boolean }>;
		progressStats: {
			total: number;
			completed: number;
			percentage: number;
		};
	}

	const props = $props<{ data: DashboardData }>();

	const totalHabits = $derived(props.data?.progressStats?.total || 0);
	const completedHabits = $derived(props.data?.progressStats?.completed || 0);
	const completionPercentage = $derived(props.data?.progressStats?.percentage || 0);
</script>

<div
	class="flex w-full flex-col gap-3 rounded-xl border border-border/90 bg-card p-5 shadow-card"
	aria-label="Daily habit progress summary"
>
	<div class="flex items-baseline justify-between gap-4">
		<p class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
			Today's Progress
		</p>
		<div class="font-mono text-xs text-muted-foreground tabular-nums" aria-label="Habits completed">
			({completedHabits}/{totalHabits})
		</div>
	</div>

	<div class="flex items-baseline justify-between gap-3">
		<div
			class="font-mono text-3xl font-bold tracking-tight text-foreground tabular-nums md:text-4xl"
			aria-label="Completion percentage"
		>
			{completionPercentage}%
		</div>
		<span class="text-xs text-muted-foreground">
			{#if totalHabits === 0}
				No habits scheduled
			{:else if completedHabits === totalHabits}
				All habits complete
			{:else}
				{totalHabits - completedHabits} remaining today
			{/if}
		</span>
	</div>

	<div class="w-full pt-0.5">
		<Progress value={completionPercentage} class="h-2.5" />
	</div>
</div>
