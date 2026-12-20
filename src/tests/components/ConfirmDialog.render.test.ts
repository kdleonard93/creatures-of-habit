import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import ConfirmDialog from '$lib/components/ui/ConfirmDialog.svelte';

describe('ConfirmDialog (rendered)', () => {
	const originalAnimate = Element.prototype.animate;

	beforeEach(() => {
		// jsdom does not implement Web Animations API used by Svelte outro transitions.
		if (!Element.prototype.animate) {
			Element.prototype.animate = vi.fn().mockImplementation(() => ({
				finished: Promise.resolve(),
				cancel: vi.fn(),
				finish: vi.fn(),
				play: vi.fn(),
				pause: vi.fn(),
				onfinish: null,
				oncancel: null
			})) as unknown as typeof Element.prototype.animate;
		}
	});

	afterEach(() => {
		Element.prototype.animate = originalAnimate;
	});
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

	it('moves focus inside on open, traps Tab navigation, and restores focus on close', async () => {
		const opener = document.createElement('button');
		opener.textContent = 'Open Modal';
		document.body.appendChild(opener);
		opener.focus();
		expect(document.activeElement).toBe(opener);

		const { rerender } = render(ConfirmDialog, {
			props: {
				open: true,
				title: 'Delete habit?',
				description: 'Confirm action',
				confirmLabel: 'Delete',
				onConfirm: vi.fn(),
				onCancel: vi.fn()
			}
		});

		const cancelBtn = screen.getByRole('button', { name: 'Cancel' });
		const confirmBtn = screen.getByRole('button', { name: 'Delete' });

		await waitFor(() => expect(document.activeElement).toBe(cancelBtn));

		// Shift+Tab from first button wraps to last button inside dialog
		await fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
		expect(document.activeElement).toBe(confirmBtn);

		// Tab from last button wraps back to first button inside dialog
		await fireEvent.keyDown(window, { key: 'Tab' });
		expect(document.activeElement).toBe(cancelBtn);

		await rerender({
			open: false,
			title: 'Delete habit?',
			description: 'Confirm action',
			confirmLabel: 'Delete',
			onConfirm: vi.fn(),
			onCancel: vi.fn()
		});

		await waitFor(() => expect(document.activeElement).toBe(opener));
		opener.remove();
	});
});
