import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { GET } from '../../routes/api/character/stat-boost-points/+server';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedUser, seedCreature } from '../db/fixtures';
import { createRequestEvent } from '../helpers/requestEvent';
import { clearRateLimitStore } from '$lib/server/rateLimit';
import { generateSessionToken, createSession, sessionCookieName } from '$lib/server/auth';
import { creatureEquipment, creatureStats } from '$lib/server/db/schema';

/**
 * The stat-boost-points endpoint now also reports the level-derived
 * allocatable points (floor(level / 5) minus spent) alongside the banked boost
 * points. See docs/stats-design.md.
 */
describe('GET /api/character/stat-boost-points (real handler)', () => {
	let testDb: TestDb;
	let owner: Awaited<ReturnType<typeof seedUser>>;
	let cookies: Record<string, string>;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
		clearRateLimitStore();
		owner = await seedUser(testDb.db);
		const token = generateSessionToken();
		await createSession(token, owner.id);
		cookies = { [sessionCookieName]: token };
	});

	afterEach(() => {
		testDb.close();
	});

	it('returns 401 without a session cookie', async () => {
		const response = await GET(
			createRequestEvent({ method: 'GET', url: '/api/character/stat-boost-points' })
		);
		expect(response.status).toBe(401);
	});

	it('reports creature level, baseStatCap, unified totalAvailablePoints, and ignores unequipped gear', async () => {
		const created = await seedCreature(testDb.db, owner.id, {
			level: 15,
			race: 'human',
			class: 'warrior'
		});
		await testDb.db.insert(creatureStats).values({
			creatureId: created.id,
			strength: 10,
			dexterity: 10,
			constitution: 10,
			intelligence: 10,
			wisdom: 10,
			charisma: 10,
			statBoostPoints: 4,
			levelStatPointsSpent: 1
		});
		await testDb.db.insert(creatureEquipment).values([
			{ creatureId: created.id, slot: 'weapon', itemId: 'common-sword', equipped: 1 },
			{ creatureId: created.id, slot: 'weapon', itemId: 'common-mace', equipped: 0 }
		]);

		const event = createRequestEvent({
			method: 'GET',
			url: '/api/character/stat-boost-points',
			cookies
		});
		const response = await GET(event);
		expect(response.status).toBe(200);
		expect(event.capturedHeaders.get('X-RateLimit-Limit')).toBe('100');

		const body = await response.json();
		expect(body).toMatchObject({
			statBoostPoints: 4,
			level: 15,
			baseStatCap: 30,
			levelStatPointsEarned: 3,
			levelStatPointsSpent: 1,
			availableLevelPoints: 2,
			totalAvailablePoints: 6,
			// Base 10 + human +1 + warrior +1 + equipped common-sword (+1 str) = 13 (unequipped mace ignored).
			strength: 13
		});
	});

	it('lazily repairs a missing creature_stats row safely under concurrent GET requests', async () => {
		await seedCreature(testDb.db, owner.id, { level: 5, race: 'human', class: 'warrior' });

		const [res1, res2] = await Promise.all([
			GET(
				createRequestEvent({
					method: 'GET',
					url: '/api/character/stat-boost-points',
					cookies
				})
			),
			GET(
				createRequestEvent({
					method: 'GET',
					url: '/api/character/stat-boost-points',
					cookies
				})
			)
		]);

		expect(res1.status).toBe(200);
		expect(res2.status).toBe(200);
		const body = await res1.json();
		expect(body.baseStats).toEqual({
			strength: 10,
			dexterity: 10,
			constitution: 10,
			intelligence: 10,
			wisdom: 10,
			charisma: 10
		});
		expect(body.availableLevelPoints).toBe(1);
		expect(await testDb.db.select().from(creatureStats)).toHaveLength(1);
	});
});
