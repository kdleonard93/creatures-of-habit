<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { getTimeUntilMidnight, formatRemainingTime } from '$lib/utils/timer';
	import { Clock } from '@lucide/svelte';

	const { showIcon = true, class: className = '' } = $props<{
		showIcon?: boolean;
		class?: string;
	}>();

	let remainingTime = $state({ hours: 0, minutes: 0, seconds: 0 });
	let intervalId: number | null = null;

	function updateTimer() {
		remainingTime = getTimeUntilMidnight();
	}

	onMount(() => {
		updateTimer();
		intervalId = window.setInterval(updateTimer, 1000);
	});

	onDestroy(() => {
		if (intervalId !== null) {
			clearInterval(intervalId);
		}
	});

	const formattedTime = $derived(
		formatRemainingTime(remainingTime.hours, remainingTime.minutes, remainingTime.seconds)
	);
</script>

<div
	class="inline-flex items-center gap-2 rounded-lg border border-border/80 bg-surface px-3 py-1.5 text-xs text-muted-foreground {className}"
>
	{#if showIcon}
		<Clock class="h-3.5 w-3.5 shrink-0 text-primary" />
	{/if}
	<span>
		Next quest in
		<span class="font-mono font-semibold text-primary tabular-nums">{formattedTime}</span>
	</span>
</div>
