<script lang="ts">
	import '../app.css';
	import Header from '$lib/components/Header.svelte';
	import Footer from '$lib/components/Footer.svelte';
	import { Toaster } from 'svelte-sonner';
	import type { Snippet } from 'svelte';
	import type { LayoutData } from './$types';
	import { browser } from '$app/environment';
	import { syncAnalyticsIdentity } from '$lib/client/analytics';
	import { initTheme, theme } from '$lib/client/theme';

	const { data, children }: { data: LayoutData; children?: Snippet } = $props();

	let timezoneSyncAttempted = false;
	let themeInitialized = false;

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
		// Sync the browser's IANA time zone to the server once so scheduling and
		// the daily tracker use the user's local day. Fire and forget: an ignored
		// failure is retried on the next full load. See C-3.
		if (!browser || timezoneSyncAttempted) return;

		const user = data.user;
		if (!user) return;

		timezoneSyncAttempted = true;

		const browserTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
		if (!browserTimeZone || browserTimeZone === user.timezone) return;

		void fetch('/api/user/timezone', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ timezone: browserTimeZone })
		}).catch(() => {
			// Best effort only; the next load retries the sync.
		});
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
