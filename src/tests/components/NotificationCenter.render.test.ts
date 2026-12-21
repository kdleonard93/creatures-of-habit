import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import NotificationCenter from '$lib/components/notifications/NotificationCenter.svelte';
import { notificationManager } from '$lib/notifications/NotificationManager';

describe('NotificationCenter (rendered)', () => {
	const originalFetch = globalThis.fetch;
	const originalAnimate = Element.prototype.animate;

	beforeEach(() => {
		notificationManager.dismissAllNotifications();
		if (!Element.prototype.animate) {
			Element.prototype.animate = vi.fn().mockImplementation(() => {
				const anim: {
					finished: Promise<void>;
					cancel: ReturnType<typeof vi.fn>;
					finish: ReturnType<typeof vi.fn>;
					play: ReturnType<typeof vi.fn>;
					pause: ReturnType<typeof vi.fn>;
					onfinish: (() => void) | null;
					oncancel: (() => void) | null;
				} = {
					finished: Promise.resolve(),
					cancel: vi.fn(),
					finish: vi.fn(),
					play: vi.fn(),
					pause: vi.fn(),
					onfinish: null,
					oncancel: null
				};
				queueMicrotask(() => anim.onfinish?.());
				return anim;
			}) as unknown as typeof Element.prototype.animate;
		}
	});

	afterEach(() => {
		globalThis.fetch = originalFetch;
		Element.prototype.animate = originalAnimate;
		vi.restoreAllMocks();
	});

	it('loads server inbox nudges, marks individual and all read, and restores focus on Escape', async () => {
		const patchCalls: unknown[] = [];

		globalThis.fetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
			if (url === '/api/notifications/inbox' && (!init?.method || init.method === 'GET')) {
				return new Response(
					JSON.stringify({
						inAppEnabled: true,
						unreadCount: 2,
						notifications: [
							{
								id: 'n-1',
								type: 'habit_nudge',
								habitId: 'h-1',
								title: 'Alden checks in',
								body: 'Ready for a quick run <today>?',
								readAt: null,
								createdAt: '2026-06-15 18:00:00'
							},
							{
								id: 'n-2',
								type: 'habit_nudge',
								habitId: 'h-2',
								title: 'Stretch break',
								body: 'Five minutes gets your streak rolling again.',
								readAt: null,
								createdAt: '2026-06-15 17:00:00'
							}
						]
					}),
					{ status: 200 }
				);
			}
			if (url === '/api/notifications/inbox' && init?.method === 'PATCH') {
				const payload = JSON.parse(String(init.body));
				patchCalls.push(payload);
				return new Response(
					JSON.stringify({
						updated: 1,
						unreadCount: payload.markAllRead ? 0 : 1
					}),
					{ status: 200 }
				);
			}
			return new Response('{}', { status: 404 });
		}) as unknown as typeof fetch;

		render(NotificationCenter);

		const bellButton = screen.getByRole('button', { name: 'Notifications' });
		await waitFor(() => {
			expect(bellButton).toHaveTextContent('2');
		});

		await fireEvent.click(bellButton);

		await waitFor(() => {
			expect(screen.getByText('Alden checks in')).toBeInTheDocument();
			expect(screen.getByText('Ready for a quick run <today>?')).toBeInTheDocument();
		});

		// Mark single nudge read
		await fireEvent.click(screen.getByRole('button', { name: 'Mark "Alden checks in" as read' }));
		await waitFor(() => {
			expect(patchCalls).toContainEqual({ id: 'n-1' });
			expect(bellButton).toHaveTextContent('1');
			expect(screen.getByRole('button', { name: 'Mark all read' })).not.toBeDisabled();
		});

		// Mark all read
		await fireEvent.click(screen.getByRole('button', { name: 'Mark all read' }));
		await waitFor(() => {
			expect(patchCalls).toContainEqual({ markAllRead: true });
		});

		// Escape closes panel and restores focus to bell button
		await fireEvent.keyDown(window, { key: 'Escape' });
		await waitFor(() => {
			expect(screen.queryByRole('region', { name: 'Notifications inbox' })).not.toBeInTheDocument();
			expect(document.activeElement).toBe(bellButton);
		});
	});

	it('ignores out-of-order older PATCH unreadCount responses so newer read state is preserved', async () => {
		let resolveFirstPatch!: (res: Response) => void;
		const firstPatchPromise = new Promise<Response>((resolve) => {
			resolveFirstPatch = resolve;
		});

		globalThis.fetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
			if (url === '/api/notifications/inbox' && (!init?.method || init.method === 'GET')) {
				return new Response(
					JSON.stringify({
						inAppEnabled: true,
						unreadCount: 2,
						notifications: [
							{
								id: 'n-1',
								type: 'habit_nudge',
								habitId: 'h-1',
								title: 'First Nudge',
								body: 'Body 1',
								readAt: null,
								createdAt: '2026-06-15 18:00:00'
							},
							{
								id: 'n-2',
								type: 'habit_nudge',
								habitId: 'h-2',
								title: 'Second Nudge',
								body: 'Body 2',
								readAt: null,
								createdAt: '2026-06-15 17:00:00'
							}
						]
					}),
					{ status: 200 }
				);
			}
			if (url === '/api/notifications/inbox' && init?.method === 'PATCH') {
				const payload = JSON.parse(String(init.body));
				if (payload.id === 'n-1') {
					return firstPatchPromise;
				}
				return new Response(JSON.stringify({ updated: 1, unreadCount: 0 }), { status: 200 });
			}
			return new Response('{}', { status: 404 });
		}) as unknown as typeof fetch;

		render(NotificationCenter);
		const bellButton = screen.getByRole('button', { name: 'Notifications' });
		await waitFor(() => expect(bellButton).toHaveTextContent('2'));

		await fireEvent.click(bellButton);
		await waitFor(() => expect(screen.getByText('First Nudge')).toBeInTheDocument());

		// Trigger first PATCH (stays pending) then second PATCH (resolves immediately with 0)
		await fireEvent.click(screen.getByRole('button', { name: 'Mark "First Nudge" as read' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Mark "Second Nudge" as read' }));

		await waitFor(() => expect(bellButton).toHaveTextContent(''));

		// Now the older first PATCH arrives late with unreadCount: 1; must NOT restore badge to 1!
		resolveFirstPatch(new Response(JSON.stringify({ updated: 1, unreadCount: 1 }), { status: 200 }));
		await new Promise((r) => setTimeout(r, 20));
		expect(bellButton).toHaveTextContent('');
	});

	it('restores unread state and shows an error alert when a PATCH fails so the user can retry', async () => {
		globalThis.fetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
			if (url === '/api/notifications/inbox' && (!init?.method || init.method === 'GET')) {
				return new Response(
					JSON.stringify({
						inAppEnabled: true,
						unreadCount: 1,
						notifications: [
							{
								id: 'n-fail',
								type: 'habit_nudge',
								habitId: 'h-1',
								title: 'Retryable Nudge',
								body: 'Body text',
								readAt: null,
								createdAt: '2026-06-15 18:00:00'
							}
						]
					}),
					{ status: 200 }
				);
			}
			if (url === '/api/notifications/inbox' && init?.method === 'PATCH') {
				return new Response(JSON.stringify({ error: 'Internal server error' }), { status: 500 });
			}
			return new Response('{}', { status: 404 });
		}) as unknown as typeof fetch;

		render(NotificationCenter);
		const bellButton = screen.getByRole('button', { name: 'Notifications' });
		await waitFor(() => expect(bellButton).toHaveTextContent('1'));

		await fireEvent.click(bellButton);
		const readBtn = await screen.findByRole('button', { name: 'Mark "Retryable Nudge" as read' });
		await fireEvent.click(readBtn);

		await waitFor(() => {
			expect(screen.getByRole('alert')).toHaveTextContent(/could not update notification/i);
			// Unread state and Read button are restored so the user can retry directly
			expect(bellButton).toHaveTextContent('1');
			expect(
				screen.getByRole('button', { name: 'Mark "Retryable Nudge" as read' })
			).toBeInTheDocument();
		});
	});

	it('ignores superseded older GET responses and disables Mark all read while an item PATCH is pending', async () => {
		let resolveMountGet!: (res: Response) => void;
		const mountGetPromise = new Promise<Response>((resolve) => {
			resolveMountGet = resolve;
		});
		let resolveItemPatch!: (res: Response) => void;
		const itemPatchPromise = new Promise<Response>((resolve) => {
			resolveItemPatch = resolve;
		});
		let getCount = 0;

		globalThis.fetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
			if (url === '/api/notifications/inbox' && (!init?.method || init.method === 'GET')) {
				getCount++;
				if (getCount === 1) {
					return mountGetPromise;
				}
				return new Response(
					JSON.stringify({
						inAppEnabled: true,
						unreadCount: 2,
						notifications: [
							{
								id: 'n-fresh-1',
								type: 'habit_nudge',
								habitId: 'h-1',
								title: 'Fresh Nudge 1',
								body: 'Latest message 1',
								readAt: null,
								createdAt: '2026-06-15 18:00:00'
							},
							{
								id: 'n-fresh-2',
								type: 'habit_nudge',
								habitId: 'h-2',
								title: 'Fresh Nudge 2',
								body: 'Latest message 2',
								readAt: null,
								createdAt: '2026-06-15 17:00:00'
							}
						]
					}),
					{ status: 200 }
				);
			}
			if (url === '/api/notifications/inbox' && init?.method === 'PATCH') {
				return itemPatchPromise;
			}
			return new Response('{}', { status: 404 });
		}) as unknown as typeof fetch;

		render(NotificationCenter);
		const bellButton = screen.getByRole('button', { name: 'Notifications' });

		// Open panel before mount GET resolves -> starts GET #2 which resolves immediately
		await fireEvent.click(bellButton);
		await waitFor(() => expect(screen.getByText('Fresh Nudge 1')).toBeInTheDocument());

		// Older mount GET resolves late with stale data; must NOT replace Fresh Nudge 1
		resolveMountGet(
			new Response(
				JSON.stringify({
					inAppEnabled: true,
					unreadCount: 1,
					notifications: [
						{
							id: 'n-stale',
							type: 'habit_nudge',
							habitId: 'h-old',
							title: 'Stale Old Nudge',
							body: 'Old body',
							readAt: null,
							createdAt: '2026-06-14 18:00:00'
						}
					]
				}),
				{ status: 200 }
			)
		);
		await new Promise((r) => setTimeout(r, 20));
		expect(screen.getByText('Fresh Nudge 1')).toBeInTheDocument();
		expect(screen.queryByText('Stale Old Nudge')).not.toBeInTheDocument();

		// Starting an item PATCH disables Mark all read until settled
		await fireEvent.click(screen.getByRole('button', { name: 'Mark "Fresh Nudge 1" as read' }));
		expect(screen.getByRole('button', { name: 'Mark all read' })).toBeDisabled();

		resolveItemPatch(new Response(JSON.stringify({ updated: 1, unreadCount: 1 }), { status: 200 }));
		await waitFor(() => {
			expect(screen.getByRole('button', { name: 'Mark all read' })).not.toBeDisabled();
		});
	});

	it('dismisses individual read/unread nudges and clears all notifications from the panel', async () => {
		const deleteCalls: unknown[] = [];

		globalThis.fetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
			if (url === '/api/notifications/inbox' && (!init?.method || init.method === 'GET')) {
				return new Response(
					JSON.stringify({
						inAppEnabled: true,
						unreadCount: 1,
						notifications: [
							{
								id: 'n-unread',
								type: 'habit_nudge',
								habitId: 'h-1',
								title: 'Unread Nudge',
								body: 'Jump back in!',
								readAt: null,
								createdAt: '2026-06-15 18:00:00'
							},
							{
								id: 'n-read',
								type: 'habit_nudge',
								habitId: 'h-2',
								title: 'Already Read Nudge',
								body: 'Seen earlier.',
								readAt: '2026-06-15T17:30:00.000Z',
								createdAt: '2026-06-15 17:00:00'
							}
						]
					}),
					{ status: 200 }
				);
			}
			if (url === '/api/notifications/inbox' && init?.method === 'DELETE') {
				const payload = JSON.parse(String(init.body));
				deleteCalls.push(payload);
				return new Response(
					JSON.stringify({
						dismissed: 1,
						unreadCount: payload.clearAll ? 0 : 1
					}),
					{ status: 200 }
				);
			}
			return new Response('{}', { status: 404 });
		}) as unknown as typeof fetch;

		render(NotificationCenter);
		const bellButton = screen.getByRole('button', { name: 'Notifications' });
		await waitFor(() => expect(bellButton).toHaveTextContent('1'));

		await fireEvent.click(bellButton);
		await waitFor(() => {
			expect(screen.getByText('Unread Nudge')).toBeInTheDocument();
			expect(screen.getByText('Already Read Nudge')).toBeInTheDocument();
		});

		// Dismiss the already-read item individually
		await fireEvent.click(screen.getByRole('button', { name: 'Dismiss "Already Read Nudge"' }));
		await waitFor(() => {
			expect(deleteCalls).toContainEqual({ id: 'n-read' });
			expect(screen.queryByText('Already Read Nudge')).not.toBeInTheDocument();
			expect(screen.getByText('Unread Nudge')).toBeInTheDocument();
			expect(bellButton).toHaveTextContent('1');
			expect(screen.getByRole('button', { name: 'Clear all' })).not.toBeDisabled();
		});

		// Clear all removes remaining inbox items and resets badge
		await fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
		await waitFor(() => {
			expect(deleteCalls).toContainEqual({ clearAll: true });
			expect(screen.queryByText('Unread Nudge')).not.toBeInTheDocument();
			expect(screen.getByText('No notifications yet')).toBeInTheDocument();
			expect(bellButton).toHaveTextContent('');
		});
	});

	it('restores a dismissed notification and shows an error alert when DELETE fails', async () => {
		globalThis.fetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
			if (url === '/api/notifications/inbox' && (!init?.method || init.method === 'GET')) {
				return new Response(
					JSON.stringify({
						inAppEnabled: true,
						unreadCount: 1,
						notifications: [
							{
								id: 'n-keep',
								type: 'habit_nudge',
								habitId: 'h-1',
								title: 'Keep On Failure',
								body: 'Should come back if delete fails',
								readAt: null,
								createdAt: '2026-06-15 18:00:00'
							}
						]
					}),
					{ status: 200 }
				);
			}
			if (url === '/api/notifications/inbox' && init?.method === 'DELETE') {
				return new Response(JSON.stringify({ error: 'Internal server error' }), { status: 500 });
			}
			return new Response('{}', { status: 404 });
		}) as unknown as typeof fetch;

		render(NotificationCenter);
		const bellButton = screen.getByRole('button', { name: 'Notifications' });
		await waitFor(() => expect(bellButton).toHaveTextContent('1'));

		await fireEvent.click(bellButton);
		const dismissBtn = await screen.findByRole('button', { name: 'Dismiss "Keep On Failure"' });
		await fireEvent.click(dismissBtn);

		await waitFor(() => {
			expect(screen.getByRole('alert')).toHaveTextContent(/could not dismiss notification/i);
			expect(screen.getByText('Keep On Failure')).toBeInTheDocument();
			expect(bellButton).toHaveTextContent('1');
		});
	});
});
