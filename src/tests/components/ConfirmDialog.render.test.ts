import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/svelte';
import ConfirmDialog from '$lib/components/ui/ConfirmDialog.svelte';

describe('ConfirmDialog (rendered)', () => {
	it('renders nothing when closed', () => {
		render(ConfirmDialog, {
			props: {
				open: false,
				title: 'Delete habit?',
				description: 'Are you sure?',
				onConfirm: vi.fn(),
				onCancel: vi.fn()
			}
		});

		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
	});

	it('renders title and description and invokes confirm/cancel handlers when open', async () => {
		const onConfirm = vi.fn();
		const onCancel = vi.fn();

		render(ConfirmDialog, {
			props: {
				open: true,
				title: 'Delete habit?',
				description: 'Move "Morning Run" to Deleted Habits?',
				confirmLabel: 'Delete Habit',
				onConfirm,
				onCancel
			}
		});

		expect(screen.getByRole('dialog')).toBeInTheDocument();
		expect(screen.getByText('Delete habit?')).toBeInTheDocument();
		expect(screen.getByText('Move "Morning Run" to Deleted Habits?')).toBeInTheDocument();

		await fireEvent.click(screen.getByRole('button', { name: 'Delete Habit' }));
		expect(onConfirm).toHaveBeenCalledTimes(1);

		await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(onCancel).toHaveBeenCalledTimes(1);
	});

	it('closes on Escape key when not loading', async () => {
		const onCancel = vi.fn();

		render(ConfirmDialog, {
			props: {
				open: true,
				title: 'Reset quest?',
				description: 'Delete today quest progress?',
				onConfirm: vi.fn(),
				onCancel
			}
		});

		await fireEvent.keyDown(window, { key: 'Escape' });
		expect(onCancel).toHaveBeenCalledTimes(1);
	});
});
