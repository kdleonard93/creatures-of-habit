// Shared server PostHog client for error tracking and server events.
import { PostHog, type EventMessage } from 'posthog-node';
import type { RequestEvent } from '@sveltejs/kit';
import { building } from '$app/environment';
import { getRequestEvent } from '$app/server';
import { getPostHogKey, POSTHOG_INGEST_HOST } from '$lib/plugins/PostHog';
import { redactQueryParams } from '$lib/utils/logger';

export const releaseTag: string | undefined =
	process.env.APP_RELEASE || process.env.RAILWAY_GIT_COMMIT_SHA || undefined;

export const environmentTag: string =
	process.env.APP_ENV || process.env.NODE_ENV || 'development';

let client: PostHog | null | undefined;

/** Runs on every outgoing event, so autocaptured exceptions are covered too. */
export function redactExceptionValues(event: EventMessage): EventMessage {
	const exceptions = event.properties?.$exception_list;
	if (Array.isArray(exceptions)) {
		for (const exception of exceptions) {
			if (typeof exception?.value === 'string') {
				exception.value = redactQueryParams(exception.value);
			}
		}
	}
	return event;
}

function createClient(): PostHog | null {
	const key = getPostHogKey();
	// Never send real events during builds or tests.
	if (!key || building || process.env.VITEST) {
		return null;
	}

	const instance = new PostHog(key, {
		host: POSTHOG_INGEST_HOST,
		enableExceptionAutocapture: true,
		before_send: redactExceptionValues
	});

	// Flush queued events on redeploy.
	process.once('sveltekit:shutdown', () => {
		void instance.shutdown(5000);
	});

	return instance;
}

export function getPostHogServer(): PostHog | null {
	if (client === undefined) {
		client = createClient();
	}
	return client;
}

function currentRequestEvent(): RequestEvent | null {
	try {
		return getRequestEvent();
	} catch {
		// Outside a request (scheduler, startup).
		return null;
	}
}

function baseProperties(): Record<string, unknown> {
	return {
		environment: environmentTag,
		...(releaseTag ? { release: releaseTag } : {})
	};
}

const REDACTED_TOKEN_ROUTE_PREFIXES = ['/reset-password/', '/verify-email/'];

/** Redact credential-bearing path segments before writing to logs or telemetry. */
export function sanitizePathname(pathname: string, routeId?: string | null): string {
	if (routeId === '/reset-password/[token]') {
		return '/reset-password/[redacted]';
	}
	if (routeId === '/verify-email/[token]') {
		return '/verify-email/[redacted]';
	}
	for (const prefix of REDACTED_TOKEN_ROUTE_PREFIXES) {
		if (pathname.startsWith(prefix)) {
			return `${prefix}[redacted]`;
		}
	}
	return pathname;
}

function requestProperties(event: RequestEvent | null): Record<string, unknown> {
	if (!event) return {};
	const routeId = event.route?.id ?? undefined;
	return {
		route: routeId,
		method: event.request?.method,
		path: event.url?.pathname ? sanitizePathname(event.url.pathname, routeId) : undefined
	};
}

/** Report an unexpected failure (5xx only). User and route come from the current request. */
export function captureServerException(
	error: unknown,
	context: Record<string, unknown> = {},
	event: RequestEvent | null = currentRequestEvent()
): void {
	const ph = getPostHogServer();
	if (!ph) return;

	const userId = (event?.locals as { user?: { id?: string } | null } | undefined)?.user?.id;
	try {
		ph.captureException(error, userId, {
			...baseProperties(),
			...requestProperties(event),
			...context
		});
	} catch (captureError) {
		console.error('PostHog captureException failed:', captureError);
	}
}

/** Without a distinctId the event is personless, so it creates no PostHog person. */
export function captureServerEvent(
	eventName: string,
	properties: Record<string, unknown> = {},
	distinctId?: string
): void {
	const ph = getPostHogServer();
	if (!ph) return;

	const payload = {
		distinctId: distinctId ?? `server_${crypto.randomUUID()}`,
		event: eventName,
		properties: {
			...baseProperties(),
			...properties,
			...(distinctId ? {} : { $process_person_profile: false })
		}
	};

	try {
		if (eventName.startsWith('$ai_') && typeof ph.captureAi === 'function') {
			ph.captureAi(payload);
		} else {
			ph.capture(payload);
		}
	} catch (captureError) {
		console.error('PostHog capture failed:', captureError);
	}
}
