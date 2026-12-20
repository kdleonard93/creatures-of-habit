<script lang="ts">
    import { fade, fly } from 'svelte/transition';
    import { X, Bell, AlertTriangle, Info } from '@lucide/svelte';
    import { Button } from "$lib/components/ui/button";
    import type { Notifications, NotificationType } from '$lib/types';
    
    const props = $props<{
        notification: Notifications;
        onDismiss: (id: string) => void;
    }>();

    // Choose icon based on notification type
    function getIcon(type: NotificationType) {
        switch (type) {
            case 'email':
                return Bell;
            case 'in-app':
                return AlertTriangle;
            default:
                return Info;
        }
    }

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
    class="bg-surface border border-border/80 rounded-lg p-3 mb-2 flex items-start justify-between gap-2 max-w-md"
    in:fly={{ y: -12, duration: 220 }}
    out:fade={{ duration: 150 }}
>
    <div class="flex items-start">
        <div class="mr-3 mt-1 {getColor(props.notification.type)}">
            {#if getIcon(props.notification.type)}
            {@const Icon = getIcon(props.notification.type)}
            <Icon size={20} />
          {/if}
        </div>
        <div>
            <p class="font-medium">{props.notification.message}</p>
            <p class="text-xs text-muted-foreground">
                {formatTime(props.notification.timestamp)}
            </p>
        </div>
    </div>

    <Button 
        variant="ghost" 
        size="sm" 
        class="h-6 w-6 p-0 rounded-full" 
        on:click={() => props.onDismiss(props.notification.id)}
    >
        <X size={16} />
        <span class="sr-only">Dismiss</span>
    </Button>
</div>