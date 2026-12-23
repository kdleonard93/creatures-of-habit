<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import {
		Sheet,
		SheetContent,
		SheetDescription,
		SheetHeader,
		SheetTitle,
		SheetTrigger
	} from '$lib/components/ui/sheet';
	import { Menu, LogOut, Coins } from '@lucide/svelte';
	import { page } from '$app/stores';
	import { svgLogo } from '$lib/assets/appLogo';
	import NotificationCenter from '$lib/components/notifications/NotificationCenter.svelte';
	import ThemeToggle from '$lib/components/ThemeToggle.svelte';
	import { isActiveLink } from '$lib/utils/navigation';
	import { formatGold } from '$lib/shared/economy';
	import { enhance } from '$app/forms';

	let menuOpen = $state(false);

	function closeMenu() {
		menuOpen = false;
	}

	type ButtonVariant = 'default' | 'destructive' | 'outline' | 'secondary' | undefined;

	const userNavItems = [
		{ href: '/dashboard', label: 'Dashboard' },
		{ href: '/habits', label: 'Habits' },
		{ href: '/character/details', label: 'Character' },
		{ href: '/quests', label: 'Quests' },
		{ href: '/settings', label: 'Settings' }
	];

	const marketingNavItems = [
		{ href: '/', label: 'Home' },
		{ href: '/waitlist', label: 'Waitlist' },
		{ href: '/features', label: 'Features' },
		{ href: '/how-to-play', label: 'How It Works' },
		{ href: '/faq', label: 'FAQ' }
	];

	const authItems: Array<{ href: string; label: string; variant: ButtonVariant }> = [
		{ href: '/login', label: 'Log in', variant: 'outline' },
		{ href: '/signup', label: 'Sign up', variant: 'default' }
	];

	const path = $derived($page.url.pathname);
	const isAuthenticated = $derived(!!$page.data.user);
	const isVerified = $derived(Boolean($page.data.user?.emailVerified));
	const creatureGold = $derived(
		typeof $page.data.creatureGold === 'number' ? $page.data.creatureGold : 0
	);
	const navItems = $derived(isAuthenticated ? userNavItems : marketingNavItems);
</script>

<header
	class="sticky top-0 z-40 border-b border-border/80 bg-background/85 backdrop-blur-md supports-[backdrop-filter]:bg-background/75"
>
	<div class="container mx-auto px-4 sm:px-6">
		<div class="flex h-16 items-center justify-between gap-2 sm:gap-4">
			<!-- Brand -->
			<a
				href={isAuthenticated ? '/dashboard' : '/'}
				aria-label="Creatures of Habit"
				class="group flex items-center gap-2.5 text-foreground transition-opacity hover:opacity-90"
			>
				<span
					class="flex h-9 w-9 items-center justify-center overflow-hidden rounded-lg border border-primary/30 bg-primary/10 p-1 transition-transform duration-150 group-hover:scale-105"
				>
					{@html svgLogo}
				</span>
				<!-- The Gold pill and bell need the room at the narrowest phone and tablet widths. -->
				<span
					class="font-display text-lg font-bold tracking-tight sm:text-xl {isVerified
						? 'hidden sm:inline md:hidden lg:inline'
						: ''}"
				>
					Creatures of Habit
				</span>
			</a>

			<!-- Desktop Navigation -->
			<nav class="hidden items-center gap-1 md:flex" aria-label="Primary">
				{#each navItems as item}
					{@const active = isActiveLink(path, item.href)}
					<a
						href={item.href}
						aria-current={active ? 'page' : undefined}
						class="rounded-lg px-2 py-1.5 text-sm font-medium transition-colors lg:px-3 {active
							? 'bg-primary/15 text-primary font-semibold'
							: 'text-muted-foreground hover:bg-surface hover:text-foreground'}"
					>
						{item.label}
					</a>
				{/each}
			</nav>

			<!-- Right Actions (Shared Gold Pill + ThemeToggle + Notifications, responsive Auth/Menu) -->
			<div class="flex items-center gap-2">
				{#if isVerified}
					<a
						href="/character/shop"
						aria-label={`Gold balance: ${creatureGold}. Open equipment shop`}
						class="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 font-mono text-xs font-semibold text-amber-700 tabular-nums transition-colors hover:border-amber-500/60 hover:bg-amber-500/15 dark:text-amber-300"
					>
						<Coins class="h-3.5 w-3.5 text-amber-500" />
						<span>{formatGold(creatureGold)}</span>
					</a>
				{/if}
				<!-- Verified players get the mobile tab bar, whose More sheet replaces these two. -->
				<div class={isVerified ? 'hidden md:block' : ''}><ThemeToggle /></div>
				{#if isVerified}
					<NotificationCenter />
				{/if}

				<!-- Desktop Auth / Logout -->
				<div class="hidden items-center gap-2 md:flex">
					{#if isAuthenticated}
						<form action="/logout" method="POST" use:enhance>
							<Button
								type="submit"
								variant="outline"
								size="sm"
								class="flex items-center gap-1.5"
								aria-label="Logout"
							>
								<LogOut class="h-3.5 w-3.5" />
								<span class="hidden lg:inline">Logout</span>
							</Button>
						</form>
					{:else}
						{#each authItems as item}
							<Button href={item.href} variant={item.variant} size="sm">
								{item.label}
							</Button>
						{/each}
					{/if}
				</div>

				<!-- Mobile Menu Sheet -->
				<div class={isVerified ? 'hidden' : 'md:hidden'}>
					<Sheet bind:open={menuOpen}>
						<SheetTrigger
							class="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card/60 text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
							aria-label="Toggle menu"
						>
							<Menu class="h-5 w-5" />
							<span class="sr-only">Toggle menu</span>
						</SheetTrigger>
						<SheetContent side="right" class="w-[300px] pr-[max(1.5rem,env(safe-area-inset-right))] border-l border-border bg-card sm:w-[360px]">
							<SheetHeader class="mb-6 text-left">
								<SheetTitle class="font-display text-xl font-bold">Menu</SheetTitle>
								<SheetDescription class="text-sm text-muted-foreground">
									Navigate your habit RPG adventure
								</SheetDescription>
							</SheetHeader>

							<div class="space-y-6">
								<nav class="space-y-1.5" aria-label="Mobile navigation">
									{#each navItems as item}
										{@const active = isActiveLink(path, item.href)}
										<a
											href={item.href}
											aria-current={active ? 'page' : undefined}
											class="flex items-center rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors {active
												? 'bg-primary/15 text-primary font-semibold'
												: 'text-foreground hover:bg-surface'}"
											onclick={closeMenu}
										>
											{item.label}
										</a>
									{/each}
								</nav>

								<div class="border-t border-border"></div>

								{#if !isAuthenticated}
									<div class="flex flex-col gap-2.5">
										{#each authItems as item}
											<Button
												href={item.href}
												variant={item.variant}
												class="w-full"
												onclick={closeMenu}
											>
												{item.label}
											</Button>
										{/each}
									</div>
								{:else}
									<form
										action="/logout"
										method="POST"
										use:enhance={() => {
											closeMenu();
											return async ({ update }) => {
												await update();
											};
										}}
									>
										<Button
											type="submit"
											variant="outline"
											class="flex w-full items-center justify-center gap-2"
										>
											<LogOut class="h-4 w-4" />
											Logout
										</Button>
									</form>
								{/if}
							</div>
						</SheetContent>
					</Sheet>
				</div>
			</div>
		</div>
	</div>
</header>
