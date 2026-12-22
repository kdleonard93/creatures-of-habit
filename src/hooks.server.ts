import * as auth from '$lib/server/auth';
import { building, dev } from '$app/environment';
import { json, redirect } from '@sveltejs/kit';
import type { Handle, HandleServerError } from '@sveltejs/kit';
import { initializeScheduler } from '$lib/server/tasks/scheduler';
import { logger } from '$lib/utils/logger';
import { applySecurityHeaders, setSecurityHeaders } from '$lib/server/securityHeaders';
import { getVerificationGate } from '$lib/server/verification';
import { captureServerException, sanitizePathname } from '$lib/server/observability';
import { isPostHogProxyPath, proxyToPostHog } from '$lib/server/posthogProxy';
import { randomBytes } from 'node:crypto';

// Initialize the task scheduler when the server starts (never during Vite build).
if (!building) {
	try {
		logger.info('Initializing task scheduler');
		initializeScheduler();
	} catch (error) {
		logger.error('Failed to initialize task scheduler', {
			error: error instanceof Error ? error.message : String(error)
		});
		captureServerException(error, { operation: 'scheduler.init' }, null);
	}
}

export const handle: Handle = async ({ event, resolve }) => {
	// PostHog proxy skips auth and security headers.
	if (isPostHogProxyPath(event.url.pathname)) {
		return proxyToPostHog(event);
	}

	// Generate a nonce for CSP inline scripts
	const nonce = randomBytes(16).toString('base64');
	event.locals.nonce = nonce;

	// Apply security headers to resolved responses (includes nonce in CSP)
	setSecurityHeaders(event);

	// Use the matched route for access checks. SvelteKit decodes paths before routing but
	// `url.pathname` stays encoded, so `/api/%68abits` would slip past a pathname check.
	const routePath = event.route.id ?? event.url.pathname;

	// Defense-in-depth: block all /api/dev/* routes outside local development before auth/routing.
	if (!dev && (routePath === '/api/dev' || routePath.startsWith('/api/dev/'))) {
		return applySecurityHeaders(json({ error: 'Not found' }, { status: 404 }), event);
	}

	// Resolve session once per request so layout and route loads reuse it.
	const sessionToken = event.cookies.get(auth.sessionCookieName);
	if (!sessionToken) {
		event.locals.user = null;
		event.locals.session = null;
	} else {
		const { session, user } = await auth.validateSessionToken(sessionToken);
		if (session) {
			auth.setSessionTokenCookie(event, sessionToken, session.expiresAt);
		} else {
			auth.deleteSessionTokenCookie(event);
		}

		event.locals.user = user;
		event.locals.session = session;
	}

	event.locals.auth = async () => {
		if (!event.locals.user || !event.locals.session) {
			return null;
		}
		return {
			user: event.locals.user,
			session: event.locals.session
		};
	};

	const currentUser = event.locals.user;
	if (currentUser) {
		const gate = getVerificationGate(routePath, currentUser.emailVerified);
		if (gate === 'api') {
			return applySecurityHeaders(
				json({ error: 'Email verification required' }, { status: 403 }),
				event
			);
		}
		if (gate === 'redirect') {
			throw redirect(302, '/verify-email-pending');
		}
	}

	return resolve(event, {
		transformPageChunk: ({ html }) => {
			if (dev) return html;
			return html.replace(
				/<script(?![^>]*\ssrc=)(?![^>]*\snonce=)([^>]*)>/gi,
				(_match, attrs) => `<script nonce="${nonce}"${attrs}>`
			);
		}
	});
};

export const handleError: HandleServerError = async ({ error, status, event }) => {
	// Expected 4xx responses are not errors.
	if (status < 500) {
		return;
	}

	logger.error('Unhandled server error', {
		status,
		route: event.route?.id ?? undefined,
		pathname: sanitizePathname(event.url.pathname, event.route?.id),
		error: error instanceof Error ? error.stack ?? error.message : String(error)
	});
	captureServerException(error, { status_code: status, source: 'handleError' }, event);
};
