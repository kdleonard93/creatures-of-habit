import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/svelte';
import { readable } from 'svelte/store';

// External boundaries only: page store, notification manager, and toast provider.
const mocks = vi.hoisted(() => ({
	scheduleNotification: vi.fn(),
	clearNotification: vi.fn(),
	toastSuccess: vi.fn(),
	toastError: vi.fn(),
	userId: 'user-owner-1'
}));

vi.mock('$app/stores', () => ({
	page: readable({
		data: {
			user: { id: mocks.userId }
		}
	})
}));

vi.mock('$lib/notifications/NotificationManager', async (importOriginal) => {
	const actual = await importOriginal<typeof import('$lib/notifications/NotificationManager')>();
	return {
		...actual,
		notificationManager: {
			scheduleNotification: mocks.scheduleNotification,
			clearNotification: mocks.clearNotification
		}
	};
});

vi.mock('svelte-sonner', () => ({
	toast: {
		success: mocks.toastSuccess,
		error: mocks.toastError
	}
}));

import HabitReminder from '$lib/components/habits/HabitReminder.svelte';

const habitId = 'test-habit-123';
const habitTitle = 'Test Habit';

function timeInput(container: HTMLElement): HTMLInputElement {
	const input = container.querySelector('input[type="time"]');
	if (!input) throw new Error('time input not rendered');
	return input as HTMLInputElement;
}

describe('HabitReminder (rendered)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		localStorage.clear();
		mocks.userId = 'user-owner-1';
	});

	it('schedules a reminder owned by the signed-in user when a time is set', async () => {
		const { container } = render(HabitReminder, {
			props: { habitId, habitTitle }
		});

		await fireEvent.input(timeInput(container), { target: { value: '09:00' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Set Reminder' }));

		expect(mocks.scheduleNotification).toHaveBeenCalledTimes(1);
		expect(mocks.scheduleNotification).toHaveBeenCalledWith(
			`habit-reminder-${habitId}`,
			`Time to complete your habit: ${habitTitle}`,
			'email',
			'Habit Reminder',
			expect.any(Number),
			'reminder',
			{ repeatTime: '09:00', habitTitle }
		);
		expect(mocks.toastSuccess).toHaveBeenCalledWith('Reminder set for 09:00');

		expect(screen.getByText('Set for 09:00')).toBeInTheDocument();
		expect(mocks.clearNotification).not.toHaveBeenCalled();

		const saved = localStorage.getItem(`reminder_${habitId}`);
		expect(saved).not.toBeNull();
		expect(JSON.parse(saved as string)).toEqual({
			time: '09:00',
			habitTitle,
			ownerId: 'user-owner-1'
		});
	});

	it('shows an error and does not schedule when no time is selected', async () => {
		render(HabitReminder, { props: { habitId, habitTitle } });

		await fireEvent.click(screen.getByRole('button', { name: 'Set Reminder' }));

		expect(mocks.toastError).toHaveBeenCalledWith('Please select a time for the reminder');
		expect(mocks.scheduleNotification).not.toHaveBeenCalled();
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
	});

	it('loads and re-schedules an owned reminder from localStorage, and removes it on request', async () => {
		localStorage.setItem(
			`reminder_${habitId}`,
			JSON.stringify({ time: '08:30', habitTitle, ownerId: 'user-owner-1' })
		);

		render(HabitReminder, { props: { habitId, habitTitle } });

		expect(screen.getByText('Set for 08:30')).toBeInTheDocument();
		expect(mocks.scheduleNotification).toHaveBeenCalledTimes(1);

		await fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

		expect(mocks.clearNotification).toHaveBeenCalledWith(`habit-reminder-${habitId}`);
		expect(mocks.toastSuccess).toHaveBeenCalledWith('Reminder removed');
		expect(localStorage.getItem(`reminder_${habitId}`)).toBeNull();
		expect(screen.queryByText('Set for 08:30')).not.toBeInTheDocument();
	});

	it('ignores unowned legacy reminders and reminders belonging to another user', () => {
		localStorage.setItem(
			`reminder_${habitId}`,
			JSON.stringify({ time: '08:30', habitTitle, ownerId: 'other-user' })
		);

		render(HabitReminder, { props: { habitId, habitTitle } });
		expect(screen.queryByText('Set for 08:30')).not.toBeInTheDocument();
		expect(mocks.scheduleNotification).not.toHaveBeenCalled();
	});

	it('syncs saved reminder title in localStorage when rendered with a renamed habit', () => {
		localStorage.setItem(
			`reminder_${habitId}`,
			JSON.stringify({ time: '08:30', habitTitle: 'Old Habit Title', ownerId: 'user-owner-1' })
		);

		render(HabitReminder, { props: { habitId, habitTitle: 'Renamed Habit' } });

		expect(JSON.parse(localStorage.getItem(`reminder_${habitId}`)!)).toEqual({
			time: '08:30',
			habitTitle: 'Renamed Habit',
			ownerId: 'user-owner-1'
		});
		expect(mocks.scheduleNotification).toHaveBeenCalledWith(
			`habit-reminder-${habitId}`,
			'Time to complete your habit: Renamed Habit',
			'email',
			'Habit Reminder',
			expect.any(Number),
			'reminder',
			{ repeatTime: '08:30', habitTitle: 'Renamed Habit' }
		);
	});
});
