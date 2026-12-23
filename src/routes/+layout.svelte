<script lang="ts">
	import '../app.css';
	import Header from '$lib/components/Header.svelte';
	import MobileTabBar from '$lib/components/MobileTabBar.svelte';
	import Footer from '$lib/components/Footer.svelte';
	import { Toaster } from 'svelte-sonner';
	import type { Snippet } from 'svelte';
	import type { LayoutData } from './$types';
	import { browser, dev } from '$app/environment';
	import { page } from '$app/stores';
	import { invalidateAll } from '$app/navigation';
	import { syncAnalyticsIdentity } from '$lib/client/analytics';
	import { focusMode } from '$lib/client/focusMode';
	import { initTheme, theme } from '$lib/client/theme';
	import { resetTimeZoneSyncState, syncBrowserTimeZone } from '$lib/client/timezone';

	const { data, children }: { data: LayoutData; children?: Snippet } = $props();

	const isVerified = $derived(Boolean(data.user?.emailVerified));
	const showTabBar = $derived(isVerified && !$focusMode);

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

<div
	class="flex min-h-screen flex-col {showTabBar
		? 'pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:pb-0'
		: 'pb-[env(safe-area-inset-bottom)]'}"
>
	<!-- `contents` keeps the header sticky to the page instead of this wrapper. -->
	<div class={$focusMode ? 'hidden' : 'contents'}><Header /></div>

	<main
		class="container mx-auto flex-1 px-4 sm:px-6 {$focusMode ? 'pb-6' : 'py-8 lg:py-10'}"
	>
		{@render children?.()}
	</main>

	<div class={$focusMode ? 'hidden' : isVerified ? 'hidden md:contents' : 'contents'}>
		<Footer />
	</div>
</div>

{#if showTabBar}<MobileTabBar path={$page.url.pathname} />{/if}

<Toaster richColors closeButton position="top-center" theme={$theme.mode} />

{#if dev && import.meta.env.VITE_DEV_TOOLBAR === 'true' && data.user}
	{#await import('$lib/components/dev/DevDebugToolbar.svelte') then { default: DevDebugToolbar }}
		<DevDebugToolbar />
	{/await}
{/if}
