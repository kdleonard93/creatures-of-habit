<script lang="ts">
	import {
		Card,
		CardContent,
		CardDescription,
		CardHeader,
		CardTitle
	} from '$lib/components/ui/card';
	import { Badge } from '$lib/components/ui/badge';
	import { Progress } from '$lib/components/ui/progress';
	import { formatGold } from '$lib/shared/economy';
	import {
		ACTIVE_DAY_MILESTONES,
		getMilestoneProgress,
		getNewMilestonesForActiveDays,
		type MilestoneIcon
	} from '$lib/shared/milestones';
	import {
		Award,
		CalendarCheck,
		Check,
		Crown,
		Flame,
		Hourglass,
		Lock,
		Medal,
		Star,
		TrendingUp,
		Trophy
	} from '@lucide/svelte';

	let { activeDays, unlockedKeys = [] }: { activeDays: number; unlockedKeys?: string[] } = $props();

	const unlockedSet = $derived(new Set(unlockedKeys));
	const progress = $derived(getMilestoneProgress(activeDays));
	// Passed but not awarded yet. Existing players start here until their next new active day.
	const readyKeys = $derived(
		new Set(getNewMilestonesForActiveDays(activeDays, unlockedSet).map((milestone) => milestone.key))
	);
	const icons = {
		star: Star,
		calendar: CalendarCheck,
		flame: Flame,
		trending: TrendingUp,
		medal: Medal,
		award: Award,
		trophy: Trophy,
		crown: Crown
	} satisfies Record<MilestoneIcon, typeof Star>;
</script>

<Card class="w-full overflow-hidden" data-testid="milestones-card">
	<CardHeader class="border-b border-border/70 bg-surface/40 pb-4">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<CardTitle class="flex items-center gap-2">
				<Award class="h-5 w-5 text-primary" />
				Milestones
			</CardTitle>
			<Badge variant="outline" class="shrink-0 font-mono tabular-nums">
				{unlockedSet.size}/{ACTIVE_DAY_MILESTONES.length} Unlocked
			</Badge>
		</div>
		<CardDescription>
			Every day you complete at least one habit counts as an active day. Milestones are permanent.
		</CardDescription>
	</CardHeader>
	<CardContent class="space-y-5 pt-5">
		<div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
			<div class="min-w-0">
				<p class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
					Active days
				</p>
				<p
					class="font-mono text-3xl font-bold text-foreground tabular-nums"
					data-testid="active-days-count"
				>
					{activeDays}
				</p>
			</div>
			<div class="min-w-0 text-sm sm:text-right" data-testid="next-milestone">
				{#if progress.next}
					<p class="font-semibold text-foreground">
						{progress.remaining}
						{progress.remaining === 1 ? 'day' : 'days'} to {progress.next.name}
					</p>
					<p class="text-xs text-muted-foreground">
						Reach {progress.next.days} active days for {formatGold(progress.next.gold)} Gold
					</p>
				{:else if readyKeys.size === 0}
					<p class="font-semibold text-foreground">All eight milestones unlocked</p>
					<p class="text-xs text-muted-foreground">You have earned every active-day badge.</p>
				{/if}
				{#if readyKeys.size > 0}
					<p class="text-xs font-medium text-accent">
						{readyKeys.size}
						{readyKeys.size === 1 ? 'badge' : 'badges'} ready. Awarded on your next new active day.
					</p>
				{/if}
			</div>
		</div>
		<Progress value={progress.percent} max={100} class="h-2" aria-label="Progress to next milestone" />
		<ul class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
			{#each ACTIVE_DAY_MILESTONES as milestone}
				{@const unlocked = unlockedSet.has(milestone.key)}
				{@const ready = readyKeys.has(milestone.key)}
				{@const Icon = icons[milestone.icon]}
				<li
					class="flex min-w-0 items-start gap-3 rounded-xl border p-3 {unlocked
						? 'border-success/40 bg-success/10'
						: 'border-border/70 bg-surface/50'}"
					data-testid={`milestone-${milestone.key}`}
					data-unlocked={unlocked ? 'true' : 'false'}
				>
					<div
						class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border {unlocked
							? 'border-success/40 bg-success/15 text-success'
							: 'border-border/70 bg-muted/50 text-muted-foreground'}"
					>
						<Icon class="h-4 w-4" />
					</div>
					<div class="min-w-0 flex-1 space-y-1">
						<div class="flex flex-wrap items-center justify-between gap-1.5">
							<span class="break-words text-sm font-semibold text-foreground">
								{milestone.name}
							</span>
							{#if unlocked}
								<Badge variant="success" class="shrink-0 gap-1">
									<Check class="h-3 w-3" />
									Unlocked
								</Badge>
							{:else if ready}
								<Badge variant="accent" class="shrink-0 gap-1">
									<Hourglass class="h-3 w-3" />
									Ready
								</Badge>
							{:else}
								<Badge variant="outline" class="shrink-0 gap-1">
									<Lock class="h-3 w-3" />
									Locked
								</Badge>
							{/if}
						</div>
						<p class="text-xs text-muted-foreground">{milestone.days} active days</p>
						<p class="font-mono text-xs font-semibold text-foreground tabular-nums">
							+{formatGold(milestone.gold)} Gold
						</p>
					</div>
				</li>
			{/each}
		</ul>
	</CardContent>
</Card>
