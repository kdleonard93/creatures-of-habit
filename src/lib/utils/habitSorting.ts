export type HabitStatusFilter = 'all' | 'due' | 'completed' | 'upcoming';

export interface SortableHabit {
	title: string;
	description?: string | null;
	difficulty: string;
	category?: { id: string; name: string } | null;
	isActiveToday: boolean;
	completedToday: boolean;
}

export interface HabitFilterOptions {
	status: HabitStatusFilter;
	difficulty: string;
	categoryId: string;
	search: string;
}

function habitPriority(habit: Pick<SortableHabit, 'isActiveToday' | 'completedToday'>): number {
	if (habit.isActiveToday && !habit.completedToday) return 0; // Due today
	if (habit.completedToday) return 1; // Completed today
	return 2; // Upcoming / not scheduled today
}

export function sortHabitsForDisplay<T extends SortableHabit>(habits: readonly T[]): T[] {
	return [...habits].sort((a, b) => {
		const priorityDiff = habitPriority(a) - habitPriority(b);
		if (priorityDiff !== 0) return priorityDiff;
		return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
	});
}

export function countHabitsByStatus(
	habits: readonly Pick<SortableHabit, 'isActiveToday' | 'completedToday'>[]
): Record<HabitStatusFilter, number> {
	let due = 0;
	let completed = 0;
	let upcoming = 0;

	for (const habit of habits) {
		if (habit.completedToday) {
			completed += 1;
		} else if (habit.isActiveToday) {
			due += 1;
		} else {
			upcoming += 1;
		}
	}

	return {
		all: habits.length,
		due,
		completed,
		upcoming
	};
}

export function filterHabits<T extends SortableHabit>(
	habits: readonly T[],
	options: HabitFilterOptions
): T[] {
	const query = options.search.trim().toLowerCase();

	return habits.filter((habit) => {
		if (options.status === 'due' && (!habit.isActiveToday || habit.completedToday)) {
			return false;
		}
		if (options.status === 'completed' && !habit.completedToday) {
			return false;
		}
		if (options.status === 'upcoming' && (habit.isActiveToday || habit.completedToday)) {
			return false;
		}

		if (options.difficulty !== 'all' && habit.difficulty.toLowerCase() !== options.difficulty) {
			return false;
		}

		if (options.categoryId !== 'all') {
			const habitCatId = habit.category?.id ?? 'uncategorized';
			if (habitCatId !== options.categoryId) {
				return false;
			}
		}

		if (query) {
			const titleMatch = habit.title.toLowerCase().includes(query);
			const descMatch = (habit.description ?? '').toLowerCase().includes(query);
			if (!titleMatch && !descMatch) {
				return false;
			}
		}

		return true;
	});
}
