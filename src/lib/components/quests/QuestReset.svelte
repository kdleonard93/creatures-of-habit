<script lang="ts">
	import { Button } from '$lib/components/ui/button';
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

	let isResetting = $state(false);
	let message = $state('');
	let isError = $state(false);

	async function handleReset() {
		if (!confirm("Are you sure you want to reset today's quest? This will delete all progress.")) {
			return;
		}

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

			await onReset();
		} catch (err) {
			message = err instanceof Error ? err.message : 'Failed to reset quest';
			isError = true;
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
			onclick={handleReset}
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
