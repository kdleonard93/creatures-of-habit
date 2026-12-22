<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { setHabitReminderAction } from '$lib/client/habitActions';
	import { Bell, Clock } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';

	const props = $props<{
		habitId: string;
		reminderTime: string | null;
	}>();

	let selectedTime = $state('');
	let saving = $state(false);

	async function saveReminder(time: string | null) {
		if (saving) return;
		saving = true;
		try {
			await setHabitReminderAction(props.habitId, time);
		} finally {
			saving = false;
		}
	}

	function setReminder() {
		if (!selectedTime) {
			toast.error('Please select a time for the reminder');
			return;
		}
		void saveReminder(selectedTime);
	}
</script>

<div class="mt-2 border-t border-border/70 pt-3">
	<div class="mb-2 flex items-center gap-1.5">
		<Bell size={14} class="text-primary" />
		<span class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Reminder</span>
	</div>

	{#if props.reminderTime}
		<div class="flex items-center justify-between gap-2 rounded-lg bg-surface px-2.5 py-1.5">
			<div class="flex items-center gap-1.5 font-mono text-xs text-foreground tabular-nums">
				<Clock size={13} class="text-primary" />
				<span>Set for {props.reminderTime}</span>
			</div>
			<Button
				variant="ghost"
				size="sm"
				disabled={saving}
				on:click={() => saveReminder(null)}
				class="h-7 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
			>
				Remove
			</Button>
		</div>
	{:else}
		<div class="flex items-center gap-2">
			<Input
				type="time"
				aria-label="Reminder time"
				bind:value={selectedTime}
				class="h-8 flex-1 font-mono text-xs"
			/>
			<Button
				on:click={setReminder}
				size="sm"
				variant="outline"
				disabled={saving}
				class="h-8 shrink-0 text-xs"
			>
				Set Reminder
			</Button>
		</div>
	{/if}
</div>
