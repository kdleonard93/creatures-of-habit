<script lang="ts">
	import { fly, scale } from 'svelte/transition';
	import { Bell } from '@lucide/svelte';
	import { notifications } from '$lib/notifications/NotificationStore';
	import HabitNotification from '$lib/components/habits/HabitNotification.svelte';
	import { Button } from '$lib/components/ui/button';
	import type { Notifications } from '$lib/types';
	import { notificationManager } from '$lib/notifications/NotificationManager';

	let showPanel = $state(false);
	let localNotifications = $state<Notifications[]>([]);
	let wrapperEl: HTMLDivElement | undefined = $state();

	$effect(() => {
		const unsubscribe = notifications.subscribe((value) => {
			localNotifications = value;
		});
		return () => unsubscribe();
	});

	function handleWindowClick(event: MouseEvent) {
		if (showPanel && wrapperEl && !wrapperEl.contains(event.target as Node)) {
			showPanel = false;
		}
	}

	function dismissNotification(id: string) {
		notificationManager.dismissNotification(id);
	}

	function clearAllNotifications() {
		notificationManager.dismissAllNotifications();
	}

	export { notificationManager };
</script>

<svelte:window onclick={handleWindowClick} />

<div class="relative" bind:this={wrapperEl}>
	<Button
		variant="outline"
		size="icon"
		class="relative h-9 w-9"
		aria-label="Notifications"
		aria-expanded={showPanel}
		on:click={() => (showPanel = !showPanel)}
	>
		<Bell class="h-4 w-4" />
		{#if localNotifications.length > 0}
			<span
				class="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 font-mono text-[10px] font-bold text-primary-foreground"
				in:scale={{ duration: 180 }}
			>
				{localNotifications.length}
			</span>
		{/if}
	</Button>

	{#if showPanel}
		<div
			class="absolute right-0 top-full z-50 mt-2 w-80 rounded-xl border border-border bg-popover p-2 text-popover-foreground shadow-card"
			in:fly={{ y: -8, duration: 180 }}
			out:fly={{ y: -8, duration: 130 }}
		>
			<div class="flex items-center justify-between border-b border-border/80 px-2.5 py-2">
				<h3 class="text-sm font-semibold">Notifications</h3>
				{#if localNotifications.length > 0}
					<Button variant="ghost" size="sm" on:click={clearAllNotifications}>Clear all</Button>
				{/if}
			</div>

			<div class="max-h-96 overflow-y-auto p-1.5">
				{#if localNotifications.length === 0}
					<p class="py-6 text-center text-sm text-muted-foreground">No notifications</p>
				{:else}
					{#each localNotifications as notification (notification.id)}
						<HabitNotification {notification} onDismiss={dismissNotification} />
					{/each}
				{/if}
			</div>
		</div>
	{/if}
</div>
