<script lang="ts">
    import WaitlistLanding from '$lib/components/WaitlistLanding.svelte';
    import type { WaitlistData } from '$lib/types';

    export let data: WaitlistData
</script>

<svelte:head>
    <title>Join the Waitlist | Creatures of Habit</title>
</svelte:head>

<WaitlistLanding data={data}/>
