import { invalidateAll } from '$app/navigation';

/** Refresh page data in the background, for when the UI has already updated itself. */
export function refreshPageData(): void {
	try {
		void Promise.resolve(invalidateAll()).catch(() => {});
	} catch {
		// Outside SvelteKit router context (isolated component tests).
	}
}
