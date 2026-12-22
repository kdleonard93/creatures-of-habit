// Every call is a no-op until initAnalytics() runs with a project key.
import posthog, { type CaptureResult } from 'posthog-js';
import { getPostHogKey, posthogConfig } from '$lib/plugins/PostHog';

const release = (import.meta.env.VITE_APP_RELEASE as string | undefined) || undefined;
const environment =
	(import.meta.env.VITE_APP_ENV as string | undefined) || import.meta.env.MODE;

let ready = false;

// Browsers keep percent-encoded letters, and the router still serves /%72eset-password/<token>.
const encodable = (segment: string) =>
	[...segment].map((char) => `(?:${char}|%${char.charCodeAt(0).toString(16)})`).join('');

const TOKEN_PATH = new RegExp(
	`(/(?:${encodable('reset-password')}|${encodable('verify-email')})/)[^/?#"\\\\]+`,
	'gi'
);

/** Password reset and email verification links carry a live token in the path. */
function redactTokens<T>(value: T): T {
	if (value === undefined) return value;
	return JSON.parse(JSON.stringify(value).replace(TOKEN_PATH, '$1[redacted]'));
}

export function redactTokenUrls(event: CaptureResult | null): CaptureResult | null {
	if (!event) return event;
	return {
		...event,
		properties: redactTokens(event.properties),
		$set: redactTokens(event.$set),
		$set_once: redactTokens(event.$set_once)
	};
}

export function initAnalytics(): void {
	if (ready || typeof window === 'undefined') return;

	const key = getPostHogKey();
	if (!key) return;

	posthog.init(key, { ...posthogConfig, before_send: redactTokenUrls });
	posthog.register({ environment, ...(release ? { release } : {}) });
	ready = true;
}

export function captureClientException(error: unknown, properties: Record<string, unknown> = {}): void {
	if (!ready) return;
	posthog.captureException(error, properties);
}

/** Identify by user id only (matches server exceptions); reset on logout. */
export function syncAnalyticsIdentity(user: { id: string; isAdmin?: boolean | null } | null): void {
	if (!ready) return;

	if (user) {
		if (posthog.get_distinct_id() !== user.id) {
			posthog.identify(user.id, { is_admin: Boolean(user.isAdmin) });
		}
		return;
	}

	if (posthog.get_property('$user_state') === 'identified') {
		posthog.reset();
	}
}

export function captureClientEvent(eventName: string, properties: Record<string, unknown> = {}): void {
	if (!ready) return;
	posthog.capture(eventName, properties);
}
