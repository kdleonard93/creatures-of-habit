import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import { raceDefinitions } from '$lib/data/races';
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

	it('ignores a stale step-1 nextStep continuation once the user has moved to step 3', async () => {
		let resolveSlowEmail!: (value: Response) => void;
		let emailCalls = 0;

		const fetchMock = vi.fn((input: RequestInfo | URL) => {
			const url = String(input);
			if (url.startsWith('/api/validate?type=email')) {
				emailCalls++;
				if (emailCalls === 1) {
					return new Promise<Response>((resolve) => {
						resolveSlowEmail = resolve;
					});
				}
				return Promise.resolve(
					new Response(JSON.stringify({ available: true }), {
						status: 200,
						headers: { 'content-type': 'application/json' }
					})
				);
			}
			if (url.startsWith('/api/validate?type=username')) {
				return Promise.resolve(
					new Response(JSON.stringify({ available: true }), {
						status: 200,
						headers: { 'content-type': 'application/json' }
					})
				);
			}
			if (url === '/api/register') {
				return Promise.resolve(
					new Response(JSON.stringify({ success: false, error: 'Should not submit' }), {
						status: 400,
						headers: { 'content-type': 'application/json' }
					})
				);
			}
			throw new Error(`Unexpected fetch: ${url}`);
		});
		global.fetch = fetchMock as unknown as typeof fetch;

		render(RegistrationWizard);

		await fireEvent.input(screen.getByLabelText('Email'), { target: { value: 'slow@example.com' } });
		await fireEvent.input(screen.getByLabelText('Username'), { target: { value: 'hero_two' } });
		await fireEvent.input(screen.getByLabelText('Password'), { target: { value: 'secret123' } });
		await fireEvent.input(screen.getByLabelText('Confirm Password'), { target: { value: 'secret123' } });

		// Start a slow step-1 Next call.
		await fireEvent.click(screen.getByRole('button', { name: 'Next' }));

		// User edits email and blurs to trigger a fast replacement check, then advances to step 3.
		await fireEvent.input(screen.getByLabelText('Email'), { target: { value: 'fast@example.com' } });
		await fireEvent.blur(screen.getByLabelText('Email'));
		await fireEvent.blur(screen.getByLabelText('Username'));

		await waitFor(() => {
			expect(screen.getByText(/Email is available/i)).toBeInTheDocument();
			expect(screen.getByText(/Username is available/i)).toBeInTheDocument();
		});

		await fireEvent.click(screen.getByRole('button', { name: 'Next' }));
		await waitFor(() => expect(screen.getByText('Step 2 of 3')).toBeInTheDocument());

		await fireEvent.input(screen.getByLabelText('Age'), { target: { value: '25' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Next' }));
		await waitFor(() => expect(screen.getByText('Step 3 of 3')).toBeInTheDocument());

		await fireEvent.input(screen.getByLabelText('Creature Name'), { target: { value: 'Ember' } });

		// Click Create Account once so statsWarningConfirmed becomes true (still not submitted).
		await fireEvent.click(screen.getByRole('button', { name: 'Create Account' }));
		expect(await screen.findByText(/unused stat points/i)).toBeInTheDocument();

		// Now resolve the stale step-1 email check; it must NOT trigger a step-3 submit.
		resolveSlowEmail(
			new Response(JSON.stringify({ available: true }), {
				status: 200,
				headers: { 'content-type': 'application/json' }
			})
		);

		await new Promise((r) => setTimeout(r, 20));
		expect(fetchMock.mock.calls.some(([url]) => String(url) === '/api/register')).toBe(false);
	});

	function mockApi(validate: () => Response, register?: () => Response) {
		const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
			String(input).startsWith('/api/validate') ? validate() : register!()
		);
		global.fetch = fetchMock as unknown as typeof fetch;
		return fetchMock;
	}

	async function fillStepOne(username = 'hero_one') {
		await fireEvent.input(screen.getByLabelText('Email'), { target: { value: 'hero@example.com' } });
		await fireEvent.input(screen.getByLabelText('Username'), { target: { value: username } });
		await fireEvent.input(screen.getByLabelText('Password'), { target: { value: 'secret123' } });
		await fireEvent.input(screen.getByLabelText('Confirm Password'), { target: { value: 'secret123' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Next' }));
	}

	it('says the check failed, not that the email is taken, and retries on Next', async () => {
		let online = false;
		mockApi(() =>
			online ? Response.json({ available: true }) : new Response('{}', { status: 429 })
		);
		vi.spyOn(console, 'error').mockImplementation(() => {});
		render(RegistrationWizard);

		await fillStepOne();
		expect(await screen.findByText(/Could not check this email/)).toBeInTheDocument();
		expect(screen.queryByText(/already registered/)).toBeNull();

		online = true;
		await fireEvent.click(screen.getByRole('button', { name: 'Next' }));
		expect(await screen.findByText('Step 2 of 3')).toBeInTheDocument();
	});

	it('explains which username characters are allowed', async () => {
		mockApi(() => Response.json({ available: true }));
		render(RegistrationWizard);

		await fillStepOne('john.doe');
		expect(
			await screen.findByText('Use up to 30 letters, numbers, hyphens, or underscores')
		).toBeInTheDocument();
	});

	it('returns to step 1 when the username was taken in the meantime, and clears a race-only background', async () => {
		const fetchMock = mockApi(
			() => Response.json({ available: true }),
			() => Response.json({ success: false, error: 'This username is already taken' }, { status: 400 })
		);
		render(RegistrationWizard);

		await fillStepOne();
		await screen.findByText('Step 2 of 3');
		await fireEvent.input(screen.getByLabelText('Age'), { target: { value: '25' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Next' }));
		await screen.findByText('Step 3 of 3');
		await fireEvent.input(screen.getByLabelText('Creature Name'), { target: { value: 'Ember' } });

		const humanBackground = raceDefinitions.human.backgroundOptions[0].title;
		await fireEvent.click(screen.getByRole('button', { name: new RegExp(humanBackground) }));
		await fireEvent.click(screen.getByRole('button', { name: 'orc' }));

		await fireEvent.click(screen.getByRole('button', { name: 'Create Account' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Create Account' }));

		expect(await screen.findByText('Step 1 of 3')).toBeInTheDocument();
		expect(screen.getByText(/This username is already taken/)).toBeInTheDocument();

		const registerCall = fetchMock.mock.calls.find(([url]) => String(url) === '/api/register');
		const body = JSON.parse(String((registerCall as unknown as [string, RequestInit])[1].body));
		expect(body.creature).toMatchObject({ race: 'orc' });
		expect(body.creature.background).toBeUndefined();
	});
});
