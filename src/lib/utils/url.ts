/**
 * Server-side URL utilities for safe canonical URL construction.
 */

function normalizeBaseUrl(rawUrl: string): string {
	const trimmed = rawUrl.trim().replace(/\/+$/, '');
	if (/^https?:\/\//i.test(trimmed)) {
		return trimmed;
	}
	const isLocalHost = /^(localhost|127\.0\.0\.1)(:|\/|$)/i.test(trimmed);
	return `${isLocalHost ? 'http' : 'https'}://${trimmed}`;
}

/**
 * Returns the canonical origin from `CANONICAL_BASE_URL` (auto-prepending
 * `https://` when a bare hostname like a Railway domain is configured), or a
 * safe environment fallback. Prevents Host header injection.
 */
export function getCanonicalBaseUrl(): string {
	const canonicalUrl = process.env.CANONICAL_BASE_URL?.trim();

	if (canonicalUrl) {
		return normalizeBaseUrl(canonicalUrl);
	}

	const devPort = process.env.VITE_DEV_PORT || '5175';
	const fallback =
		process.env.NODE_ENV === 'production'
			? 'https://creatures-of-habit-production.up.railway.app'
			: `http://localhost:${devPort}`;

	return normalizeBaseUrl(fallback);
}

/**
 * Constructs a password reset URL safely using the canonical base URL.
 */
export function buildPasswordResetUrl(token: string): string {
	const baseUrl = getCanonicalBaseUrl();
	return `${baseUrl}/reset-password/${encodeURIComponent(token)}`;
}

/**
 * Constructs an email verification URL safely using the canonical base URL.
 */
export function buildEmailVerificationUrl(token: string): string {
	const baseUrl = getCanonicalBaseUrl();
	return `${baseUrl}/verify-email/${encodeURIComponent(token)}`;
}
