<script lang="ts">
	import { tick } from 'svelte';
	import { Sun, Moon, Palette, Check } from '@lucide/svelte';
	import { theme, toggleMode, setPalette, PALETTES, type ThemePalette } from '$lib/client/theme';
	import { Button } from '$lib/components/ui/button';

	let paletteOpen = $state(false);
	let wrapperEl: HTMLDivElement | undefined = $state();
	let triggerWrapEl: HTMLSpanElement | undefined = $state();

	async function closeAndRestoreFocus() {
		paletteOpen = false;
		await tick();
		triggerWrapEl?.querySelector('button')?.focus();
	}

	function handleWindowClick(event: MouseEvent) {
		if (paletteOpen && wrapperEl && !wrapperEl.contains(event.target as Node)) {
			// Preserve natural focus on whatever element the user clicked outside.
			paletteOpen = false;
		}
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && paletteOpen) {
			event.preventDefault();
			void closeAndRestoreFocus();
		}
	}

	function selectPalette(id: ThemePalette) {
		setPalette(id);
		void closeAndRestoreFocus();
	}
</script>

<svelte:window onclick={handleWindowClick} onkeydown={handleKeydown} />

<div class="relative flex items-center gap-1.5" bind:this={wrapperEl}>
	<span class="inline-flex" bind:this={triggerWrapEl}>
		<Button
			type="button"
			variant="outline"
			size="icon"
			class="h-9 w-9"
			aria-label="Choose color theme"
			aria-expanded={paletteOpen}
			aria-haspopup="menu"
			on:click={() => (paletteOpen = !paletteOpen)}
		>
			<Palette class="h-4 w-4" />
		</Button>
	</span>

	<Button
		type="button"
		variant="outline"
		size="icon"
		class="h-9 w-9"
		aria-label={$theme.mode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
		on:click={toggleMode}
	>
		{#if $theme.mode === 'dark'}
			<Sun class="h-4 w-4" />
		{:else}
			<Moon class="h-4 w-4" />
		{/if}
	</Button>

	{#if paletteOpen}
		<div
			role="menu"
			aria-label="Color palettes"
			class="absolute right-0 top-full z-50 mt-2 w-64 rounded-xl border border-border bg-popover p-2 text-popover-foreground shadow-card"
		>
			<div
				class="px-2.5 py-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground"
			>
				Theme Palette
			</div>
			<div class="space-y-1">
				{#each PALETTES as option (option.id)}
					{@const active = $theme.palette === option.id}
					{@const dots = $theme.mode === 'dark' ? option.swatches.dark : option.swatches.light}
					<button
						type="button"
						role="menuitemradio"
						aria-checked={active}
						onclick={() => selectPalette(option.id)}
						class="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-sm transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring {active
							? 'bg-surface font-semibold text-foreground ring-1 ring-primary/40'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						<div class="min-w-0">
							<div class="flex items-center gap-1.5">
								<span class="truncate text-foreground">{option.name}</span>
								{#if active}
									<Check class="h-3.5 w-3.5 shrink-0 text-primary" />
								{/if}
							</div>
							<div class="mt-1 flex items-center gap-1">
								{#each dots as hex}
									<span
										class="h-3 w-3 rounded-sm border border-foreground/20"
										style="background-color: {hex}"
									></span>
								{/each}
							</div>
						</div>
					</button>
				{/each}
			</div>
		</div>
	{/if}
</div>
