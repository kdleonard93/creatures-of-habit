import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { createSession, generateSessionToken } from '$lib/server/auth';
import { createRequestEvent } from '../helpers/requestEvent';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedUser } from '../db/fixtures';

// Simulate a production build so the /api/dev block is active.
vi.mock('$app/environment', () => ({
	dev: false,
	building: false,
	browser: false,
	version: 'test'
}));

// Importing the hook starts background jobs; keep them out of the test process.
vi.mock('$lib/server/tasks/scheduler', () => ({ initializeScheduler: vi.fn() }));

import { handle } from '../../hooks.server';

describe('server hook access checks', () => {
	let testDb: TestDb;
	let cookies: Record<string, string>;
	const resolve = vi.fn(async () => new Response('reached handler'));

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
		resolve.mockClear();
		const unverified = await seedUser(testDb.db, { emailVerified: false });
		const token = generateSessionToken();
		await createSession(token, unverified.id);
		cookies = { 'auth-session': token };
	});

	afterEach(() => testDb.close());

	/** SvelteKit matches routes on the decoded path but leaves `url.pathname` encoded. */
	function visit(url: string, routeId: string) {
		const event = createRequestEvent({ url, cookies });
		(event as { route: { id: string } }).route = { id: routeId };
		return handle({ event: event as RequestEvent, resolve });
	}

	it.each(['/api/habits', '/api/%68abits'])('blocks unverified users from %s', async (url) => {
		const response = await visit(url, '/api/habits');
		expect(response.status).toBe(403);
		expect(resolve).not.toHaveBeenCalled();
	});

	it.each(['/settings', '/%73ettings'])('redirects unverified users from %s', async (url) => {
		await expect(visit(url, '/settings')).rejects.toMatchObject({
			status: 302,
			location: '/verify-email-pending'
		});
	});

	it.each(['/api/dev/add-xp', '/api/%64ev/add-xp'])('hides %s outside dev', async (url) => {
		const response = await visit(url, '/api/dev/add-xp');
		expect(response.status).toBe(404);
	});

	it('still allows the verification flow', async () => {
		const response = await visit('/verify-email-pending', '/verify-email-pending');
		expect(await response.text()).toBe('reached handler');
	});
});
