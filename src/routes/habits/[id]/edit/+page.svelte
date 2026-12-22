<script lang="ts">
	import HabitForm from '$lib/components/habits/HabitForm.svelte';
	import type { PageData } from './$types';
	import { goto } from '$app/navigation';
	import type { HabitData } from '$lib/types';
	import { updateSavedReminderTitle } from '$lib/notifications/NotificationManager';
	import { extractApiError } from '$lib/client/habitActions';
	import { getDateOnlyInTimeZone, parseCustomDays } from '$lib/shared/streaks/schedule';

	const { data } = $props<{ data: PageData }>();

	const initialData = $derived<HabitData>({
		title: data.habit.title,
		categoryId: data.habit.categoryId ?? undefined,
		description: data.habit.description || '',
		frequency: data.habit.frequency || 'daily',
		customFrequency: { days: parseCustomDays(data.habit.customFrequency) ?? [] },
		difficulty: data.habit.difficulty,
		startDate: data.habit.startDate
			? data.habit.startDate.slice(0, 10)
			: getDateOnlyInTimeZone(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone),
		endDate: data.habit.endDate ? data.habit.endDate.slice(0, 10) : undefined
	});

	async function handleSubmit(formData: HabitData) {
		const submittedTitle = formData.title;
		const body = JSON.stringify(formData);
		const response = await fetch(`/api/habits/${data.habit.id}`, {
			method: 'PUT',
			headers: {
				'Content-Type': 'application/json'
			},
			body
		});

		if (!response.ok) {
			throw new Error(await extractApiError(response, 'Failed to update habit'));
		}

		updateSavedReminderTitle(data.habit.id, submittedTitle, data.user?.id);
		await goto('/habits');
	}
</script>

<svelte:head>
	<title>Edit Habit | Creatures of Habit</title>
</svelte:head>

<div class="py-2">
	{#key data.habit.id}
		<HabitForm {initialData} onSubmit={handleSubmit} categories={data.categories} />
	{/key}
</div>
