<script lang="ts">
	import '../app.css';
	import Header from '$lib/components/Header.svelte';
	import Footer from '$lib/components/Footer.svelte';
	import { Toaster } from 'svelte-sonner';
	import type { Snippet } from 'svelte';
	import type { LayoutData } from './$types';
	import { browser, dev } from '$app/environment';
	import { syncAnalyticsIdentity } from '$lib/client/analytics';
	import { initTheme, theme } from '$lib/client/theme';
	import { syncBrowserTimeZone } from '$lib/client/timezone';
	import { notificationManager } from '$lib/notifications/NotificationManager';

	const { data, children }: { data: LayoutData; children?: Snippet } = $props();

	let timezoneSyncAttempted = false;
	let themeInitialized = false;
	let restoredForUserId: string | null = null;
	let restoredHabitStateKey: string | null = null;

	$effect(() => {
		if (!browser || themeInitialized) return;
		themeInitialized = true;
		initTheme();
	});

	$effect(() => {
		if (!browser) return;
		syncAnalyticsIdentity(data.user ?? null);
	});

	$effect(() => {
		// Sync the browser's IANA time zone to the server once so scheduling,
		// daily quests, and the daily tracker use the user's local day.
		// Pages like /quests await the same shared promise before loading. See C-3.
		if (!browser || timezoneSyncAttempted) return;

		const user = data.user;
		if (!user) return;

		timezoneSyncAttempted = true;
		void syncBrowserTimeZone(user.timezone);
	});

	$effect(() => {
		if (!browser) return;

		const user = data.user;
		if (!user) {
			// Cancel pending reminder timers and clear displayed notifications on sign-out
			// (SPA logout via use:enhance keeps the NotificationManager singleton alive).
			if (restoredForUserId !== null) {
				notificationManager.clearAllNotifications();
				notificationManager.setPreferences(null);
				restoredForUserId = null;
				restoredHabitStateKey = null;
			}
			return;
		}

		notificationManager.setPreferences(data.reminderPreferences ?? null);

		const activeIds = data.activeHabitIds ?? [];
		const archivedIds = data.archivedHabitIds ?? [];
		const habitStateKey = `${[...activeIds].sort().join(',')}|${[...archivedIds].sort().join(',')}`;

		if (restoredForUserId !== user.id) {
			if (restoredForUserId !== null) {
				notificationManager.clearAllNotifications();
			}
			restoredForUserId = user.id;
			restoredHabitStateKey = habitStateKey;
			notificationManager.restoreSavedReminders(
				user.id,
				new Set(activeIds),
				new Set([...activeIds, ...archivedIds])
			);
		} else if (restoredHabitStateKey !== habitStateKey) {
			// Re-sync scheduling on same-user updates without pruning shared localStorage
			// from a potentially stale snapshot, and without clobbering existing timers.
			restoredHabitStateKey = habitStateKey;
			notificationManager.restoreSavedReminders(user.id, new Set(activeIds), undefined, {
				pruneMissing: false,
				preserveExisting: true
			});
		}
	});
</script>

<div class="flex min-h-screen flex-col">
	<Header />

	<main class="container mx-auto flex-1 px-4 py-8 sm:px-6 lg:py-10">
		{@render children?.()}
	</main>

	<Footer />
</div>

<Toaster richColors closeButton position="top-center" theme={$theme.mode} />

{#if dev && data.user}
	{#await import('$lib/components/dev/DevDebugToolbar.svelte') then { default: DevDebugToolbar }}
		<DevDebugToolbar />
	{/await}
{/if}
