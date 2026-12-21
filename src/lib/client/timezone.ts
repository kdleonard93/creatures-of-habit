let syncedUserId: string | null = null;
let syncedTimeZone: string | null = null;
let inFlightSync: Promise<boolean> | null = null;

export function getBrowserTimeZone(): string | null {
	try {
		return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
	} catch {
		return null;
	}
}

/**
 * Sync the browser's IANA timezone to the server once per user/timezone mismatch.
 * Resolves to `true` when the server timezone was actually updated so callers
 * can invalidate SSR data rendered under the previous zone, or `false` when no
 * update was needed (or the request failed and should retry on the next load).
 */
export function syncBrowserTimeZone(
	serverTimeZone: string | null | undefined,
	fetchFn: typeof fetch = globalThis.fetch,
	userId?: string | null
): Promise<boolean> {
	const browserTimeZone = getBrowserTimeZone();
	if (!browserTimeZone) {
		return Promise.resolve(false);
	}

	const normalizedUserId = userId ?? null;
	if (normalizedUserId !== null && syncedUserId !== normalizedUserId) {
		syncedUserId = normalizedUserId;
		syncedTimeZone = null;
	}

	if (browserTimeZone === serverTimeZone || browserTimeZone === syncedTimeZone) {
		syncedTimeZone = browserTimeZone;
		return Promise.resolve(false);
	}

	if (inFlightSync) {
		return inFlightSync;
	}

	const requestUserId = normalizedUserId;
	inFlightSync = fetchFn('/api/user/timezone', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ timezone: browserTimeZone })
	})
		.then((response) => {
			if (response.ok) {
				if (requestUserId === null || syncedUserId === requestUserId) {
					syncedTimeZone = browserTimeZone;
				}
				return true;
			}
			return false;
		})
		.catch(() => {
			// Best effort only; the next load retries the sync.
			return false;
		})
		.finally(() => {
			inFlightSync = null;
		});

	return inFlightSync;
}

/** Wait for any timezone sync already started by the layout, without starting a new one. */
export function waitForPendingTimeZoneSync(): Promise<boolean> {
	return inFlightSync ?? Promise.resolve(false);
}

/** Reset module state on sign-out or between unit tests. */
export function resetTimeZoneSyncState(): void {
	syncedUserId = null;
	syncedTimeZone = null;
	inFlightSync = null;
}
