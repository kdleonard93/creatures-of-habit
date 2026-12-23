<script lang="ts">
	import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { Progress } from '$lib/components/ui/progress';
	import CardDetails from '$lib/components/quests/CardDetails.svelte';
	import { getSvg } from '$lib/utils/icons';
	import type { BossOverview } from '$lib/shared/boss';
	import { Calendar, Heart, Sparkles, Swords, Target } from '@lucide/svelte';
	const {
		boss,
		onStart,
		starting = false,
		error = '',
		onUseSkill,
		usingSkill = false,
		skillError = ''
	} = $props<{
		boss: BossOverview;
		onStart?: () => void;
		starting?: boolean;
		error?: string;
		onUseSkill?: () => void;
		usingSkill?: boolean;
		skillError?: string;
	}>();
	const encounter = $derived(boss.encounter);
	const isActive = $derived(encounter?.status === 'active');
	const isEnded = $derived(encounter !== null && encounter.status !== 'active');
</script>

<Card class="w-full min-w-0 border-primary/25">
	<CardHeader class="p-4 pb-3 sm:p-6 sm:pb-4">
		<div class="flex min-w-0 items-start gap-3">
			{#if encounter}
				<span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary [&>svg]:h-6 [&>svg]:w-6" aria-hidden="true">{@html getSvg(encounter.bossIcon)}</span>
			{/if}
			<div class="min-w-0 flex-1 space-y-0.5">
				{#if encounter}
					<p class="text-xs font-medium text-muted-foreground">Weekly Boss Fight</p>
					<CardTitle tag="h2" class="break-words text-lg">{encounter.bossName}</CardTitle>
				{:else}
					<CardTitle tag="h2" class="flex items-center gap-2 text-lg"><Swords class="h-5 w-5 shrink-0 text-primary" aria-hidden="true" /><span>Weekly Boss Fight</span></CardTitle>
					<CardDescription class="break-words">Plan habits from Monday to Sunday and land hits by completing them.</CardDescription>
				{/if}
			</div>
			{#if encounter?.status === 'active'}<Badge variant="default" class="shrink-0">Active</Badge>
			{:else if encounter?.status === 'won'}<Badge variant="success" class="shrink-0">Victory</Badge>
			{:else if encounter?.status === 'lost'}<Badge variant="secondary" class="shrink-0">Defeat</Badge>{/if}
		</div>
	</CardHeader>
	<CardContent class="space-y-3 p-4 pt-0 sm:p-6 sm:pt-0">
		{#if encounter}
			{#if isActive}
				<div class="space-y-1.5">
					<div class="flex flex-wrap items-center justify-between gap-2 text-sm font-medium">
						<span class="flex items-center gap-1.5"><Target class="h-4 w-4 text-primary" aria-hidden="true" />Boss health</span>
						<span class="font-mono tabular-nums">{encounter.bossHealth} / {encounter.bossHealthMax}</span>
					</div>
					<Progress value={encounter.bossHealth} max={encounter.bossHealthMax} aria-label="Boss health" class="h-2.5" />
				</div>
				<div class="space-y-1.5">
					<div class="flex flex-wrap items-center justify-between gap-2 text-sm font-medium">
						<span class="flex items-center gap-1.5"><Heart class="h-4 w-4 text-destructive" aria-hidden="true" />Health remaining</span>
						{#if encounter.playerHealthMax > 0}<span class="font-mono tabular-nums">{encounter.playerHealth} / {encounter.playerHealthMax} HP</span>{:else}<span class="font-mono tabular-nums">Misses left: {Math.max(0, encounter.hearts - 1)}</span>{/if}
					</div>
					{#if encounter.playerHealthMax > 0}<Progress value={encounter.playerHealth} max={encounter.playerHealthMax} aria-label="Health remaining" class="h-2.5" />{/if}
					{#if encounter.hearts <= 1}<p class="break-words text-xs font-medium text-destructive">Your next missed hit will end the fight.</p>{/if}
				</div>
				<div class="flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm">
					<div class="flex items-center gap-1.5"><Calendar class="h-4 w-4 shrink-0 text-primary" aria-hidden="true" /><span class="font-mono tabular-nums">Days left: {encounter.daysLeft}</span></div>
					<div class="flex items-center gap-1.5"><Swords class="h-4 w-4 shrink-0 text-primary" aria-hidden="true" /><span class="font-mono tabular-nums">Today's hits: {encounter.todayHits.actual} / {encounter.todayHits.planned}</span></div>
				</div>
				<CardDetails label={encounter.skill ? 'Story and skill' : 'Story'}>
					{#snippet aside()}
						{#if encounter.skill?.canUse}<Badge variant="success" class="shrink-0">Skill ready</Badge>{/if}
					{/snippet}
					<p class="break-words text-xs text-muted-foreground">{encounter.bossTheme}</p>
					<p class="break-words text-sm leading-relaxed text-foreground/90">{encounter.story.intro}</p>
					{#if encounter.hearts > 1}<p class="break-words text-xs text-muted-foreground">You can miss {encounter.hearts - 1} more planned {encounter.hearts === 2 ? 'hit' : 'hits'} and keep fighting.</p>{/if}
					{#if encounter.skill}
						<div class="min-w-0 space-y-2.5 border-t border-border/70 pt-3" data-testid="boss-skill">
							<div class="flex min-w-0 flex-wrap items-start justify-between gap-2">
								<div class="min-w-0 space-y-0.5">
									<h4 class="flex items-center gap-1.5 font-display text-sm font-semibold text-foreground">
										<Sparkles class="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
										<span class="break-words">{encounter.skill.name}</span>
									</h4>
									<p class="break-words text-xs leading-relaxed text-muted-foreground">{encounter.skill.description}</p>
								</div>
								<span class="shrink-0 rounded-md border border-border/70 bg-card/60 px-2 py-0.5 font-mono text-[11px] tabular-nums text-foreground">
									Uses left: {encounter.skill.usesLeft} / {encounter.skill.maxUses}
								</span>
							</div>
							<p class="break-words rounded-lg border border-border/70 bg-card/70 px-3 py-2 text-sm text-foreground" data-testid="boss-skill-effect">{encounter.skill.effectText}</p>
							<div class="flex min-w-0 flex-wrap items-center justify-between gap-2">
								<p class="min-w-0 break-words font-mono text-xs tabular-nums text-muted-foreground" data-testid="boss-skill-charge">
									{#if encounter.skill.chargeMaxed}Charge: max charges earned{:else}Charge: {encounter.skill.chargeHits} / {encounter.skill.chargeCost} hits{/if}
								</p>
								<Button size="sm" onclick={() => onUseSkill?.()} disabled={!encounter.skill.canUse || usingSkill} aria-describedby={!encounter.skill.canUse ? 'boss-skill-status' : undefined} class="w-full hover:bg-primary sm:w-auto">{usingSkill ? 'Using Skill...' : 'Use Skill'}</Button>
							</div>
							{#if !encounter.skill.canUse}
								<p id="boss-skill-status" class="break-words text-xs text-muted-foreground">{encounter.skill.disabledReason}</p>
							{:else}
								<p id="boss-skill-status" class="break-words text-xs font-medium text-success">Charge ready</p>
							{/if}
						</div>
					{/if}
				</CardDetails>
				{#if skillError}<p role="alert" class="break-words text-sm text-destructive">{skillError}</p>{/if}
			{:else if isEnded}
				<p class="break-words text-sm leading-relaxed text-foreground/90">{encounter.status === 'won' ? encounter.story.win : encounter.story.loss}</p>
				<p class="text-sm"><span class="font-medium text-foreground">Rewards: </span><span class="font-mono tabular-nums">{encounter.rewards?.xp ?? 0} XP, {encounter.rewards?.gold ?? 0} Gold</span></p>
				<CardDetails label="Story">
					<p class="break-words text-xs text-muted-foreground">{encounter.bossTheme}</p>
					<p class="break-words text-sm leading-relaxed text-foreground/90">{encounter.story.intro}</p>
				</CardDetails>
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
