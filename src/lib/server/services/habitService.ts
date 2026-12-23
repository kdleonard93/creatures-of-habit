import { and, eq, inArray, or } from 'drizzle-orm';
import { db } from '$lib/server/db';
import {
	habit,
	habitCategory,
	habitCompletion,
	habitFrequency,
	habitStreak
} from '$lib/server/db/schema';
import {
	getDateOnlyInTimeZone,
	getEffectiveCurrentStreak,
	parseCustomDays,
	type HabitFrequencyName
} from '$lib/shared/streaks/schedule';
import { getHabitStatus } from '$lib/utils/habitStatus';
import type { HabitFrequency } from '$lib/types';

export class HabitServiceError extends Error {
	constructor(
		message: string,
		public readonly code: string,
		public readonly statusCode = 400
	) {
		super(message);
		this.name = 'HabitServiceError';
	}
}

export const DEFAULT_HABIT_CATEGORIES = [
	{ name: 'Health', description: 'Physical and mental well-being habits' },
	{ name: 'Productivity', description: 'Work and task management habits' },
	{ name: 'Learning', description: 'Educational and skill development habits' },
	{ name: 'Social', description: 'Relationships and communication habits' },
	{ name: 'Creativity', description: 'Artistic and creative habits' },
	{ name: 'Personal Growth', description: 'Self-improvement and development habits' }
] as const;

const DEFAULT_CATEGORY_NAMES = DEFAULT_HABIT_CATEGORIES.map((category) => category.name);

export interface CategorySummary {
	id: string;
	name: string;
	description: string | null;
}

export interface DailyProgressStats {
	total: number;
	completed: number;
	percentage: number;
}

export interface EnrichedHabit {
	id: string;
	title: string;
	description: string | null;
	difficulty: 'easy' | 'medium' | 'hard';
	categoryId: string | null;
	category: { id: string; name: string; description: string | null } | null;
	frequency: HabitFrequency;
	customFrequency: { days: number[] } | undefined;
	startDate: string;
	endDate: string | null;
	reminderTime: string | null;
	isActive: boolean;
	createdAt: string;
	completedToday: boolean;
	isActiveToday: boolean;
	nextActiveDate: string | null;
	daysUntilActive: number;
	availabilityMessage: string;
	currentStreak: number;
	longestStreak: number;
}

/** Verify a category ID belongs to the given user before attaching it to a habit. */
export async function categoryBelongsToUser(categoryId: string, userId: string): Promise<boolean> {
	const [row] = await db
		.select({ id: habitCategory.id })
		.from(habitCategory)
		.where(and(eq(habitCategory.id, categoryId), eq(habitCategory.userId, userId)));
	return Boolean(row);
}

/**
 * Idempotently seed any missing default categories for a user and return them.
 * Used directly by server loads and by POST /api/categories/defaults.
 */
export async function ensureDefaultCategories(userId: string): Promise<CategorySummary[]> {
	const existing = await db
		.select({ name: habitCategory.name })
		.from(habitCategory)
		.where(eq(habitCategory.userId, userId));

	const existingNames = new Set(existing.map((category) => category.name));
	const missing = DEFAULT_HABIT_CATEGORIES.filter((category) => !existingNames.has(category.name));

	if (missing.length > 0) {
		await db
			.insert(habitCategory)
			.values(
				missing.map((category) => ({
					userId,
					name: category.name,
					description: category.description,
					isDefault: true
				}))
			)
			// Untargeted ON CONFLICT DO NOTHING handles concurrent inserts cleanly.
			.onConflictDoNothing();
	}

	return db
		.select({
			id: habitCategory.id,
			name: habitCategory.name,
			description: habitCategory.description
		})
		.from(habitCategory)
		.where(
			and(
				eq(habitCategory.userId, userId),
				or(
					eq(habitCategory.isDefault, true),
					inArray(habitCategory.name, DEFAULT_CATEGORY_NAMES)
				)
			)
		);
}

/**
 * Load all non-archived habits for a user in parallel with today's completions
 * and streak rows, computing schedule status and effective streaks in one pass.
 */
export async function loadUserHabitsWithStatus(
	userId: string,
	timeZone: string,
	now: Date = new Date()
): Promise<EnrichedHabit[]> {
	const today = getDateOnlyInTimeZone(now, timeZone);

	const [habits, todayCompletions, streaks] = await Promise.all([
		db
			.select({
				id: habit.id,
				title: habit.title,
				description: habit.description,
				difficulty: habit.difficulty,
				categoryId: habit.categoryId,
				category: {
					id: habitCategory.id,
					name: habitCategory.name,
					description: habitCategory.description
				},
				frequency: habitFrequency.name,
				customFrequency: habitFrequency.days,
				startDate: habit.startDate,
				endDate: habit.endDate,
				reminderTime: habit.reminderTime,
				isActive: habit.isActive,
				createdAt: habit.createdAt
			})
			.from(habit)
			.leftJoin(habitFrequency, eq(habit.frequencyId, habitFrequency.id))
			.leftJoin(habitCategory, eq(habit.categoryId, habitCategory.id))
			.where(and(eq(habit.userId, userId), eq(habit.isArchived, false))),
		db
			.select({ habitId: habitCompletion.habitId })
			.from(habitCompletion)
			.where(and(eq(habitCompletion.userId, userId), eq(habitCompletion.completedAt, today))),
		db
			.select({
				habitId: habitStreak.habitId,
				currentStreak: habitStreak.currentStreak,
				longestStreak: habitStreak.longestStreak,
				lastCompletedAt: habitStreak.lastCompletedAt
			})
			.from(habitStreak)
			.where(eq(habitStreak.userId, userId))
	]);

	const completedTodaySet = new Set(todayCompletions.map((row) => row.habitId));
	const streakMap = new Map(streaks.map((row) => [row.habitId, row]));

	return habits.map((h) => {
		const frequency: HabitFrequency =
			h.frequency === 'weekly' || h.frequency === 'custom' ? h.frequency : 'daily';
		const parsedDays = parseCustomDays(h.customFrequency);
		const customFrequency = parsedDays ? { days: parsedDays } : undefined;
		const completedToday = completedTodaySet.has(h.id);
		const streakInfo = streakMap.get(h.id);

		const effectiveStreak = getEffectiveCurrentStreak(
			streakInfo?.currentStreak ?? 0,
			streakInfo?.lastCompletedAt ?? null,
			{
				frequency: frequency as HabitFrequencyName,
				days: customFrequency?.days ?? null,
				startDate: (h.startDate ?? h.createdAt ?? '1970-01-01').slice(0, 10)
			},
			today
		);

		const status = getHabitStatus(
			{
				frequency,
				customFrequency,
				createdAt: h.createdAt,
				startDate: h.startDate,
				endDate: h.endDate,
				isActive: h.isActive
			},
			completedToday ? { completedAt: today } : null,
			completedToday,
			now,
			timeZone
		);

		return {
			...h,
			category: h.category?.id ? h.category : null,
			frequency,
			customFrequency,
			completedToday,
			isActiveToday: status.isActiveToday,
			nextActiveDate: status.nextActiveDate,
			daysUntilActive: status.daysUntilActive,
			availabilityMessage: status.availabilityMessage,
			currentStreak: effectiveStreak,
			longestStreak: streakInfo?.longestStreak ?? 0
		};
	});
}

/**
 * Derive today's daily progress summary directly from enriched non-archived habits.
 * Counts every habit due today (whether completed or still remaining), avoiding
 * extra DB reads/writes against daily_habit_tracker.
 */
export function computeDailyProgress(
	habits: readonly Pick<EnrichedHabit, 'isActiveToday' | 'completedToday'>[]
): DailyProgressStats {
	let total = 0;
	let completed = 0;

	for (const item of habits) {
		if (item.completedToday) {
			total += 1;
			completed += 1;
		} else if (item.isActiveToday) {
			total += 1;
		}
	}

	const percentage = total > 0 ? Math.round((completed / total) * 100) : 0;
	return { total, completed, percentage };
}
