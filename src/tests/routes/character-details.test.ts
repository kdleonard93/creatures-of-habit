import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { load } from '../../routes/character/details/+page.server';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedUser, seedCreature } from '../db/fixtures';
import { createRequestEvent } from '../helpers/requestEvent';
import { creatureStats, creatureEquipment, userMilestone } from '$lib/server/db/schema';

describe('character/details/+page.server.ts', () => {
	let testDb: TestDb;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
	});

	afterEach(() => {
		testDb.close();
	});

	it('redirects unauthenticated visitors to /login', async () => {
		const event = createRequestEvent({ url: '/character/details', user: null });
		await expect(load(event as never)).rejects.toMatchObject({
			status: 302,
			location: '/login'
		});
	});

	it('throws 404 (not 500) when the user has no creature', async () => {
		const user = await seedUser(testDb.db);
		const event = createRequestEvent({ url: '/character/details', user });
		await expect(load(event as never)).rejects.toMatchObject({ status: 404 });
	});

	it('returns creature, stats, and equipment for the signed-in user', async () => {
		const user = await seedUser(testDb.db);
		const created = await seedCreature(testDb.db, user.id, { name: 'Aurelia', level: 4 });
		await testDb.db.insert(creatureStats).values({
			creatureId: created.id,
			strength: 13,
			dexterity: 11,
			constitution: 12,
			intelligence: 10,
			wisdom: 9,
			charisma: 8
		});
		await testDb.db.insert(creatureEquipment).values({
			creatureId: created.id,
			slot: 'weapon',
			itemId: 'common-sword',
			equipped: 1
		});

		const data = (await load(createRequestEvent({ url: '/character/details', user }) as never)) as {
			creature: { name: string };
			stats: { strength: number };
			equipment: Array<{ itemId: string }>;
		};

		expect(data.creature.name).toBe('Aurelia');
		expect(data.stats.strength).toBe(13);
		expect(data.equipment).toHaveLength(1);
		expect(data.equipment[0].itemId).toBe('common-sword');
	});

	it('returns active days and only the signed-in user unlocked milestones', async () => {
		const owner = await seedUser(testDb.db, { activeDays: 14, lastActiveDate: '2026-01-10' });
		const other = await seedUser(testDb.db, {
			email: 'other@example.com',
			username: 'otheruser',
			activeDays: 30
		});
		await seedCreature(testDb.db, owner.id);
		await seedCreature(testDb.db, other.id);
		await testDb.db.insert(userMilestone).values([
			{ userId: owner.id, milestoneKey: 'active_days_3' },
			{ userId: owner.id, milestoneKey: 'active_days_7' },
			{ userId: other.id, milestoneKey: 'active_days_3' },
			{ userId: other.id, milestoneKey: 'active_days_7' },
			{ userId: other.id, milestoneKey: 'active_days_14' },
			{ userId: other.id, milestoneKey: 'active_days_30' }
		]);

		const data = (await load(
			createRequestEvent({ url: '/character/details', user: owner }) as never
		)) as {
			activeDays: number;
			unlockedMilestones: Array<{ milestoneKey: string }>;
		};

		expect(data.activeDays).toBe(14);
		expect(data.unlockedMilestones.map((row) => row.milestoneKey).sort()).toEqual([
			'active_days_3',
			'active_days_7'
		]);
	});
});
