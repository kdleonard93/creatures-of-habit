import { describe, it, expect } from 'vitest';
import {
	sortHabitsForDisplay,
	filterHabits,
	countHabitsByStatus,
	type SortableHabit
} from '$lib/utils/habitSorting';

function makeHabit(overrides: Partial<SortableHabit> = {}): SortableHabit {
	return {
		title: 'Default Habit',
		description: '',
		difficulty: 'medium',
		category: { id: 'cat-1', name: 'Health' },
		isActiveToday: true,
		completedToday: false,
		...overrides
	};
}

describe('habitSorting utilities', () => {
	it('sorts due-today incomplete habits first, then completed today, then upcoming, alphabetically within each group', () => {
		const habits = [
			makeHabit({ title: 'Zebra Upcoming', isActiveToday: false, completedToday: false }),
			makeHabit({ title: 'Beta Done', isActiveToday: true, completedToday: true }),
			makeHabit({ title: 'Delta Due', isActiveToday: true, completedToday: false }),
			makeHabit({ title: 'Alpha Upcoming', isActiveToday: false, completedToday: false }),
			makeHabit({ title: 'Alpha Done', isActiveToday: true, completedToday: true }),
			makeHabit({ title: 'Alpha Due', isActiveToday: true, completedToday: false })
		];

		const sorted = sortHabitsForDisplay(habits);

		expect(sorted.map((h) => h.title)).toEqual([
			'Alpha Due',
			'Delta Due',
			'Alpha Done',
			'Beta Done',
			'Alpha Upcoming',
			'Zebra Upcoming'
		]);
	});

	it('counts habits accurately across all status buckets', () => {
		const habits = [
			makeHabit({ isActiveToday: true, completedToday: false }),
			makeHabit({ isActiveToday: true, completedToday: false }),
			makeHabit({ isActiveToday: true, completedToday: true }),
			makeHabit({ isActiveToday: false, completedToday: false })
		];

		expect(countHabitsByStatus(habits)).toEqual({
			all: 4,
			due: 2,
			completed: 1,
			upcoming: 1
		});
	});

	it('filters by status, difficulty, category, and search query', () => {
		const habits = [
			makeHabit({
				title: 'Morning Run',
				description: '5k around the park',
				difficulty: 'hard',
				category: { id: 'fitness', name: 'Fitness' },
				isActiveToday: true,
				completedToday: false
			}),
			makeHabit({
				title: 'Read 20 Pages',
				description: 'Non-fiction before bed',
				difficulty: 'medium',
				category: { id: 'learning', name: 'Learning' },
				isActiveToday: true,
				completedToday: true
			}),
			makeHabit({
				title: 'Weekly Meal Prep',
				description: 'Cook lunches',
				difficulty: 'easy',
				category: { id: 'fitness', name: 'Fitness' },
				isActiveToday: false,
				completedToday: false
			})
		];

		expect(
			filterHabits(habits, { status: 'due', difficulty: 'all', categoryId: 'all', search: '' }).map(
				(h) => h.title
			)
		).toEqual(['Morning Run']);

		expect(
			filterHabits(habits, {
				status: 'completed',
				difficulty: 'all',
				categoryId: 'all',
				search: ''
			}).map((h) => h.title)
		).toEqual(['Read 20 Pages']);

		expect(
			filterHabits(habits, {
				status: 'upcoming',
				difficulty: 'all',
				categoryId: 'all',
				search: ''
			}).map((h) => h.title)
		).toEqual(['Weekly Meal Prep']);

		expect(
			filterHabits(habits, {
				status: 'all',
				difficulty: 'all',
				categoryId: 'fitness',
				search: 'park'
			}).map((h) => h.title)
		).toEqual(['Morning Run']);

		expect(
			filterHabits(habits, {
				status: 'all',
				difficulty: 'easy',
				categoryId: 'all',
				search: ''
			}).map((h) => h.title)
		).toEqual(['Weekly Meal Prep']);
	});
});
