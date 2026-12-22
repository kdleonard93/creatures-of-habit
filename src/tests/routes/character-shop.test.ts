import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { load } from '../../routes/character/shop/+page.server';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedCreature, seedUser } from '../db/fixtures';
import { createRequestEvent } from '../helpers/requestEvent';
import { creatureEquipment, creatureStats } from '$lib/server/db/schema';

describe('character/shop/+page.server.ts', () => {
	let testDb: TestDb;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
	});

	afterEach(() => {
		testDb.close();
	});

	it('redirects unauthenticated visitors to /login', async () => {
		const event = createRequestEvent({ url: '/character/shop', user: null });
		await expect(load(event as never)).rejects.toMatchObject({
			status: 302,
			location: '/login'
		});
	});

	it('redirects unverified users to /verify-email-pending', async () => {
		const user = await seedUser(testDb.db, { emailVerified: false });
		const event = createRequestEvent({ url: '/character/shop', user });
		await expect(load(event as never)).rejects.toMatchObject({
			status: 302,
			location: '/verify-email-pending'
		});
	});

	it('returns 404 when the signed-in user has no creature', async () => {
		const user = await seedUser(testDb.db);
		const event = createRequestEvent({ url: '/character/shop', user });
		await expect(load(event as never)).rejects.toMatchObject({ status: 404 });
	});

	it('returns creature gold, inventory, effectiveStats, and catalog for a verified user', async () => {
		const user = await seedUser(testDb.db);
		const created = await seedCreature(testDb.db, user.id, {
			name: 'Solana',
			class: 'wizard',
			race: 'elf',
			level: 2,
			gold: 175
		});
		await testDb.db.insert(creatureStats).values({
			creatureId: created.id,
			strength: 8,
			dexterity: 10,
			constitution: 10,
			intelligence: 14,
			wisdom: 12,
			charisma: 10,
			statBoostPoints: 0
		});
		await testDb.db.insert(creatureEquipment).values({
			creatureId: created.id,
			slot: 'weapon',
			itemId: 'common-staff',
			equipped: 1
		});

		const result = (await load(createRequestEvent({ url: '/character/shop', user }) as never)) as {
			creature: { name: string; gold: number };
			inventory: Array<{ itemId: string }>;
			catalog: Array<{ id: string; classEligible: boolean }>;
		};

		expect(result.creature.name).toBe('Solana');
		expect(result.creature.gold).toBe(175);
		expect(result.inventory).toHaveLength(1);
		expect(result.catalog.length).toBeGreaterThan(20);
	});
});
