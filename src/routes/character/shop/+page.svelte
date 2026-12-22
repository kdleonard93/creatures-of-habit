<script lang="ts">
	import { onMount } from 'svelte';
	import { dev } from '$app/environment';
	import { refreshPageData } from '$lib/client/invalidate';
	import type { PageData } from './$types';
	import type {
		CreatureStats,
		EnhancedEquipment,
		EquipmentSlot,
		EquipmentTier
	} from '$lib/types';
	import { EQUIPMENT_SLOTS, formatGold } from '$lib/shared/economy';
	import { extractApiError } from '$lib/client/habitActions';
	import {
		Card,
		CardContent,
		CardDescription,
		CardHeader,
		CardTitle
	} from '$lib/components/ui/card';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { toast } from 'svelte-sonner';
	import {
		ArrowLeft,
		Check,
		Coins,
		Gem,
		Lock,
		Shield,
		ShoppingBag,
		Sparkles,
		Sword
	} from '@lucide/svelte';

	const { data }: { data: PageData } = $props();

	// Track optimistic/API overrides tied to the current loader snapshot so SSR
	// renders real Gold, stats, and inventory immediately and invalidateAll() resets cleanly.
	// Use $state.raw so `source` keeps its exact reference identity for `=== data`.
	let localState = $state.raw<{
		source: PageData;
		gold: number;
		baseStats: CreatureStats;
		effectiveStats: CreatureStats;
		inventory: EnhancedEquipment[];
	} | null>(null);

	const gold = $derived(localState?.source === data ? localState.gold : data.creature.gold);
	const baseStats = $derived(localState?.source === data ? localState.baseStats : data.baseStats);
	const effectiveStats = $derived(
		localState?.source === data ? localState.effectiveStats : data.effectiveStats
	);
	const inventory = $derived(localState?.source === data ? localState.inventory : data.inventory);

	let selectedSlot = $state<'all' | EquipmentSlot>('all');
	let onlyEligibleClass = $state(true);
	let busyItemId = $state<string | null>(null);

	const ownedMap = $derived.by(() => {
		const map = new Map<string, EnhancedEquipment>();
		for (const item of inventory) {
			map.set(item.itemId, item);
		}
		return map;
	});

	const equippedBySlot = $derived.by(() => {
		const map: Record<EquipmentSlot, EnhancedEquipment | null> = {
			weapon: null,
			armor: null,
			accessory: null
		};
		for (const item of inventory) {
			if (item.equipped === 1 && item.slot in map) {
				map[item.slot] = item;
			}
		}
		return map;
	});

	const filteredCatalog = $derived(
		data.catalog
			.map((item) => {
				const ownedRow = ownedMap.get(item.id);
				const owned = Boolean(ownedRow);
				const equipped = ownedRow?.equipped === 1;
				return {
					...item,
					owned,
					equipped,
					canAfford: !owned && item.classEligible && gold >= item.price
				};
			})
			.filter((item) => {
				if (selectedSlot !== 'all' && item.slot !== selectedSlot) return false;
				if (onlyEligibleClass && !item.classEligible) return false;
				return true;
			})
	);

	const sortedInventory = $derived(
		[...inventory].sort((a, b) => {
			if (a.equipped !== b.equipped) return b.equipped - a.equipped;
			const slotDiff = EQUIPMENT_SLOTS.indexOf(a.slot) - EQUIPMENT_SLOTS.indexOf(b.slot);
			if (slotDiff !== 0) return slotDiff;
			return a.name.localeCompare(b.name);
		})
	);

	function getSlotIcon(slot: EquipmentSlot) {
		switch (slot) {
			case 'weapon':
				return Sword;
			case 'armor':
				return Shield;
			case 'accessory':
				return Gem;
		}
	}

	function getTierBadgeClass(tier: EquipmentTier): string {
		switch (tier) {
			case 'common':
				return 'border-border bg-muted/60 text-muted-foreground';
			case 'uncommon':
				return 'border-success/40 bg-success/15 text-success';
			case 'rare':
				return 'border-accent/40 bg-accent/15 text-accent';
			case 'epic':
				return 'border-amber-500/45 bg-amber-500/15 text-amber-700 dark:text-amber-300';
		}
	}

	async function buyItem(itemId: string) {
		if (busyItemId !== null) return;
		busyItemId = itemId;
		try {
			const response = await fetch('/api/character/equipment/buy', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ itemId })
			});

			if (!response.ok) {
				throw new Error(await extractApiError(response, 'Failed to buy item'));
			}

			const result = (await response.json()) as {
				item: { name: string };
				gold: number;
				autoEquipped: boolean;
				baseStats: CreatureStats;
				effectiveStats: CreatureStats;
				inventory: EnhancedEquipment[];
			};

			localState = {
				source: data,
				gold: result.gold,
				baseStats: result.baseStats,
				effectiveStats: result.effectiveStats,
				inventory: result.inventory
			};

			toast.success(
				result.autoEquipped
					? `Purchased and equipped ${result.item.name}!`
					: `Purchased ${result.item.name}! Equip it anytime from your inventory.`
			);
			refreshPageData();
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to purchase item');
		} finally {
			busyItemId = null;
		}
	}

	async function toggleEquip(itemId: string, equip: boolean) {
		if (busyItemId !== null) return;
		busyItemId = itemId;
		try {
			const response = await fetch('/api/character/equipment/equip', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ itemId, equipped: equip })
			});

			if (!response.ok) {
				throw new Error(await extractApiError(response, 'Failed to update equipment'));
			}

			const result = (await response.json()) as {
				item: { name: string };
				equipped: boolean;
				baseStats: CreatureStats;
				effectiveStats: CreatureStats;
				inventory: EnhancedEquipment[];
			};

			localState = {
				source: data,
				gold,
				baseStats: result.baseStats,
				effectiveStats: result.effectiveStats,
				inventory: result.inventory
			};

			toast.success(
				result.equipped ? `Equipped ${result.item.name}` : `Unequipped ${result.item.name}`
			);
			refreshPageData();
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Failed to update equipment');
		} finally {
			busyItemId = null;
		}
	}

	onMount(() => {
		if (!dev) return;
		const onDevAction = () => {
			refreshPageData();
		};
		window.addEventListener('dev:toolbar-action', onDevAction);
		return () => {
			window.removeEventListener('dev:toolbar-action', onDevAction);
		};
	});
</script>

<svelte:head>
	<title>Equipment Shop | Creatures of Habit</title>
</svelte:head>

<div class="space-y-8">
	<!-- Top Banner -->
	<section class="rounded-2xl border border-border/90 bg-card p-6 shadow-card sm:p-8">
		<div class="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
			<div class="space-y-2">
				<div class="flex flex-wrap items-center gap-2">
					<Button href="/character/details" variant="ghost" size="sm" class="-ml-2 gap-1.5">
						<ArrowLeft class="h-4 w-4" />
						Character Sheet
					</Button>
				</div>
				<h1 class="font-display text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
					Equipment Shop
				</h1>
				<p class="max-w-2xl text-sm text-muted-foreground">
					Spend Gold earned from habits and daily quests to upgrade
					<span class="font-semibold text-foreground">{data.creature.name}</span>'s gear. Equipped
					bonuses count directly toward quest stat checks.
				</p>
			</div>

			<div
				class="flex items-center gap-3 self-start rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 lg:self-center"
			>
				<Coins class="h-6 w-6 text-amber-500" />
				<div>
					<p class="text-[11px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-300">
						Available Gold
					</p>
					<p
						class="font-mono text-2xl font-bold text-foreground tabular-nums"
						data-testid="shop-gold-balance"
					>
						{formatGold(gold)}
					</p>
				</div>
			</div>
		</div>

		<!-- Live Base vs Effective Stats Bar -->
		<div class="mt-6 border-t border-border/70 pt-5">
			<div class="mb-2.5 flex items-center justify-between gap-2">
				<h2 class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
					Live Effective Stats (Base + Race + Class + Equipped Gear)
				</h2>
				<Badge variant="secondary" class="capitalize">
					{data.creature.class} &middot; Lvl {data.creature.level}
				</Badge>
			</div>
			<div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
				{#each Object.entries(effectiveStats) as [stat, value]}
					{@const statKey = stat as keyof CreatureStats}
					{@const baseVal = baseStats[statKey]}
					{@const bonus = value - baseVal}
					<div class="rounded-xl border border-border/70 bg-surface/60 px-3 py-2.5">
						<div class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
							{stat.slice(0, 3)}
						</div>
						<div class="mt-0.5 flex items-baseline justify-between gap-1 font-mono tabular-nums">
							<span class="text-lg font-bold text-foreground">{value}</span>
							<span class="text-[11px] text-muted-foreground">
								{baseVal}{#if bonus > 0}<span class="text-success">+{bonus}</span>{/if}
							</span>
						</div>
					</div>
				{/each}
			</div>
		</div>
	</section>

	<!-- Equipped Loadout -->
	<section class="space-y-3">
		<h2 class="font-display text-xl font-bold text-foreground">Equipped Loadout</h2>
		<div class="grid grid-cols-1 gap-4 md:grid-cols-3">
			{#each EQUIPMENT_SLOTS as slot}
				{@const equippedItem = equippedBySlot[slot]}
				{@const SlotIcon = getSlotIcon(slot)}
				<Card class="overflow-hidden">
					<CardHeader class="border-b border-border/70 bg-surface/40 py-3.5">
						<div class="flex items-center justify-between gap-2">
							<div class="flex items-center gap-2">
								<SlotIcon class="h-4 w-4 text-primary" />
								<CardTitle class="text-sm uppercase tracking-wider">{slot}</CardTitle>
							</div>
							{#if equippedItem?.details?.tier}
								<span
									class="rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider {getTierBadgeClass(
										equippedItem.details.tier
									)}"
								>
									{equippedItem.details.tier}
								</span>
							{/if}
						</div>
					</CardHeader>
					<CardContent class="space-y-3 pt-4">
						{#if equippedItem}
							<div>
								<p class="font-semibold text-foreground">{equippedItem.name}</p>
								{#if equippedItem.details?.description}
									<p class="mt-0.5 text-xs text-muted-foreground">
										{equippedItem.details.description}
									</p>
								{/if}
							</div>
							{#if equippedItem.details?.bonuses}
								<div class="flex flex-wrap gap-1.5">
									{#each Object.entries(equippedItem.details.bonuses) as [stat, bonus]}
										<Badge variant="success" class="font-mono capitalize">+{bonus} {stat}</Badge>
									{/each}
								</div>
							{/if}
							<Button
								variant="outline"
								size="sm"
								class="w-full"
								disabled={busyItemId !== null}
								aria-label={`Unequip ${equippedItem.name}`}
								on:click={() => toggleEquip(equippedItem.itemId, false)}
							>
								{busyItemId === equippedItem.itemId ? 'Updating...' : 'Unequip'}
							</Button>
						{:else}
							<p class="py-3 text-sm italic text-muted-foreground">
								No {slot} equipped. Buy or equip one below.
							</p>
						{/if}
					</CardContent>
				</Card>
			{/each}
		</div>
	</section>

	<!-- Owned Inventory -->
	<Card>
		<CardHeader class="border-b border-border/70 pb-4">
			<div class="flex items-center justify-between gap-2">
				<div>
					<CardTitle class="text-xl">Your Inventory</CardTitle>
					<CardDescription>Swap owned gear into your active slots at any time</CardDescription>
				</div>
				<Badge variant="secondary" class="font-mono">{inventory.length} {inventory.length === 1 ? 'item' : 'items'}</Badge>
			</div>
		</CardHeader>
		<CardContent class="pt-5">
			{#if sortedInventory.length > 0}
				<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
					{#each sortedInventory as item (item.id)}
						{@const isEquipped = item.equipped === 1}
						<div
							class="flex flex-col justify-between gap-3 rounded-xl border p-4 {isEquipped
								? 'border-primary/40 bg-primary/5'
								: 'border-border/70 bg-surface/50'}"
						>
							<div class="space-y-2">
								<div class="flex items-center justify-between gap-2">
									<span class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
										{item.slot}
									</span>
									{#if item.details?.tier}
										<span
											class="rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider {getTierBadgeClass(
												item.details.tier
											)}"
										>
											{item.details.tier}
										</span>
									{/if}
								</div>
								<h3 class="font-semibold text-foreground">{item.name}</h3>
								{#if item.details?.bonuses}
									<div class="flex flex-wrap gap-1.5">
										{#each Object.entries(item.details.bonuses) as [stat, bonus]}
											<Badge variant="default" class="font-mono text-[11px] capitalize">
												+{bonus} {stat}
											</Badge>
										{/each}
									</div>
								{/if}
							</div>

							<div class="pt-1">
								{#if isEquipped}
									<Button
										variant="outline"
										size="sm"
										class="w-full gap-1.5"
										disabled={busyItemId !== null}
										aria-label={`Unequip ${item.name}`}
										on:click={() => toggleEquip(item.itemId, false)}
									>
										<Check class="h-3.5 w-3.5 text-success" />
										Equipped (Unequip)
									</Button>
								{:else}
									<Button
										variant="default"
										size="sm"
										class="w-full"
										disabled={busyItemId !== null}
										aria-label={`Equip ${item.name}`}
										on:click={() => toggleEquip(item.itemId, true)}
									>
										{busyItemId === item.itemId ? 'Equipping...' : 'Equip'}
									</Button>
								{/if}
							</div>
						</div>
					{/each}
				</div>
			{:else}
				<p class="py-4 text-center text-sm text-muted-foreground">
					Your inventory is empty. Complete habits and daily quests to earn Gold and buy your first gear below.
				</p>
			{/if}
		</CardContent>
	</Card>

	<!-- Shop Catalog -->
	<Card>
		<CardHeader class="border-b border-border/70 pb-5">
			<div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
				<div>
					<CardTitle class="flex items-center gap-2 text-xl">
						<ShoppingBag class="h-5 w-5 text-primary" />
						Shop Catalog
					</CardTitle>
					<CardDescription>
						Weapons, armor, and universal accessories to boost your quest stat checks
					</CardDescription>
				</div>

				<div class="flex flex-wrap items-center gap-2">
					{#each ['all', ...EQUIPMENT_SLOTS] as slotOption}
						<Button
							size="sm"
							variant={selectedSlot === slotOption ? 'default' : 'outline'}
							class="capitalize"
							aria-pressed={selectedSlot === slotOption}
							on:click={() => (selectedSlot = slotOption as 'all' | EquipmentSlot)}
						>
							{slotOption}
						</Button>
					{/each}
					<label
						class="ml-1 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-surface/60 px-3 py-1.5 text-xs font-medium text-foreground"
					>
						<input
							type="checkbox"
							bind:checked={onlyEligibleClass}
							class="h-3.5 w-3.5 accent-primary"
						/>
						<span>My class only</span>
					</label>
				</div>
			</div>
		</CardHeader>
		<CardContent class="pt-6">
			{#if filteredCatalog.length > 0}
				<div class="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
					{#each filteredCatalog as item (item.id)}
						{@const SlotIcon = getSlotIcon(item.slot)}
						<div
							class="flex flex-col justify-between gap-4 rounded-xl border border-border/80 bg-surface/50 p-4 transition-colors hover:border-border"
						>
							<div class="space-y-2.5">
								<div class="flex items-center justify-between gap-2">
									<span
										class="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground"
									>
										<SlotIcon class="h-3.5 w-3.5 text-primary" />
										{item.slot}
									</span>
									<span
										class="rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider {getTierBadgeClass(
											item.tier
										)}"
									>
										{item.tier}
									</span>
								</div>

								<div>
									<h3 class="font-display text-base font-bold text-foreground">{item.name}</h3>
									<p class="mt-1 text-xs leading-relaxed text-muted-foreground">
										{item.description}
									</p>
								</div>

								<div class="flex flex-wrap gap-1.5">
									{#each Object.entries(item.bonuses) as [stat, bonus]}
										<Badge variant="default" class="font-mono text-[11px] capitalize">
											+{bonus} {stat}
										</Badge>
									{/each}
									{#if item.classRestrictions && item.classRestrictions.length > 0}
										<Badge variant="outline" class="text-[11px] capitalize">
											{item.classRestrictions.join(' / ')}
										</Badge>
									{:else}
										<Badge variant="secondary" class="text-[11px]">All Classes</Badge>
									{/if}
								</div>
							</div>

							<div class="flex items-center justify-between gap-3 border-t border-border/60 pt-3">
								<span class="inline-flex items-center gap-1 font-mono text-sm font-bold text-amber-600 tabular-nums dark:text-amber-300">
									<Coins class="h-4 w-4 text-amber-500" />
									{formatGold(item.price)}
								</span>

								{#if item.equipped}
									<Badge variant="success" class="gap-1">
										<Check class="h-3 w-3" />
										Equipped
									</Badge>
								{:else if item.owned}
									<Button
										size="sm"
										variant="outline"
										disabled={busyItemId !== null}
										aria-label={`Equip ${item.name}`}
										on:click={() => toggleEquip(item.id, true)}
									>
										{busyItemId === item.id ? 'Equipping...' : 'Equip'}
									</Button>
								{:else if !item.classEligible}
									<Button size="sm" variant="outline" disabled class="gap-1">
										<Lock class="h-3.5 w-3.5" />
										Class Locked
									</Button>
								{:else if !item.canAfford}
									<Button size="sm" variant="outline" disabled>
										Need {formatGold(item.price - gold)}g more
									</Button>
								{:else}
									<Button
										size="sm"
										variant="default"
										class="gap-1.5"
										disabled={busyItemId !== null}
										aria-label={`Buy ${item.name}`}
										on:click={() => buyItem(item.id)}
									>
										<Sparkles class="h-3.5 w-3.5" />
										{busyItemId === item.id ? 'Buying...' : 'Buy'}
									</Button>
								{/if}
							</div>
						</div>
					{/each}
				</div>
			{:else}
				<p class="py-8 text-center text-sm text-muted-foreground">
					No equipment matches your current filter.
				</p>
			{/if}
		</CardContent>
	</Card>
</div>
