<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import ConfirmDialog from '$lib/components/ui/ConfirmDialog.svelte';
	import {
		Card,
		CardContent,
		CardDescription,
		CardHeader,
		CardTitle
	} from '$lib/components/ui/card';
	import { AlertTriangle } from '@lucide/svelte';

	const { onReset } = $props<{
		onReset: () => Promise<void>;
	}>();

	let confirmOpen = $state(false);
	let isResetting = $state(false);
	let message = $state('');
	let isError = $state(false);

	async function handleReset() {
		try {
			isResetting = true;
			message = '';
			isError = false;

			const response = await fetch('/api/quests/reset', {
				method: 'POST'
			});

			const data = await response.json();

			if (!response.ok) {
				throw new Error(data.error || 'Failed to reset quest');
			}

			message = data.message || 'Quest reset successfully!';
			isError = false;
			confirmOpen = false;

			await onReset();
		} catch (err) {
			message = err instanceof Error ? err.message : 'Failed to reset quest';
			isError = true;
			confirmOpen = false;
		} finally {
			isResetting = false;
		}
	}
</script>

<Card class="border-medium/40 bg-medium/10">
	<CardHeader class="pb-3">
		<div class="flex items-center gap-2">
			<AlertTriangle class="h-4 w-4 text-medium" />
			<CardTitle class="text-base text-foreground">Dev Tools</CardTitle>
		</div>
		<CardDescription>Development-only quest management</CardDescription>
	</CardHeader>
	<CardContent class="space-y-3">
		<Button
			onclick={() => (confirmOpen = true)}
			disabled={isResetting}
			variant="destructive"
			size="sm"
			class="w-full"
		>
			{isResetting ? 'Resetting...' : "Reset Today's Quest"}
		</Button>

		{#if message}
			<p class="text-xs font-medium {isError ? 'text-destructive' : 'text-success'}">
				{message}
			</p>
		{/if}
	</CardContent>
</Card>

<ConfirmDialog
	open={confirmOpen}
	title="Reset today's quest?"
	description="This will delete today's quest instance and all recorded answers so a fresh quest can be generated."
	confirmLabel="Reset Quest"
	variant="destructive"
	loading={isResetting}
	onConfirm={handleReset}
	onCancel={() => (confirmOpen = false)}
/>
