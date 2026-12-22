import type { RequestEvent } from '@sveltejs/kit';
import { dev } from '$app/environment';
import { isSecureRequest } from './auth';

const POSTHOG_ASSETS = ['https://us-assets.i.posthog.com', 'https://assets.posthog.com'];
const POSTHOG_API = ['https://us.i.posthog.com', 'https://api.posthog.com'];

function buildCsp(nonce: string | undefined): string {
	// Vite's dev server needs inline scripts, eval, and websockets. A nonce would make
	// browsers ignore 'unsafe-inline', so it is only added outside dev.
	const scriptExtras = dev
		? ["'unsafe-inline'", "'unsafe-eval'"]
		: nonce
			? [`'nonce-${nonce}'`]
			: [];
	const connectExtras = dev ? ['ws:', 'wss:'] : [];

	const directives: Record<string, string[]> = {
		'default-src': ["'self'"],
		'script-src': ["'self'", ...POSTHOG_ASSETS, ...scriptExtras],
		'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
		'img-src': ["'self'", 'data:', 'https:'],
		'font-src': ["'self'", 'https://fonts.gstatic.com'],
		'connect-src': ["'self'", ...POSTHOG_API, ...POSTHOG_ASSETS, ...connectExtras],
		'frame-src': ["'none'"],
		'object-src': ["'none'"],
		'media-src': ["'self'"],
		'worker-src': ["'self'"],
		'child-src': ["'self'"],
		'form-action': ["'self'"],
		'frame-ancestors': ["'none'"],
		'base-uri': ["'self'"],
		'manifest-src': ["'self'"]
	};

	return Object.entries(directives)
		.map(([name, sources]) => `${name} ${sources.join(' ')}`)
		.join('; ');
}

function buildSecurityHeaders(event: RequestEvent): Record<string, string> {
	const headers: Record<string, string> = {
		'Content-Security-Policy': buildCsp(event.locals.nonce),
		'X-DNS-Prefetch-Control': 'off',
		'X-Download-Options': 'noopen',
		'X-Permitted-Cross-Domain-Policies': 'none',
		'X-Frame-Options': 'DENY',
		'X-Content-Type-Options': 'nosniff',
		// COOP and CORP are always safe; COEP stays off so PostHog and Google Fonts keep loading.
		'Cross-Origin-Opener-Policy': 'same-origin',
		'Cross-Origin-Resource-Policy': 'same-origin',
		'Referrer-Policy': 'strict-origin-when-cross-origin',
		'Permissions-Policy':
			'camera=(), microphone=(), geolocation=(), payment=(), usb=(), magnetometer=(), gyroscope=(), accelerometer=()'
	};

	if (!dev && isSecureRequest(event)) {
		headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains; preload';
	}

	return headers;
}

export function setSecurityHeaders(event: RequestEvent): void {
	event.setHeaders(buildSecurityHeaders(event));
}

/** Attach security headers directly to a Response returned early from hooks.server.ts. */
export function applySecurityHeaders(response: Response, event: RequestEvent): Response {
	for (const [name, value] of Object.entries(buildSecurityHeaders(event))) {
		if (!response.headers.has(name)) {
			response.headers.set(name, value);
		}
	}
	return response;
}
