<script lang="ts">
	import type { Snippet } from 'svelte';
	import { ChevronDown } from '@lucide/svelte';

	const { label, aside, children } = $props<{
		label: string;
		aside?: Snippet;
		children: Snippet;
	}>();
</script>

<details class="group min-w-0 rounded-xl border border-border/80 bg-surface/50">
	<summary
		class="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden"
	>
		<span class="min-w-0 flex-1">{label}</span>
		{@render aside?.()}
		<ChevronDown
			class="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
			aria-hidden="true"
		/>
	</summary>
	<div class="min-w-0 space-y-3 px-4 pb-4 pt-1">
		{@render children()}
	</div>
</details>
