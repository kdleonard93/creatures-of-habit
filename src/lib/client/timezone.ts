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

	return saveBrowserTimeZone(browserTimeZone, fetchFn, normalizedUserId);
}

function saveBrowserTimeZone(
	browserTimeZone: string,
	fetchFn: typeof fetch,
	requestUserId: string | null
): Promise<boolean> {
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

/**
 * Resolves to `true` only when the server is known to hold the browser's time zone.
 * Use it before a request that cannot be undone if it runs on the wrong local day.
 */
export function confirmBrowserTimeZone(
	serverTimeZone: string | null | undefined,
	fetchFn: typeof fetch = globalThis.fetch
): Promise<boolean> {
	const browserTimeZone = getBrowserTimeZone();
	if (!browserTimeZone || browserTimeZone === serverTimeZone) return Promise.resolve(true);
	// An earlier sync is not proof: another device may have saved a different zone since.
	return inFlightSync ?? saveBrowserTimeZone(browserTimeZone, fetchFn, syncedUserId);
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
