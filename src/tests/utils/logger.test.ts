import { afterEach, describe, expect, it, vi } from 'vitest';
import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { user } from '$lib/server/db/schema';
import { redactExceptionValues } from '$lib/server/observability';
import { logger } from '$lib/utils/logger';

/** Triggers a real driver failure so the test breaks if Drizzle changes its message format. */
async function failingInsert(): Promise<Error> {
	const db = drizzle(createClient({ url: 'file::memory:' }));
	try {
		await db.insert(user).values({
			email: 'secret@example.com',
			username: 'secret-name',
			passwordHash: '$2b$secret-hash'
		});
	} catch (error) {
		return error as Error;
	}
	throw new Error('Expected the insert to fail because the table does not exist');
}

const SECRETS = /secret@example\.com|secret-name|secret-hash/;

describe('query parameter redaction', () => {
	afterEach(() => vi.restoreAllMocks());

	it('removes query values from logged error messages and stacks', async () => {
		const error = await failingInsert();
		expect(error.message).toMatch(SECRETS);

		const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
		logger.error('Insert failed', { error: error.message, stack: error.stack });

		const output = String(spy.mock.calls[0][0]);
		expect(output).not.toMatch(SECRETS);
		expect(output).toContain('Failed query: insert into');
		expect(output).toContain('logger.test.ts');
	});

	it('removes query values from exceptions sent to PostHog', async () => {
		const error = await failingInsert();
		const event = redactExceptionValues({
			distinctId: 'u1',
			event: '$exception',
			properties: { $exception_list: [{ type: 'Error', value: error.message }] }
		});

		expect(JSON.stringify(event)).not.toMatch(SECRETS);
	});

	it('leaves ordinary messages alone', () => {
		const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
		logger.error('Oops', { error: 'params: keep this', count: 2 });
		expect(String(spy.mock.calls[0][0])).toContain('{"error":"params: keep this","count":2}');
	});
});
