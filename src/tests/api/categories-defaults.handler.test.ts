import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { POST } from '../../routes/api/categories/defaults/+server';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedUser } from '../db/fixtures';
import { createRequestEvent } from '../helpers/requestEvent';
import { clearRateLimitStore } from '$lib/server/rateLimit';
import { habitCategory } from '$lib/server/db/schema';
import { and, eq } from 'drizzle-orm';

/**
 * Representative tests for POST /api/categories/defaults. This route has no
 * GET; the old categories.api.test.ts tested a GET that does not exist and
 * asserted on a fetch mock. See docs/reports/07-tests.md T-1 and S-4.
 */
describe('POST /api/categories/defaults (real handler)', () => {
	let testDb: TestDb;
	let seededUser: Awaited<ReturnType<typeof seedUser>>;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
		clearRateLimitStore();
		seededUser = await seedUser(testDb.db);
	});

	afterEach(() => {
		testDb.close();
	});

	it('returns 401 without a session', async () => {
		const event = createRequestEvent({
			method: 'POST',
			url: '/api/categories/defaults',
			user: null
		});
		const response = await POST(event);
		expect(response.status).toBe(401);
		const body = await response.json();
		expect(body).toEqual({ error: 'Unauthorized' });
	});

	it('inserts the six default categories for the caller', async () => {
		const event = createRequestEvent({
			method: 'POST',
			url: '/api/categories/defaults',
			user: seededUser
		});
		const response = await POST(event);
		expect(response.status).toBe(200);

		const body = await response.json();
		expect(body.categories).toHaveLength(6);
		expect(body.categories[0]).toHaveProperty('id');
		expect(body.categories[0]).toHaveProperty('name');
		expect(body.categories[0]).toHaveProperty('description');
		// The real response never includes a `color` field.
		expect(body.categories[0]).not.toHaveProperty('color');

		const rows = await testDb.db
			.select()
			.from(habitCategory)
			.where(eq(habitCategory.userId, seededUser.id));
		expect(rows).toHaveLength(6);
		const names = rows.map((row) => row.name);
		expect(names).toContain('Health');
		expect(names).toContain('Personal Growth');
	});

	function callAs(user: typeof seededUser) {
		return createRequestEvent({
			method: 'POST',
			url: '/api/categories/defaults',
			user
		});
	}

	it('is idempotent: a second call returns the same six defaults without duplicates', async () => {
		const first = await POST(
			createRequestEvent({ method: 'POST', url: '/api/categories/defaults', user: seededUser })
		);
		const second = await POST(
			createRequestEvent({ method: 'POST', url: '/api/categories/defaults', user: seededUser })
		);

		const firstBody = await first.json();
		const secondBody = await second.json();
		expect(secondBody.categories).toHaveLength(6);
		expect(secondBody.categories.map((c: { id: string }) => c.id).sort()).toEqual(
			firstBody.categories.map((c: { id: string }) => c.id).sort()
		);

		const rows = await testDb.db
			.select()
			.from(habitCategory)
			.where(eq(habitCategory.userId, seededUser.id));
		expect(rows).toHaveLength(6);
	});

	it('only inserts the defaults a user is missing', async () => {
		await testDb.db
			.insert(habitCategory)
			.values({ userId: seededUser.id, name: 'Health', description: 'existing', isDefault: true });

		const response = await POST(callAs(seededUser));
		expect((await response.json()).categories).toHaveLength(6);

		const health = await testDb.db
			.select()
			.from(habitCategory)
			.where(and(eq(habitCategory.userId, seededUser.id), eq(habitCategory.name, 'Health')));
		expect(health).toHaveLength(1);
		expect(health[0].description).toBe('existing');
	});

	it('preserves an existing non-default category with a default name instead of failing', async () => {
		await testDb.db.insert(habitCategory).values({
			userId: seededUser.id,
			name: 'Health',
			description: 'my custom health category',
			isDefault: false
		});

		const response = await POST(callAs(seededUser));
		expect(response.status).toBe(200);
		const body = await response.json();
		expect(body.categories).toHaveLength(6);

		const health = await testDb.db
			.select()
			.from(habitCategory)
			.where(and(eq(habitCategory.userId, seededUser.id), eq(habitCategory.name, 'Health')));
		expect(health).toHaveLength(1);
		expect(health[0].description).toBe('my custom health category');
		expect(health[0].isDefault).toBe(false);
	});

	it('handles concurrent calls without unique-constraint errors', async () => {
		const [first, second] = await Promise.all([POST(callAs(seededUser)), POST(callAs(seededUser))]);
		expect(first.status).toBe(200);
		expect(second.status).toBe(200);

		const rows = await testDb.db
			.select()
			.from(habitCategory)
			.where(eq(habitCategory.userId, seededUser.id));
		expect(rows).toHaveLength(6);
	});

	it('scopes inserted categories to the calling user', async () => {
		const other = await seedUser(testDb.db, {
			email: 'other@example.com',
			username: 'otheruser'
		});

		await POST(
			createRequestEvent({ method: 'POST', url: '/api/categories/defaults', user: seededUser })
		);
		await POST(createRequestEvent({ method: 'POST', url: '/api/categories/defaults', user: other }));

		const mine = await testDb.db
			.select()
			.from(habitCategory)
			.where(eq(habitCategory.userId, seededUser.id));
		const others = await testDb.db
			.select()
			.from(habitCategory)
			.where(eq(habitCategory.userId, other.id));

		expect(mine).toHaveLength(6);
		expect(others).toHaveLength(6);
		expect(
			await testDb.db
				.select()
				.from(habitCategory)
				.where(
					and(eq(habitCategory.userId, seededUser.id), eq(habitCategory.name, 'Health'))
				)
		).toHaveLength(1);
	});
});
