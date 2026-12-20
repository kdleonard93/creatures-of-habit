let syncedTimeZone: string | null = null;
let inFlightSync: Promise<void> | null = null;

export function getBrowserTimeZone(): string | null {
	try {
		return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
	} catch {
		return null;
	}
}

/**
 * Sync the browser's IANA timezone to the server once per mismatch.
 * Concurrent callers (for example the root layout and `/quests`) share the
 * same in-flight promise so `/api/quests/daily` can await completion without
 * sending duplicate requests.
 */
export function syncBrowserTimeZone(
	serverTimeZone: string | null | undefined,
	fetchFn: typeof fetch = globalThis.fetch
): Promise<void> {
	const browserTimeZone = getBrowserTimeZone();
	if (!browserTimeZone) {
		return Promise.resolve();
	}

	if (browserTimeZone === serverTimeZone || browserTimeZone === syncedTimeZone) {
		syncedTimeZone = browserTimeZone;
		return Promise.resolve();
	}

	if (inFlightSync) {
		return inFlightSync;
	}

	inFlightSync = fetchFn('/api/user/timezone', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ timezone: browserTimeZone })
	})
		.then((response) => {
			if (response.ok) {
				syncedTimeZone = browserTimeZone;
			}
		})
		.catch(() => {
			// Best effort only; the next load retries the sync.
		})
		.finally(() => {
			inFlightSync = null;
		});

	return inFlightSync;
}

/** Wait for any timezone sync already started by the layout, without starting a new one. */
export function waitForPendingTimeZoneSync(): Promise<void> {
	return inFlightSync ?? Promise.resolve();
}

/** Reset module state between unit tests. */
export function resetTimeZoneSyncState(): void {
	syncedTimeZone = null;
	inFlightSync = null;
}
