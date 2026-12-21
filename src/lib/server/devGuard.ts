import { dev } from '$app/environment';
import { json, type RequestEvent } from '@sveltejs/kit';
import type { SessionValidationResult } from '$lib/server/auth';

type AuthenticatedUser = NonNullable<SessionValidationResult['user']>;

export type DevUserGuardResult =
	| { ok: true; user: AuthenticatedUser }
	| { ok: false; response: Response };

/**
 * Defense-in-depth gate for `/api/dev/*` endpoints.
 * Returns 404 whenever `!dev` (before checking auth so production never leaks
 * endpoint existence), 401 when unauthenticated, and 403 when email is unverified.
 */
export async function requireDevUser(
	event: Pick<RequestEvent, 'locals'>
): Promise<DevUserGuardResult> {
	if (!dev) {
		return { ok: false, response: json({ error: 'Not found' }, { status: 404 }) };
	}

	const session = await event.locals.auth();
	if (!session?.user) {
		return { ok: false, response: json({ error: 'Unauthorized' }, { status: 401 }) };
	}

	if (!session.user.emailVerified) {
		return {
			ok: false,
			response: json({ error: 'Email verification required' }, { status: 403 })
		};
	}

	return { ok: true, user: session.user };
}
