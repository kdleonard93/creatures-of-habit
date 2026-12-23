<!-- src/routes/character/details/+page.svelte -->
<script lang="ts">
	import {
		Card,
		CardContent,
		CardDescription,
		CardHeader,
		CardTitle
	} from '$lib/components/ui/card';
	import { raceDefinitions } from '$lib/data/races';
	import { classDefinitions } from '$lib/data/classes';
	import { equipmentDefinitions } from '$lib/data/equipment';
	import { raceIcons } from '$lib/assets/raceIcons';
	import { classIcons } from '$lib/assets/classIcons';
	import type { PageData } from './$types';
	import type {
		CreatureRaceType,
		CreatureClassType,
		CreatureStats,
		EquipmentRecord,
		EnhancedEquipment
	} from '$lib/types';
	import XPBar from '$lib/components/character/XPBar.svelte';
	import MilestonesCard from '$lib/components/character/MilestonesCard.svelte';
	import {
		calculateStatModifier,
		calculateHealth,
		getEffectiveStats,
		getBaseStatCap,
		getAvailableLevelPoints,
		getTotalAvailableStatPoints,
		pickCoreStats
	} from '$lib/shared/stats';
	import { getLevelFromXp } from '$lib/shared/xp/calculations';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { formatGold } from '$lib/shared/economy';
	import {
		Swords,
		Sword,
		Brain,
		Heart,
		Clover,
		Wand,
		Target,
		Coins,
		ShoppingBag
	} from '@lucide/svelte';

	const { data } = $props<{ data: PageData }>();

	const creature = $derived(data.creature);
	const creatureLevel = $derived(creature.level ?? getLevelFromXp(creature.experience));
	const creatureGold = $derived(creature.gold ?? 0);
	const inventoryCount = $derived(
		typeof data.inventoryCount === 'number' ? data.inventoryCount : (data.equipment?.length ?? 0)
	);
	const baseStats = $derived(pickCoreStats(data.stats));
	const raceInfo = $derived(raceDefinitions[creature.race as CreatureRaceType]);
	const classInfo = $derived(classDefinitions[creature.class as CreatureClassType]);

	const equipmentData = $derived((data.equipment as EquipmentRecord[]) || []);

	const activeDays = $derived(typeof data.activeDays === 'number' ? data.activeDays : 0);
	const unlockedMilestoneKeys = $derived(
		(
			(data.unlockedMilestones as Array<{ milestoneKey: string }> | undefined) ?? []
		).map((milestone) => milestone.milestoneKey)
	);

	const characterEquipment = $derived(
		equipmentData.map((item): EnhancedEquipment => {
			const details = equipmentDefinitions[item.itemId];
			return {
				...item,
				name: details?.name || 'Unknown Item',
				details
			};
		})
	);

	const effectiveStats = $derived(
		getEffectiveStats(
			baseStats,
			creature.race as CreatureRaceType,
			creature.class as CreatureClassType,
			characterEquipment.map((item) => ({
				slot: item.slot,
				bonuses: item.details?.bonuses
			}))
		)
	);

	const statModifiers = $derived(
		Object.entries(effectiveStats).reduce(
			(acc, [stat, value]) => {
				acc[stat as keyof typeof effectiveStats] = calculateStatModifier(value);
				return acc;
			},
			{} as Record<keyof typeof effectiveStats, number>
		)
	);

	const health = $derived(
		calculateHealth(
			effectiveStats.constitution,
			creatureLevel,
			creature.class as CreatureClassType
		)
	);

	const storedStats = $derived(
		data.stats as CreatureStats & {
			statBoostPoints?: number;
			levelStatPointsSpent?: number;
		}
	);
	const questBoostPoints = $derived(storedStats.statBoostPoints ?? 0);
	const levelStatPointsSpent = $derived(storedStats.levelStatPointsSpent ?? 0);
	const availableLevelPoints = $derived(
		getAvailableLevelPoints(creatureLevel, levelStatPointsSpent)
	);
	const totalAvailableStatPoints = $derived(
		getTotalAvailableStatPoints(questBoostPoints, creatureLevel, levelStatPointsSpent)
	);
	const baseStatCap = $derived(getBaseStatCap(creatureLevel));

	const statDescriptions = {
		strength: {
			low: 'Struggles with heavy objects',
			medium: 'Can lift their own weight',
			high: 'Could wrestle a bear'
		},
		dexterity: {
			low: 'Occasionally trips on flat surfaces',
			medium: 'Nimble and coordinated',
			high: 'Moves like a shadow'
		},
		constitution: {
			low: 'Gets winded climbing stairs',
			medium: 'Resilient to common ailments',
			high: 'Could survive in the harshest conditions'
		},
		intelligence: {
			low: 'Sometimes forgets their own name',
			medium: 'Quick-witted and knowledgeable',
			high: 'Solves complex puzzles with ease'
		},
		wisdom: {
			low: 'Often makes questionable decisions',
			medium: 'Shows good judgment',
			high: 'Possesses ancient wisdom'
		},
		charisma: {
			low: 'Makes people slightly uncomfortable',
			medium: 'Generally likable',
			high: 'Could charm their way out of anything'
		}
	};

	function getStatDescription(stat: keyof typeof effectiveStats) {
		const value = effectiveStats[stat];
		if (value < 10) return statDescriptions[stat].low;
		if (value < 16) return statDescriptions[stat].medium;
		return statDescriptions[stat].high;
	}

	function getStatTone(stat: keyof typeof effectiveStats) {
		const value = effectiveStats[stat];
		if (value < 10) return 'text-medium';
		if (value < 16) return 'text-muted-foreground';
		return 'text-success';
	}

	function getStatIcon(stat: string) {
		switch (stat) {
			case 'strength':
				return Swords;
			case 'dexterity':
				return Target;
			case 'constitution':
				return Heart;
			case 'intelligence':
				return Wand;
			case 'wisdom':
				return Brain;
			case 'charisma':
				return Clover;
			default:
				return Sword;
		}
	}
</script>

<svelte:head>
	<title>{creature.name} | Creatures of Habit</title>
</svelte:head>

<div class="space-y-8">
	<!-- Hero Banner -->
	<section
		class="rounded-2xl border border-border/90 bg-card p-6 shadow-card sm:p-8"
	>
		<div class="grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
			<div class="space-y-3 lg:col-span-7">
				<div class="flex flex-wrap items-center gap-2.5">
					<h1 class="font-display text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
						{creature.name}
					</h1>
					<Badge variant="default" class="font-mono">Level {creatureLevel}</Badge>
				</div>
				<div class="flex flex-wrap items-center gap-2">
					<span
						class="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1 text-xs font-medium capitalize text-foreground"
					>
						<span class="text-primary [&>svg]:h-4 [&>svg]:w-4">
							{@html raceIcons[creature.race as CreatureRaceType]}
						</span>
						<span>{creature.race}</span>
					</span>
					<span
						class="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1 text-xs font-medium capitalize text-foreground"
					>
						<span class="text-accent [&>svg]:h-4 [&>svg]:w-4">
							{@html classIcons[creature.class as CreatureClassType]}
						</span>
						<span>{creature.class}</span>
					</span>
					<span
						class="inline-flex items-center gap-1.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-1 font-mono text-xs font-semibold text-destructive tabular-nums"
					>
						<Heart class="h-3.5 w-3.5" fill="currentColor" />
						{health} HP
					</span>
					<a
						href="/character/shop"
						class="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-1 font-mono text-xs font-semibold text-amber-700 tabular-nums transition-colors hover:border-amber-500/60 hover:bg-amber-500/15 dark:text-amber-300"
					>
						<Coins class="h-3.5 w-3.5 text-amber-500" />
						{formatGold(creatureGold)} Gold
					</a>
				</div>
				<div class="pt-1">
					<Button href="/character/shop" size="sm" variant="outline" class="gap-1.5">
						<ShoppingBag class="h-3.5 w-3.5" />
						Equipment Shop &amp; Inventory
					</Button>
				</div>
			</div>

			<div class="rounded-xl border border-border/80 bg-surface/60 p-4 lg:col-span-5">
				<XPBar experience={creature.experience} />
			</div>
		</div>
	</section>

	<!-- Main Content Grid -->
	<div class="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
		<!-- Core Attributes -->
		<Card class="overflow-hidden">
			<CardHeader class="border-b border-border/70 bg-surface/40 pb-4">
				<CardTitle>Core Attributes</CardTitle>
				<CardDescription>Effective stats with race, class, and gear</CardDescription>
			</CardHeader>
			<CardContent class="space-y-4 pt-5">
				<div class="space-y-3">
					{#each Object.entries(effectiveStats) as [stat, value]}
						{@const statKey = stat as keyof typeof effectiveStats}
						{@const baseValue = baseStats[statKey]}
						{@const bonusDelta = value - baseValue}
						{@const modifier = statModifiers[statKey]}
						{@const IconComponent = getStatIcon(stat)}
						<div class="rounded-xl border border-border/70 bg-surface/50 p-3.5">
							<div class="flex items-center justify-between gap-2">
								<div class="flex items-center gap-2">
									<IconComponent class="h-4 w-4 text-primary" />
									<h3 class="text-sm font-semibold capitalize text-foreground">{stat}</h3>
								</div>
								<div class="font-mono tabular-nums">
									<span class="text-lg font-bold text-foreground">{value}</span>
									<span
										class="ml-1 text-xs font-semibold {modifier >= 0
											? 'text-success'
											: 'text-destructive'}"
									>
										({modifier >= 0 ? '+' : ''}{modifier})
									</span>
								</div>
							</div>
							<div class="mt-1 flex items-center justify-between gap-2 text-xs">
								<span class={getStatTone(statKey)}>
									{getStatDescription(statKey)}
								</span>
								<span class="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
									Base {baseValue}{#if bonusDelta > 0} <span class="text-success">+{bonusDelta}</span>{/if}
								</span>
							</div>
						</div>
					{/each}
				</div>

				<!-- Unified Stat Points Summary -->
				<div class="space-y-2.5 border-t border-border/70 pt-4">
					<h3 class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
						Stat Points
					</h3>
					<div class="flex items-center justify-between text-sm">
						<span class="text-muted-foreground">Available stat points</span>
						<span class="font-mono font-semibold text-foreground tabular-nums">
							{totalAvailableStatPoints}
						</span>
					</div>
					<div class="flex items-center justify-between text-xs text-muted-foreground">
						<span>Base stat cap (Level {creatureLevel})</span>
						<span class="font-mono tabular-nums">{baseStatCap}</span>
					</div>
					{#if questBoostPoints > 0 && availableLevelPoints > 0}
						<p class="text-xs text-muted-foreground">
							{questBoostPoints} from quests, {availableLevelPoints} from leveling
						</p>
					{/if}
					{#if totalAvailableStatPoints > 0}
						<Button href="/quests" size="sm" class="mt-1 w-full">Spend stat points</Button>
					{/if}
				</div>
			</CardContent>
		</Card>

		<!-- Character Details -->
		<Card class="overflow-hidden">
			<CardHeader class="border-b border-border/70 bg-surface/40 pb-4">
				<CardTitle>Character Details</CardTitle>
				<CardDescription>Lineage, class features, and background</CardDescription>
			</CardHeader>
			<CardContent class="space-y-6 pt-5">
				<div>
					<h3 class="flex items-center gap-2 font-display text-lg font-semibold text-foreground">
						{@html raceIcons[creature.race as CreatureRaceType]}
						<span class="capitalize">{creature.race}</span>
					</h3>
					<p class="mt-1 text-sm leading-relaxed text-muted-foreground">{raceInfo.description}</p>

					<div class="mt-3.5">
						<h4 class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
							Racial Abilities
						</h4>
						<ul class="mt-2 space-y-2">
							{#each raceInfo.abilities as ability}
								<li class="rounded-xl border border-border/70 bg-surface/60 p-3 text-sm">
									<span class="block font-semibold text-foreground">{ability.name}</span>
									<span class="text-xs leading-relaxed text-muted-foreground">
										{ability.description}
									</span>
								</li>
							{/each}
						</ul>
					</div>
				</div>

				<div class="border-t border-border/70 pt-5">
					<h3 class="flex items-center gap-2 font-display text-lg font-semibold text-foreground">
						{@html classIcons[creature.class as CreatureClassType]}
						<span class="capitalize">{creature.class}</span>
					</h3>
					<p class="mt-1 text-sm leading-relaxed text-muted-foreground">{classInfo.description}</p>

					<div class="mt-3.5">
						<h4 class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
							Class Abilities
						</h4>
						<ul class="mt-2 space-y-2">
							{#each classInfo?.abilities ?? [] as ability}
								{@const locked = creatureLevel < ability.levelRequired}
								<li
									class="rounded-xl border p-3 text-sm {locked
										? 'border-border/60 bg-muted/40'
										: 'border-border/70 bg-surface/60'}"
								>
									<div class="flex items-center justify-between gap-2">
										<span class="font-semibold text-foreground">{ability.name}</span>
										{#if locked}
											<Badge variant="outline" class="font-mono text-[11px]">
												Lvl {ability.levelRequired}
											</Badge>
										{/if}
									</div>
									<span class="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
										{ability.description}
									</span>
								</li>
							{/each}
						</ul>
					</div>
				</div>

				{#if creature.background || creature.customBackground}
					<div class="border-t border-border/70 pt-5">
						<h3 class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
							Background
						</h3>
						{#if creature.customBackground}
							<p class="mt-1.5 text-sm leading-relaxed text-muted-foreground">
								{creature.customBackground}
							</p>
						{:else}
							<p class="mt-1.5 font-semibold text-foreground">{creature.background}</p>
							<p class="mt-1 text-xs leading-relaxed text-muted-foreground">
								{raceInfo?.backgroundOptions?.find((b) => b.title === creature.background)
									?.description}
							</p>
						{/if}
					</div>
				{/if}
			</CardContent>
		</Card>

		<!-- Equipment and Skills -->
		<Card class="overflow-hidden">
			<CardHeader class="border-b border-border/70 bg-surface/40 pb-4">
				<CardTitle>Equipment & Skills</CardTitle>
				<CardDescription>Vitality, gear bonuses, and proficiencies</CardDescription>
			</CardHeader>
			<CardContent class="space-y-6 pt-5">
				<!-- Health -->
				<div class="rounded-xl border border-destructive/30 bg-destructive/10 p-4">
					<div class="flex items-center justify-between">
						<h3 class="flex items-center gap-2 text-sm font-semibold text-destructive">
							<Heart class="h-4 w-4" fill="currentColor" />
							Health
						</h3>
						<span class="font-mono text-2xl font-bold text-destructive tabular-nums">{health}</span>
					</div>
					<p class="mt-1 text-xs text-muted-foreground">
						{#if health < 20}
							Fragile as a glass figurine
						{:else if health < 40}
							Sturdy enough for most challenges
						{:else}
							Tough as ancient dragonhide
						{/if}
					</p>
				</div>

				<!-- Equipment -->
				<div>
					<div class="mb-2.5 flex items-center justify-between gap-2">
						<h3 class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
							Equipped Gear
						</h3>
						<span class="font-mono text-xs text-muted-foreground tabular-nums">
							{inventoryCount} owned
						</span>
					</div>
					<div class="space-y-2">
						{#each characterEquipment as item}
							<div
								class="flex flex-col gap-1.5 rounded-xl border border-border/70 bg-surface/60 p-3"
							>
								<div class="flex items-center justify-between gap-2">
									<span class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
										{item.slot}
									</span>
									<span class="text-sm font-semibold text-foreground">{item.name}</span>
								</div>
								{#if item.details?.bonuses}
									<div class="flex flex-wrap gap-1.5">
										{#each Object.entries(item.details.bonuses) as [stat, bonus]}
											<Badge variant="default" class="font-mono capitalize">+{bonus} {stat}</Badge>
										{/each}
									</div>
								{/if}
							</div>
						{:else}
							<p class="text-sm italic text-muted-foreground">No equipment equipped yet</p>
						{/each}
					</div>
					<Button href="/character/shop" size="sm" variant="outline" class="mt-3 w-full gap-1.5">
						<ShoppingBag class="h-3.5 w-3.5" />
						Manage Inventory &amp; Buy Gear
					</Button>
				</div>

				<!-- Skills -->
				<div class="border-t border-border/70 pt-5">
					<h3 class="mb-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
						Skills
					</h3>
					<div class="flex flex-wrap gap-1.5">
						{#each classInfo.startingSkills as skill}
							<Badge variant="secondary" class="capitalize">{skill}</Badge>
						{/each}
					</div>
				</div>

				<!-- Racial Bonuses -->
				<div class="border-t border-border/70 pt-5">
					<h3 class="mb-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
						Racial Bonuses
					</h3>
					<div class="flex flex-wrap gap-1.5">
						{#each Object.entries(raceInfo.statBonuses) as [stat, bonus]}
							<Badge variant="success" class="font-mono capitalize">+{bonus} {stat}</Badge>
						{/each}
					</div>
				</div>

				<!-- Class Affinities -->
				<div class="border-t border-border/70 pt-5">
					<h3 class="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
						Class Affinities
					</h3>
					<p class="mb-2.5 text-xs text-muted-foreground">
						Your class excels with these attributes:
					</p>
					<div class="flex flex-wrap gap-1.5">
						{#each classInfo.primaryStats as stat}
							<Badge variant="accent" class="capitalize">{stat}</Badge>
						{/each}
					</div>
				</div>
			</CardContent>
		</Card>
	</div>

	<MilestonesCard {activeDays} unlockedKeys={unlockedMilestoneKeys} />
</div>
