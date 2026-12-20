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
});
