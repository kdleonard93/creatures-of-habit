<script lang="ts">
    import HabitForm from '$lib/components/habits/HabitForm.svelte';
    import type { PageData } from './$types';
    import { goto } from '$app/navigation';
    import type { HabitData } from '$lib/types';
    import { updateSavedReminderTitle } from '$lib/notifications/NotificationManager';


    import { getDateOnlyInTimeZone } from '$lib/shared/streaks/schedule';

    export let data: PageData;

    function parseCustomDays(raw: string | null): number[] {
        if (!raw) return [];
        try {
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }

    const initialData: HabitData = {
        title: data.habit.title,
        categoryId: data.habit.categoryId ?? undefined,
        description: data.habit.description || '',
        frequency: data.habit.frequency || 'daily',
        customFrequency: { days: parseCustomDays(data.habit.customFrequency) },
        difficulty: data.habit.difficulty,
        startDate:
            data.habit.startDate ??
            getDateOnlyInTimeZone(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone),
        endDate: data.habit.endDate || undefined
    };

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
            const errorData = await response.json();
            throw new Error(errorData.error);
        }

        updateSavedReminderTitle(data.habit.id, submittedTitle, data.user?.id);
        await goto('/habits');
    }
</script>

<div class="py-2">
    <HabitForm {initialData} onSubmit={handleSubmit} categories={data.categories}/>
</div>