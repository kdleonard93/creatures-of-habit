import type { RequestEvent } from '@sveltejs/kit';
import { error } from '@sveltejs/kit';
import { dev } from '$app/environment';
import { isIP } from 'node:net';
import type { Cache } from '$lib/types';
import { CacheFullError, MemoryCache } from './cache/MemoryCache';

interface RateLimitEntry {
	count: number;
	resetTime: number;
}

// Per-process in-memory store; swap via the `Cache` parameter when scaling past one instance.
// Reject new entries when full of live counters so exhausted security budgets cannot be evicted.
// See Developer Runbook, "In-memory rate limiter and Cache interface".
const defaultCache: Cache = new MemoryCache(5 * 60 * 1000, 10_000, { onFull: 'reject' });

// Export for testing purposes
export function clearRateLimitStore(): void {
	defaultCache.clear();
}

export interface RateLimitConfig {
	maxRequests: number;
	windowMs: number;
	message?: string;
	statusCode?: number;
}

export async function rateLimit(
	event: RequestEvent,
	config: RateLimitConfig,
	keyGenerator?: (event: RequestEvent) => string,
    cache: Cache = defaultCache
): Promise<void> {
	// Dev convenience: allow disabling the limiter locally. This never applies
	// in production (dev is false) or in tests (dev is also false).
	if (dev && process.env.DISABLE_RATE_LIMIT === 'true') {
		return;
	}

	const {
		maxRequests,
		windowMs,
		message = 'Too many requests. Please try again later.',
		statusCode = 429
	} = config;

	// Key on the matched route: `/login` and `/%6cogin` are the same page and must share a budget.
	const key = keyGenerator
		? keyGenerator(event)
		: `${getClientIP(event)}:${event.route.id ?? event.url.pathname}`;

	const now = Date.now();
    
    // Retrieve from cache
	let entry = await cache.get<RateLimitEntry>(key);

	if (!entry || now > entry.resetTime) {
		const resetTime = now + windowMs;
		entry = { count: 1, resetTime };
		try {
			// Set with TTL equal to the window
			await cache.set(key, entry, windowMs);
		} catch (err) {
			if (err instanceof CacheFullError) {
				throw error(statusCode, message);
			}
			throw err;
		}
		setRateLimitHeaders(event, maxRequests, maxRequests - 1, resetTime);
		return;
	}

	if (entry.count >= maxRequests) {
		const retryAfter = Math.ceil((entry.resetTime - now) / 1000);
		setRateLimitHeaders(event, maxRequests, 0, entry.resetTime, retryAfter);
		throw error(statusCode, `${message} Try again in ${formatRetryAfter(retryAfter)}.`);
	}

	entry.count++;
    // Update cache
    // We calculate remaining TTL to keep the original reset time
    const remainingTtl = Math.max(0, entry.resetTime - now);
	await cache.set(key, entry, remainingTtl);
    
	setRateLimitHeaders(event, maxRequests, maxRequests - entry.count, entry.resetTime);
}

/** Human readable retry window, for example "7 minutes" or "1 hour". */
export function formatRetryAfter(seconds: number): string {
	if (seconds < 60) return `${seconds} second${seconds === 1 ? '' : 's'}`;
	const minutes = Math.ceil(seconds / 60);
	if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`;
	const hours = Math.ceil(minutes / 60);
	return `${hours} hour${hours === 1 ? '' : 's'}`;
}

function setRateLimitHeaders(
	event: RequestEvent, 
	limit: number, 
	remaining: number, 
	resetTime: number, 
	retryAfter?: number
): void {
	const headers: Record<string, string> = {
		'X-RateLimit-Limit': limit.toString(),
		'X-RateLimit-Remaining': remaining.toString(),
		'X-RateLimit-Reset': resetTime.toString()
	};
	
	if (retryAfter !== undefined) {
		headers['Retry-After'] = retryAfter.toString();
	}
	
	event.setHeaders(headers);
}

/**
 * Derive the client IP behind a trusted proxy (Railway) when TRUST_PROXY is
 * true, falling back to the socket address. Exported so the waitlist endpoint
 * and the limiter agree on the same client. See docs/reports/06-abuse.md P-2.
 */
export function getClientIP(event: RequestEvent): string {
	const trustProxy = process.env.TRUST_PROXY === 'true';
	if (trustProxy) {
		// Prefer the edge-set X-Real-IP header on Railway so visitors sharing an
		// edge hop do not collapse onto a single rate-limit key.
		const realIP = event.request.headers.get('x-real-ip')?.trim();
		if (realIP && isIP(realIP)) return realIP;

		const forwarded = event.request.headers.get('x-forwarded-for');
		if (forwarded) {
			const parts = forwarded.split(',').map((part) => part.trim()).filter(Boolean);
			for (const part of parts) {
				if (isIP(part)) return part;
			}
		}
	}
	return event.getClientAddress();
}

/** One budget per user (or IP) per scope, regardless of ids in the path. */
export function perUserKey(scope: string): (event: RequestEvent) => string {
	return (event) => {
		const userId = (event.locals as { user?: { id?: string } | null }).user?.id;
		return `${userId ? `user:${userId}` : `ip:${getClientIP(event)}`}:${scope}`;
	};
}

export const RateLimitPresets = {
	AUTH: {
		maxRequests: 5,
		windowMs: 15 * 60 * 1000,
		message: 'Too many authentication attempts.'
	},
	PASSWORD_RESET: {
		maxRequests: 3,
		windowMs: 60 * 60 * 1000,
		message: 'Too many password reset requests.'
	},
	API: {
		maxRequests: 100,
		windowMs: 15 * 60 * 1000,
		message: 'Rate limit exceeded.'
	},
	CONTACT: {
		maxRequests: 3,
		windowMs: 60 * 60 * 1000,
		message: 'Too many messages sent.'
	},
	WAITLIST: {
		maxRequests: 5,
		windowMs: 60 * 60 * 1000,
		message: 'Too many waitlist submissions.'
	},
	PASSWORD_CHANGE: {
		maxRequests: 5,
		windowMs: 15 * 60 * 1000,
		message: 'Too many password change attempts.'
	},
	NOTIFICATION: {
		maxRequests: 10,
		windowMs: 60 * 60 * 1000,
		message: 'Too many notifications sent.'
	},
	QUEST: {
		maxRequests: 60,
		windowMs: 15 * 60 * 1000,
		message: 'Too many quest requests.'
	},
	VALIDATE: {
		maxRequests: 10,
		windowMs: 60 * 1000,
		message: 'Too many validation requests.'
	}
} as const;

