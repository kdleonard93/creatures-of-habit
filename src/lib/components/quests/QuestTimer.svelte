<script lang="ts">
	import { onMount } from 'svelte';
	import { getTimeUntilMidnight, formatRemainingTime } from '$lib/utils/timer';
	import { Clock } from '@lucide/svelte';

	const {
		showIcon = true,
		class: className = '',
		onReset
	} = $props<{
		showIcon?: boolean;
		class?: string;
		onReset?: () => void;
	}>();

	let mounted = $state(false);
	let remainingTime = $state({ hours: 0, minutes: 0, seconds: 0 });

	onMount(() => {
		mounted = true;
		let initialDay = new Date().toDateString();
		let didReset = false;

		const updateTimer = () => {
			const now = new Date();
			if (!didReset && now.toDateString() !== initialDay) {
				didReset = true;
				initialDay = now.toDateString();
				onReset?.();
			}
			remainingTime = getTimeUntilMidnight();
		};

		updateTimer();
		const intervalId = window.setInterval(updateTimer, 1000);
		return () => clearInterval(intervalId);
	});

	const formattedTime = $derived(
		formatRemainingTime(remainingTime.hours, remainingTime.minutes, remainingTime.seconds)
	);
</script>

{#if mounted}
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
{/if}
