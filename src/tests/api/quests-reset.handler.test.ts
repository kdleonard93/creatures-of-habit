import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const envState = vi.hoisted(() => ({ dev: false }));
vi.mock('$app/environment', () => ({
	get dev() {
		return envState.dev;
	},
	building: false
}));

import { POST } from '../../routes/api/quests/reset/+server';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedUser } from '../db/fixtures';
import { createRequestEvent } from '../helpers/requestEvent';
import { questInstances, questTemplates } from '$lib/server/db/schema';
import { getDateOnlyInTimeZone } from '$lib/shared/streaks/schedule';

describe('POST /api/quests/reset (real handler)', () => {
	let testDb: TestDb;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
		envState.dev = false;
	});

	afterEach(() => {
		testDb.close();
	});

	it('returns 403 outside development mode', async () => {
		envState.dev = false;
		const user = await seedUser(testDb.db);
		const res = await POST(createRequestEvent({ method: 'POST', url: '/api/quests/reset', user }));
		expect(res.status).toBe(403);
	});

	it('returns 401 when unauthenticated in development mode', async () => {
		envState.dev = true;
		const res = await POST(
			createRequestEvent({ method: 'POST', url: '/api/quests/reset', user: null })
		);
		expect(res.status).toBe(401);
	});

	it('returns 404 when no quest exists for today and 200 when deleting today quest', async () => {
		envState.dev = true;
		const user = await seedUser(testDb.db);

		const emptyRes = await POST(
			createRequestEvent({ method: 'POST', url: '/api/quests/reset', user })
		);
		expect(emptyRes.status).toBe(404);

		const [template] = await testDb.db
			.insert(questTemplates)
			.values({ title: 'T', description: 'D', setting: 'forest', difficulty: 'easy' })
			.returning();
		await testDb.db.insert(questInstances).values({
			userId: user.id,
			templateId: template.id,
			questDate: getDateOnlyInTimeZone(new Date(), 'UTC'),
			title: 'T',
			description: 'D',
			narrative: 'N',
			status: 'available'
		});

		const resetRes = await POST(
			createRequestEvent({ method: 'POST', url: '/api/quests/reset', user })
		);
		expect(resetRes.status).toBe(200);
		expect(await testDb.db.select().from(questInstances)).toHaveLength(0);
	});
});
