import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { reconcileActiveDays } from '../../../scripts/reconcile-active-days';
import { habitCompletion, user } from '$lib/server/db/schema';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedHabit, seedUser } from '../db/fixtures';

describe('reconcileActiveDays', () => {
	let testDb: TestDb;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
	});

	afterEach(() => testDb.close());

	async function seedHistory(
		username: string,
		activeDays: number,
		lastActiveDate: string | null,
		days: string[]
	) {
		const row = await seedUser(testDb.db, {
			username,
			email: `${username}@example.com`,
			activeDays,
			lastActiveDate
		});
		const walk = await seedHabit(testDb.db, row.id);
		for (const completedAt of days) {
			await testDb.db
				.insert(habitCompletion)
				.values({ habitId: walk.id, userId: row.id, completedAt, experienceEarned: 10 });
		}
		return row.id;
	}

	async function readProgress(userId: string) {
		const [row] = await testDb.db
			.select({ activeDays: user.activeDays, lastActiveDate: user.lastActiveDate })
			.from(user)
			.where(eq(user.id, userId));
		return row;
	}

	it('adds days completed between the backfill and the deploy, once', async () => {
		const missed = await seedHistory('missed', 1, '2026-01-01', ['2026-01-01', '2026-01-02']);
		const firstEver = await seedHistory('first', 0, null, ['2026-01-02']);

		expect(await reconcileActiveDays(testDb.client, false)).toBe(2);
		expect(await readProgress(missed)).toEqual({ activeDays: 1, lastActiveDate: '2026-01-01' });

		expect(await reconcileActiveDays(testDb.client, true)).toBe(2);
		expect(await readProgress(missed)).toEqual({ activeDays: 2, lastActiveDate: '2026-01-02' });
		expect(await readProgress(firstEver)).toEqual({ activeDays: 1, lastActiveDate: '2026-01-02' });

		expect(await reconcileActiveDays(testDb.client, true)).toBe(0);
	});

	it('never lowers a total after completion history was deleted', async () => {
		const userId = await seedHistory('deleted', 10, '2026-01-20', ['2026-01-01']);

		expect(await reconcileActiveDays(testDb.client, true)).toBe(0);
		expect(await readProgress(userId)).toEqual({ activeDays: 10, lastActiveDate: '2026-01-20' });
	});
});
