import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Lifts the Vitest guard and swaps in a fake posthog-node client.
const captureException = vi.fn();
const capture = vi.fn();
const shutdown = vi.fn().mockResolvedValue(undefined);

vi.mock('posthog-node', () => ({
	PostHog: vi.fn().mockImplementation(() => ({ captureException, capture, shutdown }))
}));

vi.mock('$lib/plugins/PostHog', () => ({
	getPostHogKey: () => 'phc_test_key',
	POSTHOG_INGEST_HOST: 'https://us.i.posthog.com'
}));

const requestEvent = {
	locals: { user: { id: 'user-123' } },
	route: { id: '/api/quests/[questId]/answer' },
	request: new Request('http://localhost/api/quests/q1/answer', { method: 'POST' }),
	url: new URL('http://localhost/api/quests/q1/answer')
};

vi.mock('$app/server', () => ({
	getRequestEvent: vi.fn(() => requestEvent)
}));

async function loadModule() {
	vi.resetModules();
	return import('$lib/server/observability');
}

describe('server observability', () => {
	beforeEach(() => {
		captureException.mockClear();
		capture.mockClear();
		vi.stubEnv('VITEST', '');
		vi.stubEnv('APP_RELEASE', 'abc123');
	});

	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it('reports an exception with the signed-in user, route, and release tags', async () => {
		const { captureServerException } = await loadModule();
		const error = new Error('db exploded');

		captureServerException(error, { operation: 'quests.answer' });

		expect(captureException).toHaveBeenCalledOnce();
		const [sentError, distinctId, properties] = captureException.mock.calls[0];
		expect(sentError).toBe(error);
		expect(distinctId).toBe('user-123');
		expect(properties).toMatchObject({
			operation: 'quests.answer',
			release: 'abc123',
			route: '/api/quests/[questId]/answer',
			method: 'POST',
			path: '/api/quests/q1/answer'
		});
	});

	it('works outside a request (scheduler) without a user', async () => {
		const { captureServerException } = await loadModule();

		captureServerException(new Error('task failed'), { operation: 'scheduler.cleanup' }, null);

		const [, distinctId, properties] = captureException.mock.calls[0];
		expect(distinctId).toBeUndefined();
		expect(properties).toMatchObject({ operation: 'scheduler.cleanup' });
		expect(properties).not.toHaveProperty('route');
	});

	it('sends anonymous server events as personless', async () => {
		const { captureServerEvent } = await loadModule();

		captureServerEvent('home_page_view', { authenticated: false });

		const [message] = capture.mock.calls[0];
		expect(message.event).toBe('home_page_view');
		expect(message.properties).toMatchObject({ authenticated: false, $process_person_profile: false });
	});

	it('attaches events to a person when a distinct id is given', async () => {
		const { captureServerEvent } = await loadModule();

		captureServerEvent('quest_generated', { source: 'ai' }, 'user-123');

		const [message] = capture.mock.calls[0];
		expect(message.distinctId).toBe('user-123');
		expect(message.properties).not.toHaveProperty('$process_person_profile');
	});

	it('prefers APP_ENV over NODE_ENV for staging environment tagging', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		vi.stubEnv('APP_ENV', 'staging');
		const { captureServerEvent, environmentTag } = await loadModule();

		expect(environmentTag).toBe('staging');
		captureServerEvent('habit_completed', { difficulty: 'easy' }, 'user-123');

		const [message] = capture.mock.calls[0];
		expect(message.properties).toMatchObject({ environment: 'staging' });
	});

	it('redacts bearer tokens from reset-password and verify-email paths', async () => {
		const { captureServerException, sanitizePathname } = await loadModule();

		expect(sanitizePathname('/reset-password/secret-token-123', '/reset-password/[token]')).toBe(
			'/reset-password/[redacted]'
		);
		expect(sanitizePathname('/verify-email/secret-token-456')).toBe('/verify-email/[redacted]');
		expect(sanitizePathname('/dashboard', '/dashboard')).toBe('/dashboard');

		captureServerException(
			new Error('boom'),
			{ operation: 'auth.verify_email.validate' },
			{
				locals: { user: null },
				route: { id: '/verify-email/[token]' },
				request: new Request('http://localhost/verify-email/secret-token-456'),
				url: new URL('http://localhost/verify-email/secret-token-456')
			} as never
		);

		const [, , properties] = captureException.mock.calls[0];
		expect(properties.path).toBe('/verify-email/[redacted]');
		expect(JSON.stringify(properties)).not.toContain('secret-token-456');
	});

	it('is a no-op under the test runner guard', async () => {
		vi.stubEnv('VITEST', 'true');
		const { captureServerException, getPostHogServer } = await loadModule();

		captureServerException(new Error('ignored'));

		expect(getPostHogServer()).toBeNull();
		expect(captureException).not.toHaveBeenCalled();
	});
});
