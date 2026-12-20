import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const { mockSend } = vi.hoisted(() => ({
	mockSend: vi.fn().mockResolvedValue({ data: { id: 'msg-1' }, error: null })
}));

vi.mock('resend', () => ({
	Resend: vi.fn().mockImplementation(() => ({ emails: { send: mockSend } }))
}));

import { POST } from '../../routes/api/resend-verification/+server';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedUser } from '../db/fixtures';
import { createRequestEvent } from '../helpers/requestEvent';
import { clearRateLimitStore } from '$lib/server/rateLimit';
import { emailVerificationToken } from '$lib/server/db/schema';

describe('POST /api/resend-verification (real handler)', () => {
	let testDb: TestDb;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
		clearRateLimitStore();
		mockSend.mockReset();
		mockSend.mockResolvedValue({ data: { id: 'msg-1' }, error: null });
	});

	afterEach(() => {
		testDb.close();
	});

	it('returns 400 for malformed JSON', async () => {
		const event = createRequestEvent({ method: 'POST', url: '/api/resend-verification' });
		event.request = new Request('http://localhost:5175/api/resend-verification', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: '{ bad json'
		});
		const res = await POST(event);
		expect(res.status).toBe(400);
	});

	it('returns 400 when email is missing or non-string', async () => {
		const res = await POST(
			createRequestEvent({
				method: 'POST',
				url: '/api/resend-verification',
				body: { email: 123 }
			})
		);
		expect(res.status).toBe(400);
	});

	it('returns generic success for unknown email without sending', async () => {
		const res = await POST(
			createRequestEvent({
				method: 'POST',
				url: '/api/resend-verification',
				body: { email: 'nobody@example.com' }
			})
		);
		expect(res.status).toBe(200);
		expect(mockSend).not.toHaveBeenCalled();
	});

	it('returns already verified for a verified user without creating a token', async () => {
		await seedUser(testDb.db, { email: 'done@example.com', emailVerified: true });
		const res = await POST(
			createRequestEvent({
				method: 'POST',
				url: '/api/resend-verification',
				body: { email: 'Done@Example.com' }
			})
		);
		expect(res.status).toBe(200);
		expect((await res.json()).message).toMatch(/already verified/i);
		expect(mockSend).not.toHaveBeenCalled();
	});

	it('creates a new verification token and sends email for an unverified user', async () => {
		await seedUser(testDb.db, { email: 'unverified@example.com', emailVerified: false });
		const res = await POST(
			createRequestEvent({
				method: 'POST',
				url: '/api/resend-verification',
				body: { email: 'Unverified@Example.com' }
			})
		);
		expect(res.status).toBe(200);
		expect(mockSend).toHaveBeenCalledOnce();
		expect(await testDb.db.select().from(emailVerificationToken)).toHaveLength(1);
	});
});
