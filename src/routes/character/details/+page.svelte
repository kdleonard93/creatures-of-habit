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
	import {
		calculateStatModifier,
		calculateHealth,
		applyRacialBonuses,
		getClassStatModifiers,
		getLevelStatPoints,
		getAvailableLevelPoints
	} from '$lib/client/xp';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { Swords, Sword, Brain, Heart, Clover, Wand, Target } from '@lucide/svelte';

	const { data } = $props<{ data: PageData }>();

	let creature = $derived(data.creature);
	let baseStats = $derived(data.stats as CreatureStats);
	let raceInfo = $derived(raceDefinitions[creature.race as CreatureRaceType]);
	let classInfo = $derived(classDefinitions[creature.class as CreatureClassType]);

	let equipmentData = $derived((data.equipment as EquipmentRecord[]) || []);

	let characterEquipment = $derived(
		equipmentData.map((item): EnhancedEquipment => {
			const details = equipmentDefinitions[item.itemId];
			return {
				...item,
				name: details?.name || 'Unknown Item',
				details
			};
		})
	);

	let statsWithRace = $derived(applyRacialBonuses(baseStats, creature.race as CreatureRaceType));
	let classModifiers = $derived(getClassStatModifiers(creature.class as CreatureClassType));

	let equipmentBonuses = $derived(
		characterEquipment.reduce(
			(bonuses: Partial<CreatureStats>, item: EnhancedEquipment) => {
				if (item.details?.bonuses) {
					Object.entries(item.details.bonuses).forEach(([stat, bonus]) => {
						const statKey = stat as keyof CreatureStats;
						bonuses[statKey] = (bonuses[statKey] || 0) + (bonus as number);
					});
				}
				return bonuses;
			},
			{} as Partial<CreatureStats>
		)
	);

	let effectiveStats = $derived({
		strength:
			statsWithRace.strength + (classModifiers.strength || 0) + (equipmentBonuses.strength || 0),
		dexterity:
			statsWithRace.dexterity + (classModifiers.dexterity || 0) + (equipmentBonuses.dexterity || 0),
		constitution:
			statsWithRace.constitution +
			(classModifiers.constitution || 0) +
			(equipmentBonuses.constitution || 0),
		intelligence:
			statsWithRace.intelligence +
			(classModifiers.intelligence || 0) +
			(equipmentBonuses.intelligence || 0),
		wisdom: statsWithRace.wisdom + (classModifiers.wisdom || 0) + (equipmentBonuses.wisdom || 0),
		charisma:
			statsWithRace.charisma + (classModifiers.charisma || 0) + (equipmentBonuses.charisma || 0)
	});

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
			creature.level,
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
	const levelStatPointsEarned = $derived(getLevelStatPoints(creature.level));
	const availableLevelPoints = $derived(
		getAvailableLevelPoints(creature.level, levelStatPointsSpent)
	);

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
					<h1 class="font-display text-3xl font-bold capitalize tracking-tight text-foreground sm:text-4xl">
						{creature.name}
					</h1>
					<Badge variant="default" class="font-mono">Level {creature.level}</Badge>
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
						{@const modifier = statModifiers[stat as keyof typeof effectiveStats]}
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
							<p class="mt-1 text-xs {getStatTone(stat as keyof typeof effectiveStats)}">
								{getStatDescription(stat as keyof typeof effectiveStats)}
							</p>
						</div>
					{/each}
				</div>

				<!-- Stat Point Pools -->
				<div class="space-y-2.5 border-t border-border/70 pt-4">
					<h3 class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
						Stat Points
					</h3>
					<div class="flex items-center justify-between text-sm">
						<span class="text-muted-foreground">Quest boost points</span>
						<span class="font-mono font-semibold text-foreground tabular-nums">
							{questBoostPoints}
						</span>
					</div>
					{#if levelStatPointsEarned > 0}
						<div class="flex items-center justify-between text-sm">
							<span class="text-muted-foreground">Level points (level {creature.level})</span>
							<span class="font-mono font-semibold text-foreground tabular-nums">
								{availableLevelPoints} available of {levelStatPointsEarned}
							</span>
						</div>
					{/if}
					{#if questBoostPoints > 0 || availableLevelPoints > 0}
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
							{#each classInfo.abilities as ability}
								{@const locked = creature.level < ability.levelRequired}
								<li
									class="rounded-xl border p-3 text-sm {locked
										? 'border-border/50 bg-muted/40 opacity-70'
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

				{#if creature.background}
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
								{raceInfo.backgroundOptions.find((b) => b.title === creature.background)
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
					<h3 class="mb-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
						Equipment
					</h3>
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
							<p class="text-sm italic text-muted-foreground">No equipment found</p>
						{/each}
					</div>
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
</div>
