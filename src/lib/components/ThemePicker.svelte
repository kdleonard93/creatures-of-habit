<script lang="ts">
	import { Sun, Moon, Check } from '@lucide/svelte';
	import { theme, setMode, setPalette, PALETTES } from '$lib/client/theme';
</script>

<div class="space-y-5">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div>
			<div class="text-sm font-medium text-foreground">Appearance Mode</div>
			<p class="text-xs text-muted-foreground">
				Switch between dark and light surfaces at any time.
			</p>
		</div>
		<div
			class="inline-flex rounded-lg border border-border bg-surface p-1"
			role="group"
			aria-label="Color mode"
		>
			<button
				type="button"
				onclick={() => setMode('dark')}
				aria-pressed={$theme.mode === 'dark'}
				class="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors {$theme.mode ===
				'dark'
					? 'bg-primary text-primary-foreground shadow-sm'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<Moon class="h-3.5 w-3.5" />
				Dark
			</button>
			<button
				type="button"
				onclick={() => setMode('light')}
				aria-pressed={$theme.mode === 'light'}
				class="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors {$theme.mode ===
				'light'
					? 'bg-primary text-primary-foreground shadow-sm'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<Sun class="h-3.5 w-3.5" />
				Light
			</button>
		</div>
	</div>

	<div>
		<div class="mb-2.5 text-sm font-medium text-foreground">Color Palette</div>
		<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
			{#each PALETTES as option (option.id)}
				{@const active = $theme.palette === option.id}
				{@const dots = $theme.mode === 'dark' ? option.swatches.dark : option.swatches.light}
				<button
					type="button"
					onclick={() => setPalette(option.id)}
					aria-pressed={active}
					class="group flex flex-col gap-2.5 rounded-xl border p-3.5 text-left transition-all {active
						? 'border-primary bg-surface ring-1 ring-primary/40'
						: 'border-border bg-card hover:border-foreground/25 hover:bg-surface/60'}"
				>
					<div class="flex items-center justify-between gap-2">
						<span class="font-display text-base font-semibold text-foreground">
							{option.name}
						</span>
						{#if active}
							<span
								class="inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground"
							>
								<Check class="h-3 w-3" />
							</span>
						{/if}
					</div>
					<p class="text-xs text-muted-foreground">{option.tagline}</p>
					<div class="flex items-center gap-1.5 pt-0.5">
						{#each dots as hex}
							<span
								class="h-5 w-8 rounded-md border border-foreground/15 shadow-sm"
								style="background-color: {hex}"
							></span>
						{/each}
					</div>
				</button>
			{/each}
		</div>
	</div>
</div>
