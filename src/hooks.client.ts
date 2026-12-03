import type { HandleClientError } from '@sveltejs/kit';
import { initAnalytics, captureClientException } from '$lib/client/analytics';

initAnalytics();

// Errors SvelteKit catches never reach the SDK's autocapture. Report 5xx only.
export const handleError: HandleClientError = ({ error, status, event }) => {
	if (status < 500) {
		return;
	}

	console.error('Client error captured:', error);

	captureClientException(error, {
		status_code: status,
		url: typeof window !== 'undefined' ? window.location.href : event?.url?.pathname,
		route: event?.route?.id,
		source: 'handleError'
	});
};
