import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';

// External boundaries only: SvelteKit navigation, toasts, and the network.
const mocks = vi.hoisted(() => ({
	invalidateAll: vi.fn(),
	toastSuccess: vi.fn(),
	toastError: vi.fn()
}));

vi.mock('$app/navigation', () => ({ invalidateAll: mocks.invalidateAll }));
vi.mock('svelte-sonner', () => ({
	toast: { success: mocks.toastSuccess, error: mocks.toastError }
}));

import HabitReminder from '$lib/components/habits/HabitReminder.svelte';

const habitId = 'habit-123';

describe('HabitReminder (rendered)', () => {
	let fetchMock: ReturnType<typeof vi.fn>;

	beforeEach(() => {
		vi.clearAllMocks();
		fetchMock = vi.fn().mockImplementation(async () => new Response('{}', { status: 200 }));
		vi.stubGlobal('fetch', fetchMock);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	function expectSaved(time: string | null) {
		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe(`/api/habits/${habitId}/reminder`);
		expect(init.method).toBe('PUT');
		expect(JSON.parse(init.body)).toEqual({ time });
	}

	it('saves the selected time to the server and refreshes the page data', async () => {
		render(HabitReminder, { props: { habitId, reminderTime: null } });

		await fireEvent.input(screen.getByLabelText('Reminder time'), { target: { value: '09:00' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Set Reminder' }));

		await waitFor(() => expect(mocks.invalidateAll).toHaveBeenCalledTimes(1));
		expectSaved('09:00');
		expect(mocks.toastSuccess).toHaveBeenCalledWith('Reminder set for 09:00');
	});

	it('asks for a time instead of saving an empty one', async () => {
		render(HabitReminder, { props: { habitId, reminderTime: null } });
		await fireEvent.click(screen.getByRole('button', { name: 'Set Reminder' }));

		expect(mocks.toastError).toHaveBeenCalledWith('Please select a time for the reminder');
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('shows the saved time and removes it', async () => {
		render(HabitReminder, { props: { habitId, reminderTime: '08:30' } });
		expect(screen.getByText('Set for 08:30')).toBeInTheDocument();

		await fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

		await waitFor(() => expect(mocks.toastSuccess).toHaveBeenCalledWith('Reminder removed'));
		expectSaved(null);
	});

	it('shows the server error and keeps the reminder when removal fails', async () => {
		fetchMock.mockResolvedValue(
			new Response(JSON.stringify({ error: 'Habit not found' }), { status: 404 })
		);
		render(HabitReminder, { props: { habitId, reminderTime: '08:30' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

		await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith('Habit not found'));
		expect(screen.getByText('Set for 08:30')).toBeInTheDocument();
		expect(mocks.invalidateAll).not.toHaveBeenCalled();
	});
});
