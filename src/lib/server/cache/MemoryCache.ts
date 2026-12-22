import type { Cache } from '$lib/types';

interface CacheEntry<T> {
	value: T;
	expiry: number;
}

export class CacheFullError extends Error {
	constructor(message = 'Cache capacity reached') {
		super(message);
		this.name = 'CacheFullError';
	}
}

export interface MemoryCacheOptions {
	onFull?: 'evict' | 'reject';
}

const DEFAULT_MAX_ENTRIES = 10_000;

export class MemoryCache implements Cache {
	private store = new Map<string, CacheEntry<unknown>>();
	private maxEntries: number;
	private onFull: 'evict' | 'reject';

	constructor(
		cleanupIntervalMs: number = 5 * 60 * 1000,
		maxEntries: number = DEFAULT_MAX_ENTRIES,
		options: MemoryCacheOptions = {}
	) {
		this.maxEntries = maxEntries;
		this.onFull = options.onFull ?? 'evict';
		if (typeof setInterval !== 'undefined') {
			setInterval(() => {
				this.prune();
			}, cleanupIntervalMs).unref?.();
		}
	}

	private prune(): void {
		const now = Date.now();
		for (const [key, entry] of this.store.entries()) {
			if (now > entry.expiry) {
				this.store.delete(key);
			}
		}
	}

	async get<T>(key: string): Promise<T | null> {
		const entry = this.store.get(key);
		if (!entry) return null;

		if (Date.now() > entry.expiry) {
			this.store.delete(key);
			return null;
		}

		return entry.value as T;
	}

	async set(key: string, value: unknown, ttlMs: number): Promise<void> {
		if (!this.store.has(key) && this.store.size >= this.maxEntries) {
			this.prune();
			if (this.store.size >= this.maxEntries) {
				if (this.onFull === 'reject') {
					throw new CacheFullError();
				}
				// Evict the entry closest to expiring rather than a freshly active counter.
				let soonestKey: string | undefined;
				let soonestExpiry = Number.POSITIVE_INFINITY;
				for (const [entryKey, entry] of this.store.entries()) {
					if (entry.expiry < soonestExpiry) {
						soonestExpiry = entry.expiry;
						soonestKey = entryKey;
					}
				}
				if (soonestKey !== undefined) {
					this.store.delete(soonestKey);
				}
			}
		}

		this.store.set(key, {
			value,
			expiry: Date.now() + ttlMs
		});
	}

	async delete(key: string): Promise<void> {
		this.store.delete(key);
	}

	async clear(): Promise<void> {
		this.store.clear();
	}
}
