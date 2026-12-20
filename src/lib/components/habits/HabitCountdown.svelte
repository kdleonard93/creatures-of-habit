<script lang="ts">
	import { onMount } from 'svelte';

	interface Props {
		nextActiveDate: string | Date | null;
		isActive: boolean;
	}

	let { nextActiveDate, isActive }: Props = $props();

	let countdown = $state('');
	let mounted = $state(false);

	function calculateCountdown() {
		if (!nextActiveDate || isActive) {
			countdown = '';
			return;
		}

		// Accept both a YYYY-MM-DD string and a Date (defensive against producer
		// drift) and parse to midnight in the user's local timezone.
		let nextDate: Date;
		if (typeof nextActiveDate === 'string') {
			const [year, month, day] = nextActiveDate.split('-').map(Number);
			nextDate = new Date(year, month - 1, day, 0, 0, 0, 0);
		} else {
			nextDate = new Date(nextActiveDate);
			nextDate.setHours(0, 0, 0, 0);
		}

		if (Number.isNaN(nextDate.getTime())) {
			countdown = '';
			return;
		}
		
		const now = new Date();
		const diff = nextDate.getTime() - now.getTime();

		if (diff <= 0) {
			countdown = '';
			return;
		}

		const days = Math.floor(diff / (1000 * 60 * 60 * 24));
		const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
		const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
		const seconds = Math.floor((diff % (1000 * 60)) / 1000);

		if (days > 0) {
			countdown = `${days}d ${hours}h ${minutes}m`;
		} else if (hours > 0) {
			countdown = `${hours}h ${minutes}m ${seconds}s`;
		} else if (minutes > 0) {
			countdown = `${minutes}m ${seconds}s`;
		} else {
			countdown = `${seconds}s`;
		}
	}

	onMount(() => {
		mounted = true;
		calculateCountdown();
		const interval = setInterval(calculateCountdown, 1000);
		return () => clearInterval(interval);
	});

	$effect(() => {
		if (mounted) {
			calculateCountdown();
		}
	});
</script>

{#if countdown}
	<div
		class="inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-surface px-2.5 py-1 font-mono text-xs text-muted-foreground tabular-nums"
	>
		<span>Available in:</span>
		<span class="font-semibold text-primary">{countdown}</span>
	</div>
{/if}
