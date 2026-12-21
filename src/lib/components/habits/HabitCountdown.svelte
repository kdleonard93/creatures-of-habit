<script lang="ts">
	interface Props {
		nextActiveDate: string | Date | null;
		isActive: boolean;
		onExpire?: () => void;
	}

	let { nextActiveDate, isActive, onExpire }: Props = $props();

	let countdown = $state('');
	// Track which target timestamp already fired onExpire so effect re-runs never loop.
	let expiredTargetTime: number | null = null;

	function parseNextLocalMidnight(value: string | Date | null): Date | null {
		if (!value) return null;
		let nextDate: Date;
		if (typeof value === 'string') {
			const [year, month, day] = value.slice(0, 10).split('-').map(Number);
			nextDate = new Date(year, month - 1, day, 0, 0, 0, 0);
		} else {
			nextDate = new Date(value);
			nextDate.setHours(0, 0, 0, 0);
		}
		return Number.isNaN(nextDate.getTime()) ? null : nextDate;
	}

	function formatDiff(diff: number): string {
		const days = Math.floor(diff / (1000 * 60 * 60 * 24));
		const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
		const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
		const seconds = Math.floor((diff % (1000 * 60)) / 1000);

		if (days > 0) {
			return `${days}d ${hours}h ${minutes}m`;
		}
		if (hours > 0) {
			return `${hours}h ${minutes}m ${seconds}s`;
		}
		if (minutes > 0) {
			return `${minutes}m ${seconds}s`;
		}
		return `${seconds}s`;
	}

	$effect(() => {
		const target = !isActive ? parseNextLocalMidnight(nextActiveDate) : null;
		if (!target) {
			countdown = '';
			return;
		}

		const targetTime = target.getTime();
		const tick = () => {
			const diff = targetTime - Date.now();
			if (diff <= 0) {
				countdown = '';
				if (expiredTargetTime !== targetTime) {
					expiredTargetTime = targetTime;
					onExpire?.();
				}
				return false;
			}
			countdown = formatDiff(diff);
			return true;
		};

		if (!tick()) {
			return;
		}

		const interval = setInterval(() => {
			if (!tick()) {
				clearInterval(interval);
			}
		}, 1000);

		return () => clearInterval(interval);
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
