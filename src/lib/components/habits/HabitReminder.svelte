<script lang="ts">
	import { page } from '$app/stores';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import {
		computeNextReminderDelayMs,
		getReminderStorageKey,
		notificationManager,
		removeSavedReminder,
		type SavedReminderRecord
	} from '$lib/notifications/NotificationManager';
	import { Bell, Clock } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';

	const props = $props<{
		habitId: string;
		habitTitle: string;
	}>();

	let reminderTime = $state('');
	let reminderEnabled = $state(false);

	const hasLocalStorage = typeof localStorage !== 'undefined';
	const currentUserId = $derived($page?.data?.user?.id as string | undefined);

	function scheduleForTime(time: string) {
		const delay = computeNextReminderDelayMs(time);
		notificationManager.scheduleNotification(
			`habit-reminder-${props.habitId}`,
			`Time to complete your habit: ${props.habitTitle}`,
			'email',
			'Habit Reminder',
			delay,
			'reminder',
			{ repeatTime: time, habitTitle: props.habitTitle }
		);
	}

	// Restore only reminders explicitly owned by the signed-in user and keep saved title in sync.
	$effect(() => {
		const ownerId = currentUserId;
		if (!hasLocalStorage || !props.habitId || !ownerId) {
			reminderEnabled = false;
			return;
		}

		const key = getReminderStorageKey(props.habitId);
		const savedReminder = localStorage.getItem(key);
		if (!savedReminder) {
			reminderEnabled = false;
			return;
		}

		try {
			const reminderData = JSON.parse(savedReminder) as Partial<SavedReminderRecord>;
			if (
				reminderData?.ownerId === ownerId &&
				typeof reminderData?.time === 'string' &&
				reminderData.time
			) {
				if (reminderData.habitTitle !== props.habitTitle) {
					const updated: SavedReminderRecord = {
						time: reminderData.time,
						habitTitle: props.habitTitle,
						ownerId
					};
					try {
						localStorage.setItem(key, JSON.stringify(updated));
					} catch {
						// Best-effort title sync (e.g. QuotaExceededError); keep existing saved reminder.
					}
				}
				reminderTime = reminderData.time;
				reminderEnabled = true;
				scheduleForTime(reminderData.time);
			} else {
				reminderEnabled = false;
			}
		} catch {
			localStorage.removeItem(key);
			reminderEnabled = false;
		}
	});

	function scheduleReminder() {
		if (!reminderTime) {
			toast.error('Please select a time for the reminder');
			return;
		}

		if (!currentUserId) {
			toast.error('Please sign in to set a reminder');
			return;
		}

		try {
			void notificationManager.ensurePermission?.();
			scheduleForTime(reminderTime);

			if (hasLocalStorage) {
				const record: SavedReminderRecord = {
					time: reminderTime,
					habitTitle: props.habitTitle,
					ownerId: currentUserId
				};
				localStorage.setItem(getReminderStorageKey(props.habitId), JSON.stringify(record));
			}

			reminderEnabled = true;
			toast.success(`Reminder set for ${reminderTime}`);
		} catch (error) {
			console.error('Error scheduling reminder:', error);
			toast.error('Could not schedule reminder');
		}
	}

	function removeReminder() {
		notificationManager.clearNotification(`habit-reminder-${props.habitId}`);
		removeSavedReminder(props.habitId);
		reminderEnabled = false;
		toast.success('Reminder removed');
	}
</script>

<div class="mt-2 border-t border-border/70 pt-3">
	<div class="mb-2 flex items-center gap-1.5">
		<Bell size={14} class="text-primary" />
		<span class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Reminder</span>
	</div>

	{#if reminderEnabled}
		<div class="flex items-center justify-between gap-2 rounded-lg bg-surface px-2.5 py-1.5">
			<div class="flex items-center gap-1.5 font-mono text-xs text-foreground tabular-nums">
				<Clock size={13} class="text-primary" />
				<span>Set for {reminderTime}</span>
			</div>
			<Button variant="ghost" size="sm" on:click={removeReminder} class="h-7 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive">
				Remove
			</Button>
		</div>
	{:else}
		<div class="flex items-center gap-2">
			<Input
				type="time"
				bind:value={reminderTime}
				class="h-8 flex-1 font-mono text-xs"
			/>
			<Button
				on:click={scheduleReminder}
				size="sm"
				variant="outline"
				class="h-8 shrink-0 text-xs"
			>
				Set Reminder
			</Button>
		</div>
	{/if}
</div>
