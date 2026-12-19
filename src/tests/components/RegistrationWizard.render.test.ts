import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import RegistrationWizard from '$lib/components/RegistrationWizard.svelte';

vi.mock('svelte-sonner', () => ({
	toast: {
		success: vi.fn(),
		error: vi.fn(),
		warning: vi.fn(),
		info: vi.fn()
	}
}));

describe('RegistrationWizard (rendered)', () => {
	const originalFetch = global.fetch;

	beforeEach(() => {
		vi.clearAllMocks();
	});

	afterEach(() => {
		global.fetch = originalFetch;
	});

	it('auto-validates on step 1 and allows confirming registration with unused stat points', async () => {
		const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
			const url = String(input);
			if (url.startsWith('/api/validate')) {
				return new Response(JSON.stringify({ available: true }), {
					status: 200,
					headers: { 'content-type': 'application/json' }
				});
			}
			if (url === '/api/register') {
				return new Response(JSON.stringify({ success: false, error: 'Simulated stop' }), {
					status: 400,
					headers: { 'content-type': 'application/json' }
				});
			}
			throw new Error(`Unexpected fetch: ${url}`);
		});
		global.fetch = fetchMock as unknown as typeof fetch;

		render(RegistrationWizard);

		// Fill step 1 without blurring fields to confirm Next runs availability checks.
		await fireEvent.input(screen.getByLabelText('Email'), { target: { value: 'hero@example.com' } });
		await fireEvent.input(screen.getByLabelText('Username'), { target: { value: 'hero_one' } });
		await fireEvent.input(screen.getByLabelText('Password'), { target: { value: 'secret123' } });
		await fireEvent.input(screen.getByLabelText('Confirm Password'), { target: { value: 'secret123' } });

		await fireEvent.click(screen.getByRole('button', { name: 'Next' }));

		await waitFor(() => {
			expect(screen.getByText('Step 2 of 3')).toBeInTheDocument();
		});

		await fireEvent.input(screen.getByLabelText('Age'), { target: { value: '25' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Next' }));

		await waitFor(() => {
			expect(screen.getByText('Step 3 of 3')).toBeInTheDocument();
		});

		await fireEvent.input(screen.getByLabelText('Creature Name'), { target: { value: 'Ember' } });

		// First click with unused stat points shows warning and does not submit yet.
		await fireEvent.click(screen.getByRole('button', { name: 'Create Account' }));
		expect(await screen.findByText(/unused stat points/i)).toBeInTheDocument();
		expect(fetchMock.mock.calls.some(([url]) => String(url) === '/api/register')).toBe(false);

		// Second click confirms and submits /api/register.
		await fireEvent.click(screen.getByRole('button', { name: 'Create Account' }));
		await waitFor(() => {
			expect(fetchMock.mock.calls.some(([url]) => String(url) === '/api/register')).toBe(true);
		});
	});
});
