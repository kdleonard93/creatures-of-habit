import { describe, expect, it } from 'vitest';
import type { CaptureResult } from 'posthog-js';
import { redactTokenUrls } from '$lib/client/analytics';

describe('redactTokenUrls', () => {
	it('removes reset and verification tokens from every property bag', () => {
		const timestamp = new Date();
		const event = {
			uuid: 'u1',
			event: '$pageview',
			timestamp,
			properties: {
				$current_url: 'https://app.test/reset-password/live-token?x=1',
				$pathname: '/verify-email/live-token',
				other: '/verify-email-pending'
			},
			$set_once: { $initial_current_url: 'https://app.test/reset-password/live-token' }
		} as unknown as CaptureResult;

		const result = redactTokenUrls(event);

		expect(JSON.stringify(result)).not.toContain('live-token');
		expect(result?.properties.$current_url).toBe('https://app.test/reset-password/[redacted]?x=1');
		expect(result?.properties.other).toBe('/verify-email-pending');
		expect(result?.timestamp).toBe(timestamp);
	});

	it('removes tokens when the path is percent-encoded', () => {
		const event = {
			uuid: 'u1',
			event: '$pageview',
			properties: {
				$current_url: 'https://app.test/%72eset-password/live-token?x=1',
				$pathname: '/verify%2Demail/live-token',
				note: 'a "quoted" value\n%22'
			},
			$set_once: { $initial_current_url: 'https://app.test/reset-passw%6Frd/live-token' }
		} as unknown as CaptureResult;

		const result = redactTokenUrls(event);

		expect(JSON.stringify(result)).not.toContain('live-token');
		expect(result?.properties.$current_url).toBe(
			'https://app.test/%72eset-password/[redacted]?x=1'
		);
		expect(result?.properties.note).toBe('a "quoted" value\n%22');
	});

	it('passes dropped events through', () => {
		expect(redactTokenUrls(null)).toBeNull();
	});
});
