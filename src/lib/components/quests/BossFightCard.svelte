<script lang="ts">
	import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { Progress } from '$lib/components/ui/progress';
	import { getSvg } from '$lib/utils/icons';
	import type { BossOverview } from '$lib/shared/boss';
	import { Calendar, Heart, Swords, Target } from '@lucide/svelte';
	const { boss, onStart, starting = false, error = '' } = $props<{ boss: BossOverview; onStart?: () => void; starting?: boolean; error?: string }>();
	const encounter = $derived(boss.encounter);
	const isActive = $derived(encounter?.status === 'active');
	const isEnded = $derived(encounter !== null && encounter.status !== 'active');
</script>

<Card class="w-full min-w-0 border-primary/25">
	<CardHeader class="border-b border-border/70 pb-4">
		<div class="flex min-w-0 items-start justify-between gap-3">
			<div class="min-w-0 space-y-1">
				<CardTitle class="flex items-center gap-2 text-lg"><Swords class="h-5 w-5 shrink-0 text-primary" aria-hidden="true" /><span>Weekly Boss Fight</span></CardTitle>
				<CardDescription class="break-words">Plan habits from Monday to Sunday and land hits by completing them.</CardDescription>
			</div>
			{#if encounter?.status === 'active'}<Badge variant="default" class="shrink-0">Active</Badge>
			{:else if encounter?.status === 'won'}<Badge variant="success" class="shrink-0">Victory</Badge>
			{:else if encounter?.status === 'lost'}<Badge variant="secondary" class="shrink-0">Defeat</Badge>{/if}
		</div>
	</CardHeader>
	<CardContent class="space-y-4 pt-5">
		{#if encounter}
			<div class="flex min-w-0 flex-wrap items-center gap-3">
				<span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary [&>svg]:h-6 [&>svg]:w-6" aria-hidden="true">{@html getSvg(encounter.bossIcon)}</span>
				<div class="min-w-0 flex-1 space-y-0.5">
					<h3 class="break-words font-display text-base font-semibold">{encounter.bossName}</h3>
					<p class="break-words text-xs text-muted-foreground">{encounter.bossTheme}</p>
				</div>
			</div>
			{#if isActive}
				<p class="break-words rounded-xl border border-border/80 bg-surface/70 p-3.5 text-sm leading-relaxed text-foreground/90">{encounter.story.intro}</p>
				<div class="space-y-3 rounded-xl border border-border/80 bg-surface/50 p-4">
					<div class="space-y-1.5">
						<div class="flex flex-wrap items-center justify-between gap-2 text-sm font-medium">
							<span class="flex items-center gap-1.5"><Target class="h-4 w-4 text-primary" aria-hidden="true" />Boss health</span>
							<span class="font-mono tabular-nums">{encounter.bossHealth} / {encounter.bossHealthMax}</span>
						</div>
						<Progress value={encounter.bossHealth} max={encounter.bossHealthMax} aria-label="Boss health" class="h-2.5" />
					</div>
					<div class="grid gap-2 text-sm sm:grid-cols-3">
						<div class="flex items-center gap-1.5 rounded-lg border border-border/70 bg-card/60 px-3 py-2"><Heart class="h-4 w-4 shrink-0 text-destructive" aria-hidden="true" /><span class="font-mono tabular-nums">Hearts: {encounter.hearts} / {encounter.heartsMax}</span></div>
						<div class="flex items-center gap-1.5 rounded-lg border border-border/70 bg-card/60 px-3 py-2"><Calendar class="h-4 w-4 shrink-0 text-primary" aria-hidden="true" /><span class="font-mono tabular-nums">Days left: {encounter.daysLeft}</span></div>
						<div class="flex items-center gap-1.5 rounded-lg border border-border/70 bg-card/60 px-3 py-2"><Swords class="h-4 w-4 shrink-0 text-primary" aria-hidden="true" /><span class="font-mono tabular-nums">Today's hits: {encounter.todayHits.actual} / {encounter.todayHits.planned}</span></div>
					</div>
				</div>
			{:else if isEnded}
				<div class="space-y-3">
					<p class="break-words rounded-xl border border-border/80 bg-surface/70 p-3.5 text-sm leading-relaxed text-foreground/90">{encounter.story.intro}</p>
					<p class="break-words rounded-xl border border-border/80 bg-surface/70 p-3.5 text-sm leading-relaxed text-foreground/90">{encounter.status === 'won' ? encounter.story.win : encounter.story.loss}</p>
					<div class="rounded-lg border border-border/80 bg-surface/50 p-3 text-sm"><span class="font-medium text-foreground">Rewards: </span><span class="font-mono tabular-nums">{encounter.rewards?.xp ?? 0} XP, {encounter.rewards?.gold ?? 0} Gold</span></div>
				</div>
			{/if}
		{/if}
		{#if boss.state === 'not_started' || boss.state === 'not_enough'}
			<div class="space-y-3">
				{#if boss.state === 'not_enough'}
					<p class="break-words text-sm text-muted-foreground">You need at least {boss.minPlannedHits} planned hits from today through Sunday to start a fight. This week has {boss.preview?.totalPlannedHits ?? 0} planned hits so far.</p>
				{:else}
					<p class="break-words text-sm text-muted-foreground">You have {boss.preview?.totalPlannedHits ?? 0} planned hits from today through Sunday. Start the fight when you are ready, or adjust your habits first.</p>
					<Button onclick={() => onStart?.()} disabled={starting} class="w-full sm:w-auto">{starting ? 'Starting...' : 'Start Weekly Boss Fight'}</Button>
				{/if}
				{#if error}<p role="alert" class="break-words text-sm text-destructive">{error}</p>{/if}
			</div>
		{/if}
	</CardContent>
</Card>
