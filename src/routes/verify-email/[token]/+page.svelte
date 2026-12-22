<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import { Button } from '$lib/components/ui/button';
	import { CheckCircle } from '@lucide/svelte';
	import type { PageData } from './$types';
	
	let { data }: { data: PageData } = $props();
	
	let countdown = $state(5);
	
	onMount(() => {
		const interval = setInterval(() => {
			countdown--;
			if (countdown <= 0) {
				clearInterval(interval);
				goto('/dashboard', { invalidateAll: true });
			}
		}, 1000);
		
		return () => clearInterval(interval);
	});
</script>

<svelte:head>
	<title>Verify Email | Creatures of Habit</title>
</svelte:head>

<div class="flex items-center justify-center py-10">
	<div class="w-full max-w-md rounded-2xl border border-border/90 bg-card p-10 text-center shadow-card">
		<!-- Success Icon -->
		<div class="mb-6 flex justify-center">
			<div class="animate-scale-in rounded-full bg-success/15 p-4 text-success ring-1 ring-success/30">
				<CheckCircle class="h-14 w-14" />
			</div>
		</div>
		
		<!-- Content -->
		<h1 class="mb-3 font-display text-3xl font-bold text-foreground">
			Email Verified!
		</h1>
		<p class="mb-2 text-base text-muted-foreground">
			Welcome, <span class="font-semibold text-primary">{data.username}</span>! Your email has been successfully verified.
		</p>
		
		<p class="mb-8 text-sm text-muted-foreground">
			Your account is now fully activated and ready to go.
		</p>
		
		<!-- Countdown -->
		<div class="mb-6 rounded-xl border border-border/80 bg-surface p-4">
			<p class="text-sm text-foreground">
				Redirecting to dashboard in <span class="font-mono font-semibold text-primary tabular-nums">{countdown}</span> seconds...
			</p>
		</div>
		
		<!-- Manual redirect button -->
		<Button 
			class="w-full"
			onclick={() => goto('/dashboard', { invalidateAll: true })}
		>
			Go to Dashboard Now
		</Button>
	</div>
</div>

<style>
	@keyframes scale-in {
		from {
			transform: scale(0);
			opacity: 0;
		}
		to {
			transform: scale(1);
			opacity: 1;
		}
	}
	
	.animate-scale-in {
		animation: scale-in 0.5s ease-out;
	}
</style>