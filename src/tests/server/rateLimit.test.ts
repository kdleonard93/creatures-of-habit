import { describe, it, expect, beforeEach, vi } from 'vitest';
import { rateLimit, RateLimitPresets, clearRateLimitStore, formatRetryAfter } from '../../lib/server/rateLimit';
import { MemoryCache } from '../../lib/server/cache/MemoryCache';
import type { RequestEvent } from '@sveltejs/kit';

// Mock SvelteKit error function
vi.mock('@sveltejs/kit', () => ({
	error: vi.fn((status: number, message: string) => {
		const err = new Error(message) as any;
		err.status = status;
		throw err;
	})
}));

// Create a mock RequestEvent
function createMockEvent(
	pathname = '/test',
	clientIP = '127.0.0.1',
	headers: Record<string, string> = {}
): RequestEvent {
	const mockHeaders = new Map(Object.entries(headers));
	
	return {
		url: new URL(`http://localhost:5173${pathname}`),
		request: {
			headers: {
				get: (name: string) => mockHeaders.get(name.toLowerCase()) || null
			}
		} as any,
		getClientAddress: () => clientIP,
		setHeaders: vi.fn(),
		cookies: {} as any,
		fetch: {} as any,
		locals: {} as any,
		params: {} as any,
		platform: {} as any,
		route: {} as any,
		isDataRequest: false,
		isSubRequest: false
	} as unknown as RequestEvent;
}

describe('Rate Limiting Middleware', () => {
	beforeEach(() => {
		// Clear any existing rate limit entries between tests
		vi.clearAllMocks();
		clearRateLimitStore();
	});

	describe('rateLimit function', () => {
		it('should allow requests within rate limit', async () => {
			const event = createMockEvent();
			const config = { maxRequests: 5, windowMs: 60000 };

			await expect(rateLimit(event, config)).resolves.not.toThrow();
			
			expect(event.setHeaders).toHaveBeenCalledWith(
				expect.objectContaining({
					'X-RateLimit-Limit': '5',
					'X-RateLimit-Remaining': '4'
				})
			);
		});

		it('should block requests exceeding rate limit', async () => {
			const event = createMockEvent();
			const config = { maxRequests: 2, windowMs: 60000 };

			// First two requests should pass
			await expect(rateLimit(event, config)).resolves.not.toThrow();
			await expect(rateLimit(event, config)).resolves.not.toThrow();

			// Third request should be blocked
			await expect(rateLimit(event, config)).rejects.toThrow();
			
			expect(event.setHeaders).toHaveBeenLastCalledWith(
				expect.objectContaining({
					'X-RateLimit-Remaining': '0',
					'Retry-After': expect.any(String)
				})
			);
		});

		it('should use custom key generator when provided', async () => {
			const event1 = createMockEvent('/test', '192.168.1.1');
			const event2 = createMockEvent('/test', '192.168.1.2');
			const config = { maxRequests: 1, windowMs: 60000 };
			
			// Custom key generator that returns same key for both events
			const keyGenerator = () => 'shared-key';

			await expect(rateLimit(event1, config, keyGenerator)).resolves.not.toThrow();
			// Second request with different IP but same key should be blocked
			await expect(rateLimit(event2, config, keyGenerator)).rejects.toThrow();
		});

		it('should reset rate limit after window expires', async () => {
			const event = createMockEvent();
			const config = { maxRequests: 1, windowMs: 100 }; // 100ms window

			// First request should pass
			await expect(rateLimit(event, config)).resolves.not.toThrow();
			
			// Second request should be blocked
			await expect(rateLimit(event, config)).rejects.toThrow();

			// Wait for window to expire
			await new Promise(resolve => setTimeout(resolve, 150));

			// Request after window expiry should pass again
			await expect(rateLimit(event, config)).resolves.not.toThrow();
		});

		it('should use custom error message and status code', async () => {
			const event = createMockEvent();
			const config = {
				maxRequests: 1,
				windowMs: 60000,
				message: 'Custom rate limit message',
				statusCode: 503
			};

			await expect(rateLimit(event, config)).resolves.not.toThrow();
			
			try {
				await rateLimit(event, config);
			} catch (error: any) {
				expect(error.message).toMatch(/^Custom rate limit message Try again in /);
				expect(error.status).toBe(503);
			}
		});
	});

	describe('getClientIP function', () => {
		it('should prefer x-real-ip over x-forwarded-for when TRUST_PROXY is true', async () => {
			const originalEnv = process.env.TRUST_PROXY;
			process.env.TRUST_PROXY = 'true';
			try {
				// Both visitors share the same edge hop in x-forwarded-for, but x-real-ip distinguishes them.
				const event1 = createMockEvent('/test', '127.0.0.1', {
					'x-real-ip': '198.51.100.10',
					'x-forwarded-for': '203.0.113.1, 10.0.0.1'
				});
				const event2 = createMockEvent('/test', '127.0.0.1', {
					'x-real-ip': '198.51.100.20',
					'x-forwarded-for': '203.0.113.1, 10.0.0.1'
				});

				const config = { maxRequests: 1, windowMs: 60000 };

				await expect(rateLimit(event1, config)).resolves.not.toThrow();
				await expect(rateLimit(event2, config)).resolves.not.toThrow();
			} finally {
				if (originalEnv === undefined) delete process.env.TRUST_PROXY;
				else process.env.TRUST_PROXY = originalEnv;
			}
		});

		it('should fall back to the leftmost valid x-forwarded-for IP when x-real-ip is absent', async () => {
			const originalEnv = process.env.TRUST_PROXY;
			process.env.TRUST_PROXY = 'true';
			try {
				const event1 = createMockEvent('/test', '127.0.0.1', {
					'x-forwarded-for': '192.168.1.100, 10.0.0.1'
				});
				const event2 = createMockEvent('/test', '127.0.0.1', {
					'x-forwarded-for': '192.168.1.200, 10.0.0.1'
				});
				const repeat = createMockEvent('/test', '127.0.0.1', {
					'x-forwarded-for': '192.168.1.100, 10.0.0.2'
				});

				const config = { maxRequests: 1, windowMs: 60000 };

				await expect(rateLimit(event1, config)).resolves.not.toThrow();
				await expect(rateLimit(event2, config)).resolves.not.toThrow();
				await expect(rateLimit(repeat, config)).rejects.toThrow();
			} finally {
				if (originalEnv === undefined) delete process.env.TRUST_PROXY;
				else process.env.TRUST_PROXY = originalEnv;
			}
		});

		it('should use x-real-ip header when x-forwarded-for is not available', async () => {
			const originalEnv = process.env.TRUST_PROXY;
			process.env.TRUST_PROXY = 'true';

			const event = createMockEvent('/test', '127.0.0.1', {
				'x-real-ip': '192.168.1.100'
			});
			
			const config = { maxRequests: 1, windowMs: 60000 };
			await expect(rateLimit(event, config)).resolves.not.toThrow();

			process.env.TRUST_PROXY = originalEnv;
		});

		it('should fall back to getClientAddress when proxy headers unavailable', async () => {
			const originalEnv = process.env.TRUST_PROXY;
			process.env.TRUST_PROXY = 'true';

			const event = createMockEvent('/test', '192.168.1.100');
			const config = { maxRequests: 1, windowMs: 60000 };
			
			await expect(rateLimit(event, config)).resolves.not.toThrow();

			process.env.TRUST_PROXY = originalEnv;
		});

		it('should ignore proxy headers when TRUST_PROXY is false', async () => {
			const originalEnv = process.env.TRUST_PROXY;
			process.env.TRUST_PROXY = 'false';

			const event1 = createMockEvent('/test', '127.0.0.1', {
				'x-forwarded-for': '192.168.1.100'
			});
			const event2 = createMockEvent('/test', '127.0.0.1', {
				'x-forwarded-for': '192.168.1.200'
			});
			
			const config = { maxRequests: 1, windowMs: 60000 };

			await expect(rateLimit(event1, config)).resolves.not.toThrow();
			// Same client IP should be rate limited despite different forwarded headers
			await expect(rateLimit(event2, config)).rejects.toThrow();

			process.env.TRUST_PROXY = originalEnv;
		});
	});

	describe('capacity handling', () => {
		it('fails closed without evicting live counters when cache is full in reject mode', async () => {
			const cache = new MemoryCache(60_000, 1, { onFull: 'reject' });
			const config = { maxRequests: 1, windowMs: 60_000 };

			const first = createMockEvent('/login', '192.168.1.1');
			const second = createMockEvent('/contact', '192.168.1.2');

			await expect(rateLimit(first, config, undefined, cache)).resolves.not.toThrow();
			// Distinct key fails closed with 429 instead of evicting first's live counter.
			await expect(rateLimit(second, config, undefined, cache)).rejects.toMatchObject({
				status: 429
			});
			// Original exhausted counter is still intact and rejected.
			await expect(rateLimit(first, config, undefined, cache)).rejects.toMatchObject({
				status: 429
			});
		});
	});

	it('shares one budget between a path and its percent-encoded form', async () => {
		const config = { maxRequests: 1, windowMs: 60_000 };
		const visit = (pathname: string) =>
			({
				url: new URL(pathname, 'http://localhost'),
				route: { id: '/login' },
				request: new Request('http://localhost'),
				getClientAddress: () => '10.7.7.7',
				setHeaders: () => {}
			}) as never;

		await rateLimit(visit('/login'), config);
		await expect(rateLimit(visit('/%6cogin'), config)).rejects.toMatchObject({ status: 429 });
	});

	describe('RateLimitPresets', () => {
		it('should have correct AUTH preset configuration', () => {
			expect(RateLimitPresets.AUTH).toEqual({
				maxRequests: 5,
				windowMs: 15 * 60 * 1000,
				message: 'Too many authentication attempts.'
			});
		});

		it('should have correct PASSWORD_RESET preset configuration', () => {
			expect(RateLimitPresets.PASSWORD_RESET).toEqual({
				maxRequests: 3,
				windowMs: 60 * 60 * 1000,
				message: 'Too many password reset requests.'
			});
		});

		it('should have correct API preset configuration', () => {
			expect(RateLimitPresets.API).toEqual({
				maxRequests: 100,
				windowMs: 15 * 60 * 1000,
				message: 'Rate limit exceeded.'
			});
		});
	});

	describe('formatRetryAfter', () => {
		it('formats seconds, minutes, and hours', () => {
			expect(formatRetryAfter(30)).toBe('30 seconds');
			expect(formatRetryAfter(60)).toBe('1 minute');
			expect(formatRetryAfter(90)).toBe('2 minutes');
			expect(formatRetryAfter(3600)).toBe('1 hour');
			expect(formatRetryAfter(7200)).toBe('2 hours');
		});
	});
});
