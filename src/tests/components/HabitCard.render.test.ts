import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/svelte';
import HabitCard from '$lib/components/habits/HabitCard.svelte';

const baseHabit = {
	id: 'habit-1',
	title: 'Read 20 Pages',
	description: 'Before sleep',
	frequency: 'daily' as const,
	difficulty: 'medium',
	category: { id: 'cat-1', name: 'Learning' },
	isActiveToday: true,
	completedToday: false,
	availabilityMessage: '',
	nextActiveDate: null,
	currentStreak: 0,
	longestStreak: 0
};

describe('HabitCard (rendered)', () => {
	it('displays base XP for zero streak and hides the streak badge', () => {
		render(HabitCard, {
			props: {
				habit: baseHabit,
				onEdit: vi.fn(),
				onDelete: vi.fn(),
				onComplete: vi.fn(),
				showReminder: false
			}
		});

		expect(screen.getByText('Read 20 Pages')).toBeInTheDocument();
		expect(screen.getByText('20 XP')).toBeInTheDocument();
		expect(screen.queryByText(/streak/i)).not.toBeInTheDocument();
	});

	it('displays active streak badge and streak-boosted XP when currentStreak > 0', () => {
		render(HabitCard, {
			props: {
				habit: { ...baseHabit, difficulty: 'hard', currentStreak: 10, longestStreak: 14 },
				onEdit: vi.fn(),
				onDelete: vi.fn(),
				onComplete: vi.fn(),
				showReminder: false
			}
		});

		// Hard base 40 XP * 1.5x (10d streak cap) = 60 XP
		expect(screen.getByText('60 XP')).toBeInTheDocument();
		expect(screen.getByText('10d streak')).toBeInTheDocument();
	});

	it('disables the complete button and shows loading copy while completing', () => {
		render(HabitCard, {
			props: {
				habit: baseHabit,
				onEdit: vi.fn(),
				onDelete: vi.fn(),
				onComplete: vi.fn(),
				completing: true,
				showReminder: false
			}
		});

		const btn = screen.getByRole('button', { name: /Completing/i });
		expect(btn).toBeDisabled();
	});

	it('invokes edit, delete, and complete callbacks with habit info', async () => {
		const onEdit = vi.fn();
		const onDelete = vi.fn();
		const onComplete = vi.fn();

		render(HabitCard, {
			props: {
				habit: baseHabit,
				onEdit,
				onDelete,
				onComplete,
				showReminder: false
			}
		});

		await fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
		await fireEvent.click(screen.getByLabelText('Edit Read 20 Pages'));
		await fireEvent.click(screen.getByLabelText('Delete Read 20 Pages'));

		expect(onComplete).toHaveBeenCalledWith('habit-1');
		expect(onEdit).toHaveBeenCalledWith('habit-1');
		expect(onDelete).toHaveBeenCalledWith('habit-1', 'Read 20 Pages');
	});

	it('uses frequency-appropriate streak units and avoids contradicting HabitCountdown with redundant text', () => {
		render(HabitCard, {
			props: {
				habit: {
					...baseHabit,
					frequency: 'weekly' as const,
					isActiveToday: false,
					completedToday: false,
					nextActiveDate: '2099-01-01',
					availabilityMessage: 'Available in 3 days',
					currentStreak: 4,
					longestStreak: 6
				},
				onEdit: vi.fn(),
				onDelete: vi.fn(),
				onComplete: vi.fn(),
				showReminder: false
			}
		});

		expect(screen.getByText('4w streak')).toBeInTheDocument();
		expect(screen.getByText('Available in:')).toBeInTheDocument();
		expect(screen.queryByText('Available in 3 days')).not.toBeInTheDocument();
	});
});
