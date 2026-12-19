import type { RequestEvent } from '@sveltejs/kit';
import {
	POSTHOG_ASSETS_HOST,
	POSTHOG_INGEST_HOST,
	POSTHOG_PROXY_PATH
} from '$lib/plugins/PostHog';
import { getClientIP } from '$lib/server/rateLimit';

const STRIPPED_REQUEST_HEADERS = ['host', 'cookie', 'connection', 'content-length', 'origin', 'referer'];
// fetch() already decoded the body.
const STRIPPED_RESPONSE_HEADERS = ['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'set-cookie'];

export function isPostHogProxyPath(pathname: string): boolean {
	return pathname === POSTHOG_PROXY_PATH || pathname.startsWith(`${POSTHOG_PROXY_PATH}/`);
}

// /ingest/static and /ingest/array go to the assets host; everything else to ingestion.
export function resolvePostHogUpstream(url: URL): URL {
	const path = url.pathname.slice(POSTHOG_PROXY_PATH.length) || '/';
	// Block protocol-relative (//host) and backslash paths that override the base origin.
	if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\')) {
		throw new Error('Invalid PostHog proxy path');
	}
	const isAsset = path.startsWith('/static/') || path.startsWith('/array/');
	const base = isAsset ? POSTHOG_ASSETS_HOST : POSTHOG_INGEST_HOST;
	const upstream = new URL(path, base);
	if (upstream.origin !== base) {
		throw new Error('Invalid PostHog proxy upstream origin');
	}
	upstream.search = url.search;
	return upstream;
}

export async function proxyToPostHog(
	event: RequestEvent,
	fetchImpl: typeof fetch = fetch
): Promise<Response> {
	let upstream: URL;
	try {
		upstream = resolvePostHogUpstream(event.url);
	} catch {
		return new Response(null, { status: 400 });
	}

	const headers = new Headers(event.request.headers);
	for (const name of STRIPPED_REQUEST_HEADERS) {
		headers.delete(name);
	}
	// Geolocate the visitor, not this server.
	headers.set('x-forwarded-for', getClientIP(event));

	const method = event.request.method;
	const hasBody = method !== 'GET' && method !== 'HEAD';

	try {
		const response = await fetchImpl(upstream, {
			method,
			headers,
			body: hasBody ? await event.request.arrayBuffer() : undefined,
			redirect: 'manual'
		});

		const responseHeaders = new Headers(response.headers);
		for (const name of STRIPPED_RESPONSE_HEADERS) {
			responseHeaders.delete(name);
		}

		return new Response(response.body, {
			status: response.status,
			statusText: response.statusText,
			headers: responseHeaders
		});
	} catch {
		// Not reported to PostHog: it would loop through this proxy.
		return new Response(null, { status: 502 });
	}
}
