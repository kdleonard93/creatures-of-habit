<script lang="ts">
	import { enhance } from '$app/forms';
	import { Button } from '$lib/components/ui/button';
	import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '$lib/components/ui/sheet';
	import { theme, toggleMode } from '$lib/client/theme';
	import { isActiveLink } from '$lib/utils/navigation';
	import {
		Ellipsis,
		House,
		ListChecks,
		LogOut,
		Moon,
		PawPrint,
		Settings,
		ShoppingBag,
		Sun,
		Swords
	} from '@lucide/svelte';

	const { path } = $props<{ path: string }>();

	const tabs = [
		{ href: '/dashboard', label: 'Home', icon: House },
		{ href: '/habits', label: 'Habits', icon: ListChecks },
		{ href: '/quests', label: 'Quests', icon: Swords },
		{ href: '/character/details', label: 'Character', icon: PawPrint }
	];
	const moreLinks = [
		{ href: '/character/shop', label: 'Shop', icon: ShoppingBag },
		{ href: '/settings', label: 'Settings', icon: Settings }
	];
	// The footer is hidden on mobile, so its links live here.
	const siteLinks = [
		{ href: '/how-to-play', label: 'How to Play' },
		{ href: '/faq', label: 'FAQ' },
		{ href: '/features', label: 'Features' },
		{ href: '/contact', label: 'Contact' },
		{ href: '/terms', label: 'Terms' },
		{ href: '/privacy', label: 'Privacy' }
	];

	const tabClass =
		'flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring';
	const rowClass =
		'flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-medium text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

	let moreOpen = $state(false);
	const moreActive = $derived(isActiveLink(path, '/settings'));

	function closeMore() {
		moreOpen = false;
	}
</script>

<nav
	aria-label="Mobile"
	class="fixed inset-x-0 bottom-0 z-40 flex border-t border-border/80 bg-background pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] md:hidden"
>
	{#each tabs as tab (tab.href)}
		{@const active = isActiveLink(path, tab.href)}
		<a
			href={tab.href}
			aria-current={active ? 'page' : undefined}
			class="{tabClass} {active ? 'text-primary' : 'text-muted-foreground'}"
		>
			<tab.icon class="h-5 w-5" aria-hidden="true" />
			{tab.label}
		</a>
	{/each}
	<Sheet bind:open={moreOpen}>
		<SheetTrigger class="{tabClass} {moreActive ? 'text-primary' : 'text-muted-foreground'}">
			<Ellipsis class="h-5 w-5" aria-hidden="true" />
			More
		</SheetTrigger>
		<SheetContent
			side="bottom"
			class="max-h-[85dvh] overflow-y-auto rounded-t-2xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]"
		>
			<SheetTitle class="mb-2 px-3 font-display">More</SheetTitle>
			{#each moreLinks as link (link.href)}
				<a
					href={link.href}
					aria-current={path === link.href ? 'page' : undefined}
					class={rowClass}
					onclick={closeMore}
				>
					<link.icon class="h-5 w-5 text-primary" aria-hidden="true" />
					{link.label}
				</a>
			{/each}
			<button type="button" class={rowClass} onclick={toggleMode}>
				{#if $theme.mode === 'dark'}
					<Sun class="h-5 w-5 text-primary" aria-hidden="true" />
					Switch to light mode
				{:else}
					<Moon class="h-5 w-5 text-primary" aria-hidden="true" />
					Switch to dark mode
				{/if}
			</button>
			<div class="my-3 grid grid-cols-3 border-y border-border/70 py-2">
				{#each siteLinks as link (link.href)}
					<a
						href={link.href}
						class="flex min-h-11 items-center rounded-lg px-3 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						onclick={closeMore}
					>
						{link.label}
					</a>
				{/each}
			</div>
			<form
				action="/logout"
				method="POST"
				use:enhance={() => {
					closeMore();
					return async ({ update }) => {
						await update();
					};
				}}
			>
				<Button type="submit" variant="outline" class="h-11 w-full gap-2">
					<LogOut class="h-4 w-4" aria-hidden="true" />
					Logout
				</Button>
			</form>
		</SheetContent>
	</Sheet>
</nav>
