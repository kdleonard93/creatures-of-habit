// Every call is a no-op until initAnalytics() runs with a project key.
import posthog from 'posthog-js';
import { getPostHogKey, posthogConfig } from '$lib/plugins/PostHog';

const release = (import.meta.env.VITE_APP_RELEASE as string | undefined) || undefined;
const environment =
	(import.meta.env.VITE_APP_ENV as string | undefined) || import.meta.env.MODE;

let ready = false;

export function initAnalytics(): void {
	if (ready || typeof window === 'undefined') return;

	const key = getPostHogKey();
	if (!key) return;

	posthog.init(key, posthogConfig);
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
