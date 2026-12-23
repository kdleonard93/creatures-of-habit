<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { waitForPendingTimeZoneSync } from '$lib/client/timezone';
	import { Button } from '$lib/components/ui/button';
	import { toast } from 'svelte-sonner';
	import { Bell, CalendarClock, RotateCcw, Sparkles, Wrench, X } from '@lucide/svelte';

	let expanded = $state(false);
	let busyAction = $state<string | null>(null);
	let lastResult = $state<string | null>(null);

	async function runDevAction(
		actionKey: string,
		endpoint: string,
		payload?: Record<string, unknown>
	) {
		if (busyAction !== null) return;
		busyAction = actionKey;
		try {
			await waitForPendingTimeZoneSync();

			const response = await fetch(endpoint, {
				method: 'POST',
				headers: payload ? { 'Content-Type': 'application/json' } : undefined,
				body: payload ? JSON.stringify(payload) : undefined
			});

			const data = (await response.json().catch(() => ({}))) as {
				message?: string;
				error?: string;
			};

			if (!response.ok) {
				const errMsg = data.error ?? `Request failed (${response.status})`;
				lastResult = errMsg;
				toast.error(errMsg);
				return;
			}

			const okMsg = data.message ?? 'Dev action completed';
			lastResult = okMsg;
			toast.success(okMsg);
			await invalidateAll();
			if (typeof window !== 'undefined') {
				window.dispatchEvent(
					new CustomEvent('dev:toolbar-action', { detail: { actionKey, endpoint } })
				);
			}
		} catch (error) {
			const errMsg = error instanceof Error ? error.message : 'Dev action failed';
			lastResult = errMsg;
			toast.error(errMsg);
		} finally {
			busyAction = null;
		}
	}
</script>

<div
	class="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 md:bottom-4 z-50 flex flex-col items-end gap-2"
	data-testid="dev-debug-toolbar"
>
	{#if expanded}
		<div
			role="region"
			aria-label="Developer debug toolbar"
			class="w-72 rounded-xl border border-amber-500/40 bg-card/95 p-3.5 text-card-foreground shadow-xl backdrop-blur-md"
		>
			<div class="mb-3 flex items-center justify-between border-b border-border/70 pb-2">
				<div class="flex items-center gap-2">
					<Wrench class="h-4 w-4 text-amber-500" />
					<span class="font-display text-sm font-semibold">Dev Toolbar</span>
					<span
						class="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-600 dark:text-amber-400"
					>
						LOCAL
					</span>
				</div>
				<button
					type="button"
					aria-label="Close dev toolbar"
					onclick={() => (expanded = false)}
					class="rounded-md p-1 text-muted-foreground transition-colors hover:bg-surface hover:text-foreground"
				>
					<X class="h-3.5 w-3.5" />
				</button>
			</div>

			<div class="space-y-3">
				<div class="space-y-1.5">
					<p class="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
						<Sparkles class="h-3 w-3 text-primary" />
						Progression
					</p>
					<div class="grid grid-cols-2 gap-1.5">
						<Button
							variant="outline"
							size="sm"
							class="h-7 px-2 font-mono text-xs"
							disabled={busyAction !== null}
							on:click={() => runDevAction('xp-50', '/api/dev/add-xp', { amount: 50 })}
						>
							+50 XP
						</Button>
						<Button
							variant="outline"
							size="sm"
							class="h-7 px-2 font-mono text-xs"
							disabled={busyAction !== null}
							on:click={() => runDevAction('xp-250', '/api/dev/add-xp', { amount: 250 })}
						>
							+250 XP
						</Button>
						<Button
							variant="outline"
							size="sm"
							class="h-7 px-2 font-mono text-xs"
							disabled={busyAction !== null}
							on:click={() => runDevAction('boost-1', '/api/dev/add-xp', { boostPoints: 1 })}
						>
							+1 Boost
						</Button>
						<Button
							variant="outline"
							size="sm"
							class="h-7 px-2 font-mono text-xs"
							disabled={busyAction !== null}
							on:click={() => runDevAction('gold-250', '/api/dev/add-xp', { gold: 250 })}
						>
							+250 Gold
						</Button>
					</div>
				</div>

				<div class="space-y-1.5">
					<p class="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
						<CalendarClock class="h-3 w-3 text-primary" />
						Streaks &amp; Time
					</p>
					<div class="grid grid-cols-2 gap-1.5">
						<Button
							variant="outline"
							size="sm"
							class="h-7 px-2 text-xs"
							disabled={busyAction !== null}
							on:click={() =>
								runDevAction('advance-1d', '/api/dev/simulate-missed-day', { days: 1 })}
						>
							Next Day (-1d)
						</Button>
						<Button
							variant="outline"
							size="sm"
							class="h-7 px-2 text-xs"
							disabled={busyAction !== null}
							on:click={() =>
								runDevAction('miss-day', '/api/dev/simulate-missed-day', { days: 2 })}
						>
							Miss Day (-2d)
						</Button>
					</div>
				</div>

				<div class="space-y-1.5">
					<p class="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
						<RotateCcw class="h-3 w-3 text-primary" />
						Quests &amp; Nudges
					</p>
					<div class="flex flex-col gap-1.5">
						<Button
							variant="outline"
							size="sm"
							class="h-7 justify-start gap-1.5 px-2.5 text-xs"
							disabled={busyAction !== null}
							on:click={() => runDevAction('reset-quest', '/api/dev/reset-quest')}
						>
							<RotateCcw class="h-3 w-3" />
							Reset Today's Quest
						</Button>
						<div class="grid grid-cols-2 gap-1.5">
							<Button
								variant="outline"
								size="sm"
								class="h-7 gap-1 px-2 text-xs"
								disabled={busyAction !== null}
								on:click={() =>
									runDevAction('nudges', '/api/dev/trigger-nudges', { force: false })}
							>
								<Bell class="h-3 w-3" />
								Run Nudges
							</Button>
							<Button
								variant="outline"
								size="sm"
								class="h-7 gap-1 px-2 text-xs"
								disabled={busyAction !== null}
								on:click={() =>
									runDevAction('nudges-force', '/api/dev/trigger-nudges', { force: true })}
							>
								<Bell class="h-3 w-3" />
								Force Nudges
							</Button>
						</div>
					</div>
				</div>

				{#if lastResult}
					<p class="rounded-md bg-surface/80 px-2 py-1.5 font-mono text-[11px] text-muted-foreground">
						{lastResult}
					</p>
				{/if}
			</div>
		</div>
	{/if}

	<button
		type="button"
		aria-expanded={expanded}
		aria-label="Toggle developer debug toolbar"
		onclick={() => (expanded = !expanded)}
		class="inline-flex items-center gap-1.5 rounded-full border border-amber-500/50 bg-card/95 px-3 py-1.5 font-mono text-xs font-semibold text-amber-600 shadow-lg backdrop-blur-md transition-colors hover:bg-amber-500/10 dark:text-amber-400"
	>
		<Wrench class="h-3.5 w-3.5" />
		<span>DEV</span>
	</button>
</div>
