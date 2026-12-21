import * as auth from '$lib/server/auth.js';
import { dev } from '$app/environment';
import { json, redirect } from '@sveltejs/kit';
import type { Handle, HandleServerError } from '@sveltejs/kit';
import { initializeScheduler } from '$lib/server/tasks/scheduler';
import { logger } from '$lib/utils/logger';
import { setSecurityHeaders } from '$lib/server/securityHeaders';
import { getVerificationGate } from '$lib/server/verification';
import { captureServerException } from '$lib/server/observability';
import { isPostHogProxyPath, proxyToPostHog } from '$lib/server/posthogProxy';
import { randomBytes } from 'node:crypto';

// Initialize the task scheduler when the server starts
try {
    logger.info('Initializing task scheduler');
    initializeScheduler();
} catch (error) {
    logger.error('Failed to initialize task scheduler', {
        error: error instanceof Error ? error.message : String(error)
    });
    captureServerException(error, { operation: 'scheduler.init' }, null);
}

export const handle: Handle = async ({ event, resolve }) => {
    // PostHog proxy skips auth and security headers.
    if (isPostHogProxyPath(event.url.pathname)) {
        return proxyToPostHog(event);
    }

    // Generate a nonce for CSP inline scripts
    const nonce = randomBytes(16).toString('base64');
    event.locals.nonce = nonce;

    // Apply security headers to all responses (includes nonce in CSP)
    setSecurityHeaders(event);

    // Defense-in-depth: block all /api/dev/* routes outside local development before auth/routing.
    if (!dev && (event.url.pathname === '/api/dev' || event.url.pathname.startsWith('/api/dev/'))) {
        return json({ error: 'Not found' }, { status: 404 });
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
        const gate = getVerificationGate(event.url.pathname, currentUser.emailVerified);
        if (gate === 'api') {
            return json({ error: 'Email verification required' }, { status: 403 });
        }
        if (gate === 'redirect') {
            throw redirect(302, '/verify-email-pending');
        }
    }

    return resolve(event, {
        transformPageChunk: ({ html }) => {
            return html.replace(
                /<script(?![^>]*\ssrc=)(?![^>]*\snonce=)([^>]*)>/gi,
                (match, attrs) => {
                    // If nonce already exists, don't add it again
                    if (attrs.includes('nonce=')) return match;
                    return `<script nonce="${nonce}"${attrs}>`;
                }
            );
        }
    });
};

export const handleError: HandleServerError = async ({ error, status, event }) => {
    // Expected 4xx responses are not errors.
    if (status < 500) {
        return;
    }

    captureServerException(error, { status_code: status, source: 'handleError' }, event);
};
