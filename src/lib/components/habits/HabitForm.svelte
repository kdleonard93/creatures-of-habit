<script lang="ts">
	import { onMount } from 'svelte';
	import { Button } from '$lib/components/ui/button';
	import { Card, CardContent, CardHeader, CardTitle } from '$lib/components/ui/card';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import * as Select from '$lib/components/ui/select';
	import type { Selected } from 'bits-ui';
	import type { HabitData, HabitFrequency, HabitDifficulty } from '$lib/types';
	import { getDateOnlyInTimeZone } from '$lib/shared/streaks/schedule';

	const {
		onSubmit,
		initialData = null,
		categories
	} = $props<{
		onSubmit: (data: HabitData) => Promise<void>;
		initialData?: HabitData | null;
		categories: Array<{ id: string; name: string }>;
	}>();

	function getInitialFormData(): HabitData {
		if (!initialData) {
			return {
				title: '',
				description: '',
				frequency: 'daily',
				difficulty: 'medium',
				startDate: '',
				endDate: '',
				categoryId: categories[0]?.id,
				customFrequency: { days: [] }
			};
		}
		return {
			...initialData,
			description: initialData.description ?? '',
			startDate: initialData.startDate?.slice(0, 10) ?? '',
			endDate: initialData.endDate?.slice(0, 10) ?? '',
			customFrequency: { days: [...(initialData.customFrequency?.days ?? [])] }
		};
	}

	// Read once: a background data refresh must not overwrite edits in progress.
	let formData = $state<HabitData>(getInitialFormData());

	let errors = $state({
		title: '',
		frequency: '',
		category: '',
		dates: '',
		general: ''
	});

	let isSubmitting = $state(false);
	let selected = $state<Selected<string> | undefined>(undefined);

	// Set the default start date on the client so SSR (UTC on Railway) does not
	// pick tomorrow's date for users in western timezones.
	onMount(() => {
		if (!initialData && !formData.startDate) {
			formData.startDate = getDateOnlyInTimeZone(
				new Date(),
				Intl.DateTimeFormat().resolvedOptions().timeZone
			);
		}
	});

	$effect(() => {
		selected = formData.categoryId
			? {
					value: formData.categoryId,
					label:
						categories.find((cat: { id: string; name: string }) => cat.id === formData.categoryId)
							?.name || ''
				}
			: undefined;
	});

	const difficulties: { value: HabitDifficulty; label: string }[] = [
		{ value: 'easy', label: 'Easy' },
		{ value: 'medium', label: 'Medium' },
		{ value: 'hard', label: 'Hard' }
	];

	const frequencies: { value: HabitFrequency; label: string }[] = [
		{ value: 'daily', label: 'Daily' },
		{ value: 'weekly', label: 'Weekly' },
		{ value: 'custom', label: 'Custom' }
	];

	const weekDays = [
		{ value: 0, label: 'Sunday' },
		{ value: 1, label: 'Monday' },
		{ value: 2, label: 'Tuesday' },
		{ value: 3, label: 'Wednesday' },
		{ value: 4, label: 'Thursday' },
		{ value: 5, label: 'Friday' },
		{ value: 6, label: 'Saturday' }
	];

	function handleDaySelect(day: number, checked: boolean) {
		const days = formData.customFrequency?.days ?? [];
		const nextDays = checked
			? Array.from(new Set([...days, day])).sort((a, b) => a - b)
			: days.filter((d) => d !== day);
		formData.customFrequency = {
			...formData.customFrequency,
			days: nextDays
		};
	}

	function handleSubmit(event: Event) {
		event.preventDefault();
		void submitForm();
	}

	async function submitForm() {
		if (isSubmitting) return;

		errors = {
			title: '',
			frequency: '',
			category: '',
			dates: '',
			general: ''
		};

		const trimmedTitle = formData.title.trim();
		if (!trimmedTitle) {
			errors.title = 'Title is required';
			return;
		}

		if (categories.length > 0 && !formData.categoryId && !initialData) {
			errors.category = 'Please select a category';
			return;
		}

		if (formData.frequency === 'custom' && !formData.customFrequency?.days?.length) {
			errors.frequency = 'Please select at least one day';
			return;
		}

		if (!formData.startDate) {
			errors.dates = 'Start date is required';
			return;
		}

		if (formData.endDate && formData.endDate < formData.startDate) {
			errors.dates = 'End date cannot be before start date';
			return;
		}

		const payload: HabitData = {
			...formData,
			title: trimmedTitle,
			description: formData.description?.trim() ? formData.description.trim() : undefined,
			categoryId: formData.categoryId || undefined,
			endDate: formData.endDate || undefined
		};

		isSubmitting = true;
		try {
			await onSubmit(payload);
		} catch (error) {
			console.error('Error submitting habit:', error);
			const fallback = initialData
				? 'Failed to update habit. Please try again.'
				: 'Failed to create habit. Please try again.';
			errors.general = error instanceof Error && error.message ? error.message : fallback;
		} finally {
			isSubmitting = false;
		}
	}

	function handleSelectedChange(next: Selected<string> | undefined) {
		formData.categoryId = next ? next.value : undefined;
	}
</script>

<Card class="mx-auto w-full max-w-xl">
	<CardHeader class="space-y-1">
		<CardTitle class="text-2xl">{initialData ? 'Edit' : 'Create New'} Habit</CardTitle>
		<p class="text-sm text-muted-foreground">
			Choose a schedule and difficulty that fits your daily routine.
		</p>
	</CardHeader>
	<CardContent>
		<form class="space-y-5" onsubmit={handleSubmit}>
			<!-- Title -->
			<div class="space-y-1.5">
				<Label for="title">Title</Label>
				<Input id="title" bind:value={formData.title} placeholder="e.g. Read 20 pages" />
				{#if errors.title}
					<p class="text-xs font-medium text-destructive">{errors.title}</p>
				{/if}
			</div>

			<!-- Category -->
			{#if categories.length > 0}
				<div class="space-y-1.5">
					<Label for="category">Category</Label>
					<Select.Root {selected} onSelectedChange={handleSelectedChange}>
						<Select.Trigger id="category">
							<Select.Value placeholder="Select a category" />
						</Select.Trigger>
						<Select.Content>
							{#each categories as category (category.id)}
								<Select.Item value={category.id} label={category.name}>
									{category.name}
								</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
					{#if errors.category}
						<p class="text-xs font-medium text-destructive">{errors.category}</p>
					{/if}
				</div>
			{/if}

			<!-- Description -->
			<div class="space-y-1.5">
				<Label for="description">Description (Optional)</Label>
				<Input
					id="description"
					bind:value={formData.description}
					placeholder="Describe what counts as complete"
				/>
			</div>

			<!-- Frequency -->
			<div class="space-y-2">
				<Label>Frequency</Label>
				<div class="grid grid-cols-3 gap-3">
					{#each frequencies as freq}
						<button
							type="button"
							aria-pressed={formData.frequency === freq.value}
							class="rounded-xl border px-3 py-3 text-center text-sm font-medium transition-all {formData.frequency ===
							freq.value
								? 'border-primary bg-primary/15 text-foreground ring-1 ring-primary/40'
								: 'border-border bg-surface/50 text-muted-foreground hover:border-foreground/25 hover:text-foreground'}"
							onclick={() => (formData.frequency = freq.value)}
						>
							{freq.label}
						</button>
					{/each}
				</div>
				{#if formData.frequency === 'weekly'}
					<p class="text-xs text-muted-foreground">
						Weekly habits repeat on the weekday of your start date.
					</p>
				{/if}
				{#if errors.frequency}
					<p class="text-xs font-medium text-destructive">{errors.frequency}</p>
				{/if}
			</div>

			<!-- Custom Frequency Options -->
			{#if formData.frequency === 'custom'}
				<div class="space-y-2 rounded-xl border border-border/80 bg-surface/50 p-4">
					<Label>Select Days</Label>
					<div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
						{#each weekDays as day}
							{@const checked = formData.customFrequency?.days?.includes(day.value)}
							<label
								class="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors {checked
									? 'border-primary bg-primary/15 text-foreground'
									: 'border-border bg-card text-muted-foreground hover:text-foreground'}"
							>
								<input
									type="checkbox"
									class="accent-primary"
									{checked}
									onchange={(e) => handleDaySelect(day.value, e.currentTarget.checked)}
								/>
								<span>{day.label}</span>
							</label>
						{/each}
					</div>
				</div>
			{/if}

			<!-- Difficulty -->
			<div class="space-y-2">
				<Label>Difficulty</Label>
				<div class="grid grid-cols-3 gap-3">
					{#each difficulties as diff}
						{@const active = formData.difficulty === diff.value}
						<button
							type="button"
							aria-pressed={active}
							class="rounded-xl border px-3 py-3 text-center text-sm font-semibold transition-all {active
								? diff.value === 'easy'
									? 'border-easy bg-easy/15 text-easy ring-1 ring-easy/40'
									: diff.value === 'medium'
										? 'border-medium bg-medium/15 text-medium ring-1 ring-medium/40'
										: 'border-hard bg-hard/15 text-hard ring-1 ring-hard/40'
								: 'border-border bg-surface/50 text-muted-foreground hover:border-foreground/25 hover:text-foreground'}"
							onclick={() => (formData.difficulty = diff.value)}
						>
							{diff.label}
						</button>
					{/each}
				</div>
			</div>

			<!-- Start & Optional End Date -->
			<div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
				<div class="space-y-1.5">
					<Label for="startDate">Start Date</Label>
					<Input id="startDate" type="date" bind:value={formData.startDate} />
				</div>
				<div class="space-y-1.5">
					<div class="flex items-center justify-between">
						<Label for="endDate">End Date (Optional)</Label>
						{#if formData.endDate}
							<button
								type="button"
								onclick={() => (formData.endDate = '')}
								class="text-xs font-medium text-muted-foreground hover:text-foreground"
							>
								Clear
							</button>
						{/if}
					</div>
					<Input
						id="endDate"
						type="date"
						min={formData.startDate || undefined}
						bind:value={formData.endDate}
					/>
				</div>
			</div>
			{#if errors.dates}
				<p class="text-xs font-medium text-destructive">{errors.dates}</p>
			{/if}

			{#if errors.general}
				<div
					class="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
				>
					{errors.general}
				</div>
			{/if}

			<Button type="submit" class="w-full" size="lg" disabled={isSubmitting}>
				{#if isSubmitting}
					{initialData ? 'Updating...' : 'Creating...'}
				{:else}
					{initialData ? 'Update' : 'Create'} Habit
				{/if}
			</Button>
		</form>
	</CardContent>
</Card>
