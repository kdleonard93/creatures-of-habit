import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { load as loadNewHabit } from '../../routes/habits/new/+page.server';
import { load as loadEditHabit } from '../../routes/habits/[id]/edit/+page.server';
import { load as loadDeletedHabits } from '../../routes/habits/deleted/+page.server';
import { load as loadQuests } from '../../routes/quests/+page.server';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedUser, seedHabit } from '../db/fixtures';
import { createRequestEvent } from '../helpers/requestEvent';
import { habitCategory } from '$lib/server/db/schema';

describe('habits sub-routes and quests/+page.server.ts', () => {
	let testDb: TestDb;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
	});

	afterEach(() => {
		testDb.close();
	});

	describe('habits/new', () => {
		it('redirects unauthenticated visitors to /login', async () => {
			await expect(
				loadNewHabit(createRequestEvent({ url: '/habits/new', user: null }) as never)
			).rejects.toMatchObject({ status: 302, location: '/login' });
		});

		it('returns existing categories without creating defaults', async () => {
			const user = await seedUser(testDb.db);
			await testDb.db.insert(habitCategory).values({ userId: user.id, name: 'Focus' });
			const event = createRequestEvent({ url: '/habits/new', user });

			const data = (await loadNewHabit(event as never)) as {
				categories: Array<{ name: string }>;
			};
			expect(data.categories.map((c) => c.name)).toEqual(['Focus']);
		});

		it('bootstraps default categories directly in the DB when user has none', async () => {
			const user = await seedUser(testDb.db);
			const event = createRequestEvent({ url: '/habits/new', user });

			const okData = (await loadNewHabit(event as never)) as {
				categories: Array<{ name: string }>;
			};
			expect(okData.categories.length).toBeGreaterThanOrEqual(6);
			expect(okData.categories.map((c) => c.name)).toContain('Health');
		});
	});

	describe('habits/[id]/edit', () => {
		it('redirects unauthenticated visitors to /login', async () => {
			await expect(
				loadEditHabit(
					createRequestEvent({ url: '/habits/x/edit', params: { id: 'x' }, user: null }) as never
				)
			).rejects.toMatchObject({ status: 302, location: '/login' });
		});

		it('redirects to /habits when habit does not exist or belongs to someone else', async () => {
			const owner = await seedUser(testDb.db);
			const other = await seedUser(testDb.db, { email: 'other@example.com', username: 'other' });
			const owned = await seedHabit(testDb.db, owner.id, { title: 'Mine' });

			await expect(
				loadEditHabit(
					createRequestEvent({
						url: `/habits/${owned.id}/edit`,
						params: { id: owned.id },
						user: other
					}) as never
				)
			).rejects.toMatchObject({ status: 302, location: '/habits' });
		});

		it('returns the owned habit and user categories', async () => {
			const user = await seedUser(testDb.db);
			const owned = await seedHabit(testDb.db, user.id, { title: 'Stretch' });
			await testDb.db.insert(habitCategory).values({ userId: user.id, name: 'Health' });

			const data = (await loadEditHabit(
				createRequestEvent({
					url: `/habits/${owned.id}/edit`,
					params: { id: owned.id },
					user
				}) as never
			)) as { habit: { title: string }; categories: Array<{ name: string }> };

			expect(data.habit.title).toBe('Stretch');
			expect(data.categories).toHaveLength(1);
		});
	});

	describe('habits/deleted', () => {
		it('redirects unauthenticated visitors to /login', async () => {
			await expect(
				loadDeletedHabits(createRequestEvent({ url: '/habits/deleted', user: null }) as never)
			).rejects.toMatchObject({ status: 302, location: '/login' });
		});

		it('returns only archived habits owned by the user', async () => {
			const user = await seedUser(testDb.db);
			await seedHabit(testDb.db, user.id, { title: 'Active', isArchived: false });
			await seedHabit(testDb.db, user.id, { title: 'Archived', isArchived: true });

			const data = (await loadDeletedHabits(
				createRequestEvent({ url: '/habits/deleted', user }) as never
			)) as { deletedHabits: Array<{ title: string }> };

			expect(data.deletedHabits.map((h) => h.title)).toEqual(['Archived']);
		});
	});

	describe('quests/+page.server.ts', () => {
		it('redirects unauthenticated visitors to /login', async () => {
			await expect(
				loadQuests(createRequestEvent({ url: '/quests', user: null }) as never)
			).rejects.toMatchObject({ status: 302, location: '/login' });
		});

		it('allows authenticated users', async () => {
			const user = await seedUser(testDb.db);
			const data = await loadQuests(createRequestEvent({ url: '/quests', user }) as never);
			expect(data).toMatchObject({
				userTimezone: null,
				boss: {
					state: 'not_enough',
					minPlannedHits: 5,
					preview: { totalPlannedHits: 0 }
				}
			});
		});
	});
});
