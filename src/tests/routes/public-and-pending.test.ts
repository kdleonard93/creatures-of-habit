import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { load as loadVerifyPending } from '../../routes/verify-email-pending/+page.server';
import { load as loadWaitlist } from '../../routes/waitlist/+page.server';
import { load as loadWaitlistThankYou } from '../../routes/waitlist/thank-you/+page.server';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedUser } from '../db/fixtures';
import { createRequestEvent } from '../helpers/requestEvent';
import { userWaitlist } from '$lib/server/db/schema';

describe('verify-email-pending and waitlist page server loads', () => {
	let testDb: TestDb;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
	});

	afterEach(() => {
		testDb.close();
	});

	describe('verify-email-pending', () => {
		it('redirects anonymous visitors to /login', async () => {
			await expect(
				loadVerifyPending(createRequestEvent({ url: '/verify-email-pending', user: null }) as never)
			).rejects.toMatchObject({ status: 302, location: '/login' });
		});

		it('redirects already-verified users to /dashboard', async () => {
			const user = await seedUser(testDb.db, { emailVerified: true });
			await expect(
				loadVerifyPending(createRequestEvent({ url: '/verify-email-pending', user }) as never)
			).rejects.toMatchObject({ status: 302, location: '/dashboard' });
		});

		it('returns email and username for an unverified user', async () => {
			const user = await seedUser(testDb.db, {
				email: 'pending@example.com',
				username: 'pendinguser',
				emailVerified: false
			});
			const data = (await loadVerifyPending(
				createRequestEvent({ url: '/verify-email-pending', user }) as never
			)) as { user: { email: string; username: string } };
			expect(data.user).toEqual({ email: 'pending@example.com', username: 'pendinguser' });
		});
	});

	describe('waitlist', () => {
		it('returns static landing metadata', async () => {
			const data = (await loadWaitlist(createRequestEvent({ url: '/waitlist' }) as never)) as {
				title: string;
				description: string;
			};
			expect(data.title).toMatch(/waitlist/i);
			expect(data.description).toBeTruthy();
		});
	});

	describe('waitlist/thank-you', () => {
		it('counts waitlist signups and reflects alreadySignedUp query param', async () => {
			await testDb.db.insert(userWaitlist).values([
				{ email: 'one@example.com' },
				{ email: 'two@example.com' }
			]);

			const data = (await loadWaitlistThankYou(
				createRequestEvent({ url: '/waitlist/thank-you?alreadySignedUp=true' }) as never
			)) as {
				potentialHeroes: { usersJoined: number };
				alreadySignedUp: boolean;
			};

			expect(data.potentialHeroes.usersJoined).toBe(2);
			expect(data.alreadySignedUp).toBe(true);
		});
	});
});
