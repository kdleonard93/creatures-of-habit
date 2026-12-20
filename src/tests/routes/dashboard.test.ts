import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { load } from '../../routes/dashboard/+page.server';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedUser, seedCreature, seedHabit } from '../db/fixtures';
import { createRequestEvent } from '../helpers/requestEvent';
import { habitStreak, creatureStats } from '$lib/server/db/schema';

/**
 * Representative tests for the dashboard page server load: session gating,
 * the unverified-email redirect, and the verified data payload.
 * See docs/reports/07-tests.md T-2.
 */
describe('dashboard/+page.server.ts', () => {
	let testDb: TestDb;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
	});

	afterEach(() => {
		testDb.close();
	});

	it('load redirects unauthenticated visitors to /login', async () => {
		const event = createRequestEvent({ url: '/dashboard', user: null });
		await expect(load(event as never)).rejects.toMatchObject({
			status: 302,
			location: '/login'
		});
	});

	it('load redirects unverified users to /verify-email-pending', async () => {
		const user = await seedUser(testDb.db, { emailVerified: false });

		const event = createRequestEvent({
			url: '/dashboard',
			user: {
				id: user.id,
				username: user.username,
				email: user.email,
				emailVerified: false
			}
		});

		await expect(load(event as never)).rejects.toMatchObject({
			status: 302,
			location: '/verify-email-pending'
		});
	});

	it('load returns the user, creature, habits, and progress for a verified user', async () => {
		const user = await seedUser(testDb.db, { emailVerified: true });
		await seedCreature(testDb.db, user.id, { name: 'Sparky' });
		await seedHabit(testDb.db, user.id, { title: 'Read a book' });

		const event = createRequestEvent({
			url: '/dashboard',
			user: {
				id: user.id,
				username: user.username,
				email: user.email,
				emailVerified: true
			}
		});

		const data = (await load(event as never)) as {
			user: Record<string, unknown>;
			creature: { name: string } | null;
			habits: Array<{ title: string; currentStreak: number; longestStreak: number }>;
			progressStats: { total: number; completed: number };
			bestActiveStreak: number;
			unspentStatPoints: number;
			dailyQuestStatus: 'available' | 'active' | 'completed';
		};

		expect(data.user.id).toBe(user.id);
		expect(data.user).not.toHaveProperty('passwordHash');
		expect(data.user).not.toHaveProperty('isAdmin');
		expect(data.creature?.name).toBe('Sparky');
		expect(data.habits).toHaveLength(1);
		expect(data.habits[0].title).toBe('Read a book');
		expect(data.habits[0].currentStreak).toBe(0);
		expect(data.progressStats.total).toBe(1);
		expect(data.bestActiveStreak).toBe(0);
		expect(data.unspentStatPoints).toBe(0);
		expect(data.dailyQuestStatus).toBe('available');
	});

	it('load surfaces habit streaks, bestActiveStreak, and unspentStatPoints from the database', async () => {
		const user = await seedUser(testDb.db, { emailVerified: true });
		const seededCreature = await seedCreature(testDb.db, user.id, { name: 'Krag', level: 5 });
		const seededHabit = await seedHabit(testDb.db, user.id, { title: 'Strength Training' });

		await testDb.db.insert(habitStreak).values({
			habitId: seededHabit.id,
			userId: user.id,
			currentStreak: 7,
			longestStreak: 12
		});
		await testDb.db.insert(creatureStats).values({
			creatureId: seededCreature.id,
			statBoostPoints: 2
		});

		const event = createRequestEvent({
			url: '/dashboard',
			user: {
				id: user.id,
				username: user.username,
				email: user.email,
				emailVerified: true
			}
		});

		const data = (await load(event as never)) as {
			habits: Array<{ currentStreak: number; longestStreak: number }>;
			bestActiveStreak: number;
			unspentStatPoints: number;
		};

		expect(data.habits[0].currentStreak).toBe(7);
		expect(data.habits[0].longestStreak).toBe(12);
		expect(data.bestActiveStreak).toBe(7);
		// 2 quest boost points + 1 level point earned at level 5
		expect(data.unspentStatPoints).toBe(3);
	});

	it('load throws 404 (not 500) when the session user row is missing', async () => {
		const event = createRequestEvent({
			url: '/dashboard',
			user: {
				id: 'missing-user-id',
				username: 'ghost',
				email: 'ghost@example.com',
				emailVerified: true
			}
		});

		await expect(load(event as never)).rejects.toMatchObject({ status: 404 });
	});
});
