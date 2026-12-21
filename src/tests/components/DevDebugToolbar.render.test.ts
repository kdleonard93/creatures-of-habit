import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';

const mocks = vi.hoisted(() => ({
	invalidateAll: vi.fn().mockResolvedValue(undefined),
	waitForPendingTimeZoneSync: vi.fn().mockResolvedValue(undefined),
	toastSuccess: vi.fn(),
	toastError: vi.fn()
}));

vi.mock('$app/navigation', () => ({
	invalidateAll: mocks.invalidateAll
}));

vi.mock('$lib/client/timezone', () => ({
	waitForPendingTimeZoneSync: mocks.waitForPendingTimeZoneSync
}));

vi.mock('svelte-sonner', () => ({
	toast: {
		success: mocks.toastSuccess,
		error: mocks.toastError
	}
}));

import DevDebugToolbar from '$lib/components/dev/DevDebugToolbar.svelte';

describe('DevDebugToolbar (rendered)', () => {
	const originalFetch = globalThis.fetch;

	beforeEach(() => {
		vi.clearAllMocks();
	});

	afterEach(() => {
		globalThis.fetch = originalFetch;
	});

	it('starts collapsed and expands to reveal dev actions when toggled', async () => {
		render(DevDebugToolbar);

		const toggleBtn = screen.getByRole('button', { name: 'Toggle developer debug toolbar' });
		expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
		expect(screen.queryByRole('region', { name: 'Developer debug toolbar' })).not.toBeInTheDocument();

		await fireEvent.click(toggleBtn);
		expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
		expect(screen.getByRole('region', { name: 'Developer debug toolbar' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: '+50 XP' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: "Reset Today's Quest" })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Miss Day (-2d)' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Run Nudges' })).toBeInTheDocument();
	});

	it('invokes /api/dev/add-xp, shows toast feedback, and invalidates layout data on success', async () => {
		const fetchSpy = vi.fn().mockResolvedValue(
			new Response(JSON.stringify({ ok: true, message: '+50 XP (Lvl 1 -> Lvl 2)' }), {
				status: 200,
				headers: { 'Content-Type': 'application/json' }
			})
		);
		globalThis.fetch = fetchSpy as unknown as typeof fetch;

		const dispatched: Array<{ actionKey?: string; endpoint?: string }> = [];
		const onToolbarAction = (e: Event) => {
			dispatched.push((e as CustomEvent<{ actionKey?: string; endpoint?: string }>).detail);
		};
		window.addEventListener('dev:toolbar-action', onToolbarAction);

		render(DevDebugToolbar);
		await fireEvent.click(screen.getByRole('button', { name: 'Toggle developer debug toolbar' }));
		await fireEvent.click(screen.getByRole('button', { name: '+50 XP' }));

		await waitFor(() => {
			expect(mocks.toastSuccess).toHaveBeenCalledWith('+50 XP (Lvl 1 -> Lvl 2)');
		});
		window.removeEventListener('dev:toolbar-action', onToolbarAction);
		expect(mocks.waitForPendingTimeZoneSync).toHaveBeenCalledOnce();
		expect(fetchSpy).toHaveBeenCalledWith(
			'/api/dev/add-xp',
			expect.objectContaining({
				method: 'POST',
				body: JSON.stringify({ amount: 50 })
			})
		);
		expect(mocks.waitForPendingTimeZoneSync.mock.invocationCallOrder[0]).toBeLessThan(
			fetchSpy.mock.invocationCallOrder[0]
		);
		expect(mocks.invalidateAll).toHaveBeenCalledOnce();
		expect(dispatched).toEqual([{ actionKey: 'xp-50', endpoint: '/api/dev/add-xp' }]);
		expect(screen.getByText('+50 XP (Lvl 1 -> Lvl 2)')).toBeInTheDocument();
	});

	it('surfaces API errors cleanly without invalidating data', async () => {
		globalThis.fetch = vi.fn().mockResolvedValue(
			new Response(JSON.stringify({ error: 'No active habits found to shift' }), {
				status: 404,
				headers: { 'Content-Type': 'application/json' }
			})
		) as unknown as typeof fetch;

		render(DevDebugToolbar);
		await fireEvent.click(screen.getByRole('button', { name: 'Toggle developer debug toolbar' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Miss Day (-2d)' }));

		await waitFor(() => {
			expect(mocks.toastError).toHaveBeenCalledWith('No active habits found to shift');
		});
		expect(mocks.invalidateAll).not.toHaveBeenCalled();
	});
});
