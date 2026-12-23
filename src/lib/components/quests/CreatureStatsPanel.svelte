<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { Card, CardContent, CardHeader, CardTitle } from '$lib/components/ui/card';
	import StatBoostPanel from '$lib/components/quests/StatBoostPanel.svelte';
	import { getSvg } from '$lib/utils/icons';
	import type { CreatureStats } from '$lib/types';

	const {
		stats,
		availablePoints,
		startSpending = false,
		onBoosted
	} = $props<{
		stats: CreatureStats & { statBoostPoints: number };
		availablePoints: number;
		startSpending?: boolean;
		onBoosted?: () => void | Promise<void>;
	}>();

	const STATS: Array<{ key: keyof CreatureStats; label: string; icon: string }> = [
		{ key: 'strength', label: 'STR', icon: getSvg('muscle-up') },
		{ key: 'dexterity', label: 'DEX', icon: getSvg('bullseye') },
		{ key: 'constitution', label: 'CON', icon: getSvg('hearts') },
		{ key: 'intelligence', label: 'INT', icon: getSvg('materials-science') },
		{ key: 'wisdom', label: 'WIS', icon: getSvg('brain') },
		{ key: 'charisma', label: 'CHA', icon: getSvg('three-friends') }
	];

	let spending = $state(false);
</script>

{#if availablePoints > 0 && (startSpending || spending)}
	<StatBoostPanel {stats} {onBoosted} />
{:else}
	<Card>
		<CardHeader class="border-b border-border/70 pb-4">
			<CardTitle class="text-lg">Your Creature Stats</CardTitle>
		</CardHeader>
		<CardContent class="space-y-4 pt-5">
			<div class="grid grid-cols-2 gap-2.5 text-sm">
				{#each STATS as item (item.key)}
					<div
						class="flex items-center justify-between rounded-xl border border-border/70 bg-surface/60 px-3 py-2.5"
					>
						<span
							class="flex items-center gap-1.5 text-xs font-medium text-muted-foreground [&>svg]:h-4 [&>svg]:w-4 [&>svg]:text-primary"
						>
							{@html item.icon}
							{item.label}
						</span>
						<span class="font-mono text-base font-bold text-foreground tabular-nums">
							{stats[item.key]}
						</span>
					</div>
				{/each}
			</div>
			{#if availablePoints > 0}
				<Button onclick={() => (spending = true)} variant="outline" class="w-full">
					Spend Stat Points ({availablePoints})
				</Button>
			{/if}
		</CardContent>
	</Card>
{/if}
