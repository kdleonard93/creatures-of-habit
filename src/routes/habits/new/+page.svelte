<script lang="ts">
	import HabitForm from '$lib/components/habits/HabitForm.svelte';
	import type { HabitData } from '$lib/types';
	import { goto } from '$app/navigation';
	import { extractApiError } from '$lib/client/habitActions';
	import type { PageData } from './$types';

	const { data } = $props<{ data: PageData }>();

	async function handleSubmit(formData: HabitData) {
		const response = await fetch('/api/habits', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json'
			},
			body: JSON.stringify(formData)
		});

		if (!response.ok) {
			throw new Error(await extractApiError(response, 'Failed to create habit'));
		}

		await goto('/habits');
	}
</script>

<svelte:head>
	<title>New Habit | Creatures of Habit</title>
</svelte:head>

<div class="py-2">
	<HabitForm onSubmit={handleSubmit} categories={data.categories} />
</div>
