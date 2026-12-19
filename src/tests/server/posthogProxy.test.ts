import { describe, it, expect, vi } from 'vitest';
import {
	isPostHogProxyPath,
	resolvePostHogUpstream,
	proxyToPostHog
} from '$lib/server/posthogProxy';
import { createRequestEvent } from '../helpers/requestEvent';

describe('PostHog reverse proxy', () => {
	it('matches only the /ingest prefix', () => {
		expect(isPostHogProxyPath('/ingest')).toBe(true);
		expect(isPostHogProxyPath('/ingest/e/')).toBe(true);
		expect(isPostHogProxyPath('/ingestion')).toBe(false);
		expect(isPostHogProxyPath('/api/ingest')).toBe(false);
	});

	it('routes event ingestion to the ingest host and keeps the query string', () => {
		const upstream = resolvePostHogUpstream(new URL('http://localhost/ingest/e/?ip=1&compression=gzip-js'));
		expect(upstream.toString()).toBe('https://us.i.posthog.com/e/?ip=1&compression=gzip-js');
	});

	it('routes static extension bundles to the assets host', () => {
		expect(resolvePostHogUpstream(new URL('http://localhost/ingest/static/exception-autocapture.js')).host).toBe(
			'us-assets.i.posthog.com'
		);
		expect(resolvePostHogUpstream(new URL('http://localhost/ingest/array/phc_x/config.js')).host).toBe(
			'us-assets.i.posthog.com'
		);
	});

	it('forwards the body without cookies and strips encoding headers from the response', async () => {
		const fetchImpl = vi.fn(async (_url: URL | RequestInfo, init?: RequestInit) => {
			const headers = new Headers(init?.headers);
			expect(headers.get('cookie')).toBeNull();
			expect(headers.get('x-forwarded-for')).toBe('203.0.113.7');
			expect(new TextDecoder().decode(init?.body as ArrayBuffer)).toBe('{"event":"x"}');
			return new Response('{"status":1}', {
				status: 200,
				headers: { 'content-type': 'application/json', 'content-encoding': 'gzip' }
			});
		});

		const event = createRequestEvent({
			method: 'POST',
			url: '/ingest/e/',
			body: { event: 'x' },
			headers: { cookie: 'auth-session=secret' },
			clientAddress: '203.0.113.7'
		});

		const response = await proxyToPostHog(event, fetchImpl as unknown as typeof fetch);

		expect(fetchImpl).toHaveBeenCalledOnce();
		expect(String(fetchImpl.mock.calls[0][0])).toBe('https://us.i.posthog.com/e/');
		expect(response.status).toBe(200);
		expect(response.headers.get('content-encoding')).toBeNull();
		expect(await response.json()).toEqual({ status: 1 });
	});

	it('answers 502 instead of throwing when PostHog is unreachable', async () => {
		const fetchImpl = vi.fn(async () => {
			throw new TypeError('fetch failed');
		});
		const event = createRequestEvent({ method: 'GET', url: '/ingest/decide/' });

		const response = await proxyToPostHog(event, fetchImpl as unknown as typeof fetch);
		expect(response.status).toBe(502);
	});

	it('rejects protocol-relative and backslash paths to prevent SSRF', async () => {
		expect(() => resolvePostHogUpstream(new URL('http://localhost/ingest//evil.com/steal'))).toThrow();
		expect(() => resolvePostHogUpstream(new URL('http://localhost/ingest/\\evil.com/steal'))).toThrow();

		const fetchImpl = vi.fn();
		const event = createRequestEvent({ method: 'GET', url: '/ingest//169.254.169.254/latest/meta-data/' });
		const response = await proxyToPostHog(event, fetchImpl as unknown as typeof fetch);

		expect(response.status).toBe(400);
		expect(fetchImpl).not.toHaveBeenCalled();
	});
});
