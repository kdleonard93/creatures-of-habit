<script lang="ts">
	import '../app.css';
	import Header from '$lib/components/Header.svelte';
	import Footer from '$lib/components/Footer.svelte';
	import { Toaster } from 'svelte-sonner';
	import type { Snippet } from 'svelte';
	import type { LayoutData } from './$types';
	import { browser, dev } from '$app/environment';
	import { page } from '$app/stores';
	import { invalidateAll } from '$app/navigation';
	import { syncAnalyticsIdentity } from '$lib/client/analytics';
	import { initTheme, theme } from '$lib/client/theme';
	import { resetTimeZoneSyncState, syncBrowserTimeZone } from '$lib/client/timezone';

	const { data, children }: { data: LayoutData; children?: Snippet } = $props();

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
		// Sync the browser's IANA time zone to the server whenever the signed-in user's
		// stored zone differs (and reset state on sign-out so a different account syncs cleanly).
		if (!browser) return;

		const user = data.user;
		if (!user) {
			resetTimeZoneSyncState();
			return;
		}

		void syncBrowserTimeZone(user.timezone, fetch, user.id).then((updated) => {
			if (updated) {
				void invalidateAll();
			}
		});
	});
</script>

<svelte:head>
	<!-- Link previews only load absolute image URLs. -->
	<meta property="og:image" content={`${$page.url.origin}/logo.png`} />
	<meta name="twitter:image" content={`${$page.url.origin}/logo.png`} />
</svelte:head>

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
