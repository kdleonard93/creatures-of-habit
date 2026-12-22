import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { PUT } from '../../routes/api/habits/[id]/reminder/+server';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedHabit, seedUser } from '../db/fixtures';
import { createRequestEvent } from '../helpers/requestEvent';
import { clearRateLimitStore } from '$lib/server/rateLimit';
import { habit } from '$lib/server/db/schema';
import { loadUserHabitsWithStatus } from '$lib/server/services/habitService';

describe('PUT /api/habits/[id]/reminder (real)', () => {
	let testDb: TestDb;
	let owner: Awaited<ReturnType<typeof seedUser>>;
	let other: Awaited<ReturnType<typeof seedUser>>;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
		clearRateLimitStore();
		owner = await seedUser(testDb.db);
		other = await seedUser(testDb.db, { email: 'other@example.com', username: 'otheruser' });
	});

	afterEach(() => {
		testDb.close();
	});

	function put(id: string, user: typeof owner | null, body: unknown) {
		return PUT(
			createRequestEvent({
				method: 'PUT',
				url: `/api/habits/${id}/reminder`,
				params: { id },
				user,
				body
			})
		);
	}

	async function savedTime(id: string) {
		const [row] = await testDb.db.select().from(habit).where(eq(habit.id, id));
		return row.reminderTime;
	}

	it('sets a reminder and returns it with the loaded habits', async () => {
		const target = await seedHabit(testDb.db, owner.id);
		const response = await put(target.id, owner, { time: '18:05' });
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ reminderTime: '18:05' });

		const [loaded] = await loadUserHabitsWithStatus(owner.id, 'UTC');
		expect(loaded.reminderTime).toBe('18:05');
	});

	it.each([
		['ended', { endDate: '2026-01-02' }],
		['inactive', { isActive: false }],
		['archived', { isArchived: true }]
	])('removes a reminder from an %s habit', async (_label, overrides) => {
		const target = await seedHabit(testDb.db, owner.id, { reminderTime: '09:00', ...overrides });
		const response = await put(target.id, owner, { time: null });
		expect(response.status).toBe(200);
		expect(await savedTime(target.id)).toBeNull();
	});

	it('rejects signed-out users and other users without changing the habit', async () => {
		const target = await seedHabit(testDb.db, owner.id, { reminderTime: '09:00' });
		expect((await put(target.id, null, { time: null })).status).toBe(401);
		expect((await put(target.id, other, { time: null })).status).toBe(404);
		expect(await savedTime(target.id)).toBe('09:00');
	});

	it.each([{ time: '24:00' }, { time: '9:00' }, { time: '09:60' }, { time: '' }, {}, null])(
		'rejects invalid body %j',
		async (body) => {
			const target = await seedHabit(testDb.db, owner.id, { reminderTime: '09:00' });
			expect((await put(target.id, owner, body)).status).toBe(400);
			expect(await savedTime(target.id)).toBe('09:00');
		}
	);
});
