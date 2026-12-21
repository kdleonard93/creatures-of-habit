<script lang="ts">
	import { fade, fly } from 'svelte/transition';
	import { Bell, Info, X } from '@lucide/svelte';
	import { Button } from '$lib/components/ui/button';
	import type { Notifications, NotificationType } from '$lib/types';

	const props = $props<{
		notification: Notifications;
		onDismiss: (id: string) => void;
	}>();

	const Icon = $derived(
		props.notification.type === 'email' || props.notification.type === 'in-app' ? Bell : Info
	);

	function getColor(type: NotificationType) {
		switch (type) {
			case 'email':
				return 'text-primary';
			case 'in-app':
				return 'text-accent';
			default:
				return 'text-success';
		}
	}

	function formatTime(timestamp: Date) {
		return new Intl.DateTimeFormat('default', {
			hour: 'numeric',
			minute: 'numeric'
		}).format(timestamp);
	}
</script>

<div
	class="flex max-w-md items-start justify-between gap-2 rounded-lg border border-border/80 bg-surface p-3"
	in:fly={{ y: -12, duration: 220 }}
	out:fade={{ duration: 150 }}
>
	<div class="flex min-w-0 items-start gap-2.5">
		<div class="mt-0.5 shrink-0 {getColor(props.notification.type)}">
			<Icon size={18} />
		</div>
		<div class="min-w-0">
			{#if props.notification.subject}
				<p class="truncate text-sm font-semibold text-foreground">{props.notification.subject}</p>
			{/if}
			<p class="text-xs leading-relaxed text-foreground/90">{props.notification.message}</p>
			<p class="mt-1 text-[11px] text-muted-foreground">
				{formatTime(props.notification.timestamp)}
			</p>
		</div>
	</div>

	<Button
		variant="ghost"
		size="sm"
		class="h-6 w-6 shrink-0 rounded-full p-0"
		on:click={() => props.onDismiss(props.notification.id)}
	>
		<X size={15} />
		<span class="sr-only">Dismiss</span>
	</Button>
</div>
