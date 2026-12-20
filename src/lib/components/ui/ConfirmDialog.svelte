<script lang="ts">
	import { fade, scale } from 'svelte/transition';
	import { Button } from '$lib/components/ui/button';
	import { AlertTriangle } from '@lucide/svelte';

	interface Props {
		open: boolean;
		title: string;
		description: string;
		confirmLabel?: string;
		cancelLabel?: string;
		variant?: 'destructive' | 'default';
		loading?: boolean;
		onConfirm: () => void | Promise<void>;
		onCancel: () => void;
	}

	let {
		open,
		title,
		description,
		confirmLabel = 'Confirm',
		cancelLabel = 'Cancel',
		variant = 'destructive',
		loading = false,
		onConfirm,
		onCancel
	}: Props = $props();

	function handleKeydown(event: KeyboardEvent) {
		if (open && event.key === 'Escape' && !loading) {
			onCancel();
		}
	}

	function handleBackdropClick() {
		if (!loading) {
			onCancel();
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
	<div
		class="fixed inset-0 z-50 flex items-center justify-center p-4"
		transition:fade={{ duration: 150 }}
	>
		<button
			type="button"
			tabindex="-1"
			aria-label="Close confirmation dialog"
			class="fixed inset-0 bg-background/80 backdrop-blur-sm"
			onclick={handleBackdropClick}
		></button>

		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="confirm-dialog-title"
			aria-describedby="confirm-dialog-desc"
			tabindex="-1"
			class="relative z-10 w-full max-w-md rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-card"
			transition:scale={{ start: 0.96, duration: 150 }}
		>
			<div class="flex items-start gap-3.5">
				{#if variant === 'destructive'}
					<div
						class="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-destructive/30 bg-destructive/15 text-destructive"
					>
						<AlertTriangle class="h-5 w-5" />
					</div>
				{/if}
				<div class="min-w-0 flex-1 space-y-1.5">
					<h2 id="confirm-dialog-title" class="font-display text-lg font-bold text-foreground">
						{title}
					</h2>
					<p id="confirm-dialog-desc" class="text-sm leading-relaxed text-muted-foreground">
						{description}
					</p>
				</div>
			</div>

			<div class="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
				<Button
					type="button"
					variant="outline"
					size="sm"
					disabled={loading}
					onclick={onCancel}
				>
					{cancelLabel}
				</Button>
				<Button
					type="button"
					{variant}
					size="sm"
					disabled={loading}
					onclick={onConfirm}
				>
					{#if loading}
						<span
							class="mr-1.5 inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
						></span>
						Working...
					{:else}
						{confirmLabel}
					{/if}
				</Button>
			</div>
		</div>
	</div>
{/if}
