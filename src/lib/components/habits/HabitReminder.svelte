<script lang="ts">
    import { Button } from "$lib/components/ui/button";
    import { Input } from "$lib/components/ui/input";
    import { notificationManager } from '$lib/notifications/NotificationManager';
    import { Bell, Clock } from "@lucide/svelte";
    import { toast } from 'svelte-sonner';
    
    const props = $props<{
        habitId: string;
        habitTitle: string;
    }>();

    let reminderTime = $state('');
    let reminderEnabled = $state(false);
    
    // Check if local storage is available
    const hasLocalStorage = typeof localStorage !== 'undefined';
    
    function computeDelayMs(time: string): number {
        const [hours, minutes] = time.split(':').map(Number);
        if (Number.isNaN(hours) || Number.isNaN(minutes)) {
            throw new Error('Invalid reminder time');
        }
        const now = new Date();
        const reminderDate = new Date();
        reminderDate.setHours(hours, minutes, 0, 0);
        if (reminderDate <= now) {
            reminderDate.setDate(reminderDate.getDate() + 1);
        }
        return reminderDate.getTime() - now.getTime();
    }

    function scheduleForTime(time: string) {
        const delay = computeDelayMs(time);
        notificationManager.scheduleNotification(
            `habit-reminder-${props.habitId}`,
            `Time to complete your habit: ${props.habitTitle}`,
            'email',
            'Habit Reminder',
            delay,
            'reminder'
        );
    }

    // Restore and re-schedule any saved reminder when the component mounts.
    $effect(() => {
        if (hasLocalStorage && props.habitId) {
            const savedReminder = localStorage.getItem(`reminder_${props.habitId}`);
            if (savedReminder) {
                try {
                    const reminderData = JSON.parse(savedReminder);
                    if (typeof reminderData?.time === 'string' && reminderData.time) {
                        reminderTime = reminderData.time;
                        reminderEnabled = true;
                        scheduleForTime(reminderData.time);
                    }
                } catch {
                    localStorage.removeItem(`reminder_${props.habitId}`);
                }
            }
        }
    });

    // Schedule the reminder based on the selected time
    function scheduleReminder() {
        if (!reminderTime) {
            toast.error('Please select a time for the reminder');
            return;
        }

        try {
            void notificationManager.ensurePermission?.();
            scheduleForTime(reminderTime);
            
            if (hasLocalStorage) {
                localStorage.setItem(`reminder_${props.habitId}`, JSON.stringify({
                    time: reminderTime,
                    habitTitle: props.habitTitle
                }));
            }
            
            reminderEnabled = true;
            toast.success(`Reminder set for ${reminderTime}`);
            
        } catch (error) {
            console.error('Error scheduling reminder:', error);
            toast.error('Could not schedule reminder');
        }
    }

    // Remove the reminder
    function removeReminder() {
        notificationManager.clearNotification(`habit-reminder-${props.habitId}`);
        
        if (hasLocalStorage) {
            localStorage.removeItem(`reminder_${props.habitId}`);
        }
        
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