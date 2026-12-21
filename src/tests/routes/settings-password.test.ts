import { describe, it, expect } from 'vitest';
import { load } from '../../routes/settings/password/+page.server';
import { createRequestEvent } from '../helpers/requestEvent';

describe('settings/password/+page.server.ts (redirect to /settings#password)', () => {
	it('redirects unauthenticated visitors to /login', async () => {
		await expect(
			load(createRequestEvent({ url: '/settings/password', user: null, session: null }) as never)
		).rejects.toMatchObject({ status: 302, location: '/login' });
	});

	it('redirects authenticated visitors to /settings#password', async () => {
		await expect(
			load(
				createRequestEvent({
					url: '/settings/password',
					user: { id: 'u-1', username: 'alice', email: 'a@example.com', emailVerified: true },
					session: { id: 's-1', userId: 'u-1', expiresAt: new Date(Date.now() + 60_000) }
				}) as never
			)
		).rejects.toMatchObject({ status: 302, location: '/settings#password' });
	});
});
