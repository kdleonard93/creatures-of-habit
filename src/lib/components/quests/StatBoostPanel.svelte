<script lang="ts">
	import {
		Card,
		CardContent,
		CardDescription,
		CardHeader,
		CardTitle
	} from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { getSvg } from '$lib/utils/icons';
	import { STAT_MAX } from '$lib/shared/stats';
	import type { CreatureStats } from '$lib/types';

	interface UserStatsWithPoints extends CreatureStats {
		statBoostPoints: number;
		baseStats?: CreatureStats;
		level?: number;
		levelStatPointsEarned?: number;
		levelStatPointsSpent?: number;
		availableLevelPoints?: number;
	}

	type StatPointSource = 'boost' | 'level';

	const strengthIcon = getSvg('muscle-up');
	const dexterityIcon = getSvg('bullseye');
	const constitutionIcon = getSvg('hearts');
	const intelligenceIcon = getSvg('materials-science');
	const wisdomIcon = getSvg('brain');
	const charismaIcon = getSvg('three-friends');

	const { stats, onBoosted } = $props<{
		stats: UserStatsWithPoints;
		onBoosted?: () => void | Promise<void>;
	}>();

	const statInfo = [
		{
			key: 'strength',
			name: 'Strength',
			icon: strengthIcon,
			description: 'Physical power and endurance'
		},
		{
			key: 'dexterity',
			name: 'Dexterity',
			icon: dexterityIcon,
			description: 'Agility and quick reflexes'
		},
		{
			key: 'constitution',
			name: 'Constitution',
			icon: constitutionIcon,
			description: 'Health and stamina'
		},
		{
			key: 'intelligence',
			name: 'Intelligence',
			icon: intelligenceIcon,
			description: 'Knowledge and problem-solving'
		},
		{
			key: 'wisdom',
			name: 'Wisdom',
			icon: wisdomIcon,
			description: 'Intuition and insight'
		},
		{
			key: 'charisma',
			name: 'Charisma',
			icon: charismaIcon,
			description: 'Social skills and persuasion'
		}
	];

	let isUpdating = $state(false);
	let errorMessage = $state('');

	const statBoostPoints = $derived(stats.statBoostPoints ?? 0);
	const availableLevelPoints = $derived(stats.availableLevelPoints ?? 0);
	const levelStatPointsEarned = $derived(stats.levelStatPointsEarned ?? 0);
	const creatureLevel = $derived(stats.level ?? 1);
	const showLevelPool = $derived(levelStatPointsEarned > 0);
	const hasSpendablePoints = $derived(
		statBoostPoints > 0 || (showLevelPool && availableLevelPoints > 0)
	);

	const baseStats = $derived(stats.baseStats ?? (stats as CreatureStats));

	function baseValue(key: string): number {
		return (baseStats[key as keyof CreatureStats] as number) ?? 0;
	}

	function atCap(key: string): boolean {
		return baseValue(key) >= STAT_MAX;
	}

	async function spend(stat: string, source: StatPointSource) {
		if (isUpdating) return;

		isUpdating = true;
		errorMessage = '';

		try {
			const response = await fetch('/api/character/boost-stat', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({ stat, points: 1, source })
			});

			if (!response.ok) {
				let message = 'Failed to spend stat point';
				try {
					const body = await response.json();
					if (body && typeof body.error === 'string') {
						message = body.error;
					}
				} catch {
					// Keep the default message when the body is not JSON.
				}
				throw new Error(message);
			}

			await onBoosted?.();
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : 'Failed to spend stat point';
		} finally {
			isUpdating = false;
		}
	}
</script>

<Card class="w-full">
	<CardHeader class="border-b border-border/70 pb-4">
		<CardTitle class="text-lg">Stat Boost Points</CardTitle>
		<CardDescription>Spend points to permanently increase your creature's stats</CardDescription>
		<div class="flex flex-wrap gap-1.5 pt-2">
			<Badge variant="default" class="font-mono">Quest boost points: {statBoostPoints}</Badge>
			{#if showLevelPool}
				<Badge variant="accent" class="font-mono">
					Level points (level {creatureLevel}): {availableLevelPoints}
				</Badge>
			{/if}
		</div>
	</CardHeader>

	<CardContent class="space-y-3 pt-4">
		{#if errorMessage}
			<div
				role="alert"
				class="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
			>
				{errorMessage}
			</div>
		{/if}

		{#if hasSpendablePoints}
			<div class="space-y-2">
				{#each statInfo as stat}
					<div
						class="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-surface/60 px-3 py-2.5"
					>
						<div class="flex min-w-0 items-center gap-2.5">
							<div class="shrink-0 text-primary [&>svg]:h-5 [&>svg]:w-5">{@html stat.icon}</div>
							<div class="min-w-0">
								<div class="truncate text-sm font-semibold text-foreground">{stat.name}</div>
								<div class="truncate text-xs text-muted-foreground">{stat.description}</div>
							</div>
						</div>
						<div class="flex shrink-0 items-center gap-1.5">
							<Badge variant="secondary" class="font-mono tabular-nums">
								{stats[stat.key as keyof CreatureStats]}
							</Badge>
							<Button
								size="sm"
								class="h-8 px-2.5 font-mono text-xs"
								onclick={() => spend(stat.key, 'boost')}
								disabled={isUpdating || statBoostPoints <= 0 || atCap(stat.key)}
								aria-label={`Spend a quest boost point on ${stat.name}`}
							>
								+1
							</Button>
							{#if showLevelPool}
								<Button
									size="sm"
									variant="outline"
									class="h-8 px-2 font-mono text-xs"
									onclick={() => spend(stat.key, 'level')}
									disabled={isUpdating || availableLevelPoints <= 0 || atCap(stat.key)}
									aria-label={`Spend a level point on ${stat.name}`}
								>
									+1 L
								</Button>
							{/if}
						</div>
					</div>
				{/each}
			</div>
		{:else}
			<div class="rounded-xl border border-dashed border-border bg-surface/40 px-4 py-8 text-center">
				<div class="font-display text-base font-semibold text-foreground">
					No stat points available
				</div>
				<div class="mt-1 text-xs text-muted-foreground">
					Complete quests and level up to earn more points!
				</div>
			</div>
		{/if}

		{#if isUpdating}
			<div class="text-center text-xs text-muted-foreground">Updating stats...</div>
		{/if}
	</CardContent>
</Card>
