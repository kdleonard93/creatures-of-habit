import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { POST as completeHabit } from '../../routes/api/habits/[id]/complete/+server';
import { POST as createHabit } from '../../routes/api/habits/+server';
import { DELETE as archiveHabit } from '../../routes/api/habits/[id]/+server';
import { DELETE as permanentlyDeleteHabit } from '../../routes/api/habits/[id]/permanent-delete/+server';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedUser, seedCreature, seedHabit } from '../db/fixtures';
import { createRequestEvent } from '../helpers/requestEvent';
import { clearRateLimitStore } from '$lib/server/rateLimit';
import {
	creature,
	habit,
	habitCompletion,
	habitFrequency,
	notification,
	user,
	userMilestone,
	userPreferences
} from '$lib/server/db/schema';
import { ACTIVE_DAY_MILESTONES } from '$lib/shared/milestones';

function setUtcMidday(day: string) {
	vi.setSystemTime(new Date(`${day}T12:00:00Z`));
}

describe('habit completion active-day milestones', () => {
	let testDb: TestDb;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
		clearRateLimitStore();
		vi.useFakeTimers({ toFake: ['Date'] });
		setUtcMidday('2026-01-10');
	});

	afterEach(() => {
		vi.useRealTimers();
		testDb.close();
	});

	async function complete(
		habitId: string,
		userRecord: { id: string; timezone?: string | null }
	) {
		return completeHabit(
			createRequestEvent({
				method: 'POST',
				url: `/api/habits/${habitId}/complete`,
				params: { id: habitId },
				user: userRecord
			})
		);
	}

	async function readUser(userId: string) {
		const [row] = await testDb.db.select().from(user).where(eq(user.id, userId));
		return row;
	}

	async function readMilestones(userId: string) {
		return testDb.db
			.select()
			.from(userMilestone)
			.where(eq(userMilestone.userId, userId));
	}

	async function readNotifications(userId: string) {
		return testDb.db
			.select()
			.from(notification)
			.where(and(eq(notification.userId, userId), eq(notification.type, 'achievement')));
	}

	async function readCreature(userId: string) {
		const [row] = await testDb.db.select().from(creature).where(eq(creature.userId, userId));
		return row;
	}

	it('counts several habits completed on one day as a single active day', async () => {
		const userRecord = await seedUser(testDb.db, { timezone: 'UTC' });
		await seedCreature(testDb.db, userRecord.id, { gold: 0 });
		const first = await seedHabit(testDb.db, userRecord.id, { title: 'Walk', startDate: '2026-01-01' });
		const second = await seedHabit(testDb.db, userRecord.id, { title: 'Read', startDate: '2026-01-01' });

		const firstResponse = await complete(first.id, userRecord);
		const secondResponse = await complete(second.id, userRecord);

		expect(firstResponse.status).toBe(200);
		expect(secondResponse.status).toBe(200);
		expect((await firstResponse.json()).activeDays).toBe(1);
		expect((await secondResponse.json()).activeDays).toBe(1);

		const updated = await readUser(userRecord.id);
		expect(updated.activeDays).toBe(1);
		expect(updated.lastActiveDate).toBe('2026-01-10');
		expect(await readMilestones(userRecord.id)).toHaveLength(0);
	});

	it('never lowers the count on missed days or after archiving and permanently deleting a habit', async () => {
		const userRecord = await seedUser(testDb.db, {
			timezone: 'UTC',
			activeDays: 2,
			lastActiveDate: '2026-01-01'
		});
		await seedCreature(testDb.db, userRecord.id, { gold: 0 });
		const first = await seedHabit(testDb.db, userRecord.id, { startDate: '2026-01-01' });

		// Four missed days still move the count up by one when the next active day arrives.
		const response = await complete(first.id, userRecord);
		expect(response.status).toBe(200);
		expect((await response.json()).unlockedMilestones.map((m: { key: string }) => m.key)).toEqual([
			'active_days_3'
		]);
		expect((await readUser(userRecord.id)).activeDays).toBe(3);

		const archiveResponse = await archiveHabit(
			createRequestEvent({
				method: 'DELETE',
				url: `/api/habits/${first.id}`,
				params: { id: first.id },
				user: userRecord
			})
		);
		expect(archiveResponse.status).toBe(200);

		const deleteResponse = await permanentlyDeleteHabit(
			createRequestEvent({
				method: 'DELETE',
				url: `/api/habits/${first.id}/permanent-delete`,
				params: { id: first.id },
				user: userRecord
			})
		);
		expect(deleteResponse.status).toBe(200);
		expect(await testDb.db.select().from(habitCompletion)).toHaveLength(0);

		const afterDelete = await readUser(userRecord.id);
		expect(afterDelete.activeDays).toBe(3);
		expect(afterDelete.lastActiveDate).toBe('2026-01-10');
		expect((await readMilestones(userRecord.id)).map((row) => row.milestoneKey)).toEqual([
			'active_days_3'
		]);
	});

	it('cannot earn milestones faster by creating, completing, and deleting habits repeatedly in one day', async () => {
		const userRecord = await seedUser(testDb.db, { timezone: 'UTC' });
		await seedCreature(testDb.db, userRecord.id, { gold: 0 });

		for (let i = 0; i < 4; i++) {
			const createResponse = await createHabit(
				createRequestEvent({
					method: 'POST',
					url: '/api/habits',
					user: userRecord,
					body: {
						title: `Temporary ${i}`,
						difficulty: 'easy',
						frequency: 'daily',
						startDate: '2026-01-10'
					}
				})
			);
			expect(createResponse.status).toBe(200);
			const { habit: created } = (await createResponse.json()) as { habit: { id: string } };

			const completeResponse = await complete(created.id, userRecord);
			expect(completeResponse.status).toBe(200);

			const archiveResponse = await archiveHabit(
				createRequestEvent({
					method: 'DELETE',
					url: `/api/habits/${created.id}`,
					params: { id: created.id },
					user: userRecord
				})
			);
			expect(archiveResponse.status).toBe(200);

			const deleteResponse = await permanentlyDeleteHabit(
				createRequestEvent({
					method: 'DELETE',
					url: `/api/habits/${created.id}/permanent-delete`,
					params: { id: created.id },
					user: userRecord
				})
			);
			expect(deleteResponse.status).toBe(200);
		}

		const updated = await readUser(userRecord.id);
		expect(updated.activeDays).toBe(1);
		expect(await readMilestones(userRecord.id)).toHaveLength(0);
		const [creatureRow] = await testDb.db
			.select()
			.from(creature)
			.where(eq(creature.userId, userRecord.id));
		expect(creatureRow.gold).toBe(4 * 5);
	});

	it('pays each milestone exactly once, including with two completions at the same moment', async () => {
		const userRecord = await seedUser(testDb.db, {
			timezone: 'UTC',
			activeDays: 2,
			lastActiveDate: '2026-01-09'
		});
		await seedCreature(testDb.db, userRecord.id, { gold: 0 });
		const first = await seedHabit(testDb.db, userRecord.id, { startDate: '2026-01-01' });
		const second = await seedHabit(testDb.db, userRecord.id, { startDate: '2026-01-01' });

		const responses = await Promise.all([complete(first.id, userRecord), complete(second.id, userRecord)]);
		const bodies = await Promise.all(responses.map((response) => response.json()));

		expect(responses.map((response) => response.status)).toEqual([200, 200]);
		expect(bodies.filter((body) => body.unlockedMilestones.length > 0)).toHaveLength(1);

		const updatedUser = await readUser(userRecord.id);
		expect(updatedUser.activeDays).toBe(3);

		const milestones = await readMilestones(userRecord.id);
		expect(milestones).toHaveLength(1);
		expect(milestones[0].milestoneKey).toBe('active_days_3');

		const habitGoldTotal = bodies.reduce((sum, body) => sum + body.goldEarned, 0);
		const milestoneGoldTotal = bodies.reduce((sum, body) => sum + body.milestoneGoldEarned, 0);
		expect(milestoneGoldTotal).toBe(25);

		const updatedCreature = await readCreature(userRecord.id);
		expect(updatedCreature.gold).toBe(habitGoldTotal + 25);
		const achievementNotifications = await readNotifications(userRecord.id);
		expect(achievementNotifications).toHaveLength(1);
	});

	it('changes nothing when a completion is rejected or fails inside the transaction', async () => {
		const userRecord = await seedUser(testDb.db, {
			timezone: 'UTC',
			activeDays: 2,
			lastActiveDate: '2026-01-09'
		});
		await seedCreature(testDb.db, userRecord.id, { gold: 0 });
		const archived = await seedHabit(testDb.db, userRecord.id, {
			isArchived: true,
			startDate: '2026-01-01'
		});
		const [mondayOnly] = await testDb.db
			.insert(habitFrequency)
			.values({ name: 'custom', days: JSON.stringify([1]) })
			.returning();
		const notScheduled = await seedHabit(testDb.db, userRecord.id, {
			frequencyId: mondayOnly.id,
			startDate: '2026-01-01'
		});

		const archivedResponse = await complete(archived.id, userRecord);
		expect(archivedResponse.status).toBe(400);
		const notScheduledResponse = await complete(notScheduled.id, userRecord);
		expect(notScheduledResponse.status).toBe(400);

		// 2026-01-10 is a Saturday, so the Monday custom habit is rejected.
		expect(await testDb.db.select().from(habitCompletion)).toHaveLength(0);
		expect(await readMilestones(userRecord.id)).toHaveLength(0);
		expect(await readNotifications(userRecord.id)).toHaveLength(0);
		expect((await readCreature(userRecord.id)).gold).toBe(0);
		expect((await readUser(userRecord.id)).activeDays).toBe(2);
		expect((await readUser(userRecord.id)).lastActiveDate).toBe('2026-01-09');

		// Missing creature fails after the active-day and milestone writes, rolling them all back.
		const incompleteUser = await seedUser(testDb.db, {
			email: 'broken@example.com',
			username: 'brokenuser',
			timezone: 'UTC',
			activeDays: 2,
			lastActiveDate: '2026-01-09'
		});
		const orphanHabit = await seedHabit(testDb.db, incompleteUser.id, { startDate: '2026-01-01' });
		const failedResponse = await complete(orphanHabit.id, incompleteUser);
		expect(failedResponse.status).toBe(500);

		const brokenUser = await readUser(incompleteUser.id);
		expect(brokenUser.activeDays).toBe(2);
		expect(brokenUser.lastActiveDate).toBe('2026-01-09');
		expect(await readMilestones(incompleteUser.id)).toHaveLength(0);
		expect(await readNotifications(incompleteUser.id)).toHaveLength(0);
		expect(
			await testDb.db
				.select()
				.from(habitCompletion)
				.where(eq(habitCompletion.userId, incompleteUser.id))
		).toHaveLength(0);
	});

	it('awards all previously passed milestones at once with combined Gold and one inbox item', async () => {
		const userRecord = await seedUser(testDb.db, {
			timezone: 'UTC',
			activeDays: 13,
			lastActiveDate: '2026-01-05'
		});
		await seedCreature(testDb.db, userRecord.id, { gold: 10 });
		const walk = await seedHabit(testDb.db, userRecord.id, {
			difficulty: 'easy',
			startDate: '2026-01-01'
		});

		const response = await complete(walk.id, userRecord);
		expect(response.status).toBe(200);
		const body = await response.json();

		expect(body.activeDays).toBe(14);
		expect(body.unlockedMilestones.map((m: { key: string }) => m.key)).toEqual([
			'active_days_3',
			'active_days_7',
			'active_days_14'
		]);
		expect(body.milestoneGoldEarned).toBe(25 + 50 + 75);
		expect(body.newGold).toBe(10 + body.goldEarned + 150);

		const rows = await readMilestones(userRecord.id);
		expect(rows.map((row) => row.milestoneKey).sort()).toEqual([
			'active_days_14',
			'active_days_3',
			'active_days_7'
		]);
		expect((await readCreature(userRecord.id)).gold).toBe(body.newGold);

		const inbox = await readNotifications(userRecord.id);
		expect(inbox).toHaveLength(1);
		expect(inbox[0].type).toBe('achievement');
		expect(inbox[0].title).toContain('3 milestones');
		expect(inbox[0].body).toContain('First Steps');
		expect(inbox[0].body).toContain('Weekly Rhythm');
		expect(inbox[0].body).toContain('Fortnight Focus');
		expect(inbox[0].body).toContain('150 Gold');
	});

	it.each([
		[45, 4, 275, '275 Gold'],
		[400, 8, 2275, '2,275 Gold']
	])(
		'awards an existing user with %i days on the next new active day, not later the same day',
		async (activeDays, badges, gold, goldText) => {
			const userRecord = await seedUser(testDb.db, {
				timezone: 'UTC',
				activeDays,
				lastActiveDate: '2026-01-10'
			});
			await seedCreature(testDb.db, userRecord.id, { gold: 0 });
			const walk = await seedHabit(testDb.db, userRecord.id, { startDate: '2026-01-01' });

			const sameDay = await (await complete(walk.id, userRecord)).json();
			expect(sameDay.activeDays).toBe(activeDays);
			expect(sameDay.unlockedMilestones).toEqual([]);

			setUtcMidday('2026-01-11');
			const nextDay = await (await complete(walk.id, userRecord)).json();
			expect(nextDay.unlockedMilestones).toHaveLength(badges);
			expect(nextDay.milestoneGoldEarned).toBe(gold);

			const inbox = await readNotifications(userRecord.id);
			expect(inbox).toHaveLength(1);
			expect(inbox[0].body).toContain(goldText);
		}
	);

	it('pays the 365-day milestone 1,000 Gold', async () => {
		const userRecord = await seedUser(testDb.db, {
			timezone: 'UTC',
			activeDays: 364,
			lastActiveDate: '2026-01-09'
		});
		await seedCreature(testDb.db, userRecord.id, { gold: 0 });
		await testDb.db.insert(userMilestone).values(
			ACTIVE_DAY_MILESTONES.slice(0, 7).map((milestone) => ({
				userId: userRecord.id,
				milestoneKey: milestone.key
			}))
		);
		const walk = await seedHabit(testDb.db, userRecord.id, { startDate: '2026-01-01' });

		const response = await complete(walk.id, userRecord);
		const body = await response.json();

		expect(body.unlockedMilestones).toMatchObject([
			{ key: 'active_days_365', days: 365, gold: 1000 }
		]);
		expect(body.milestoneGoldEarned).toBe(1000);
		expect((await readCreature(userRecord.id)).gold).toBe(body.goldEarned + 1000);
	});

	it('still awards the badge and Gold when in-app notifications are off', async () => {
		const userRecord = await seedUser(testDb.db, {
			timezone: 'UTC',
			activeDays: 2,
			lastActiveDate: '2026-01-09'
		});
		await seedCreature(testDb.db, userRecord.id, { gold: 0 });
		await testDb.db.insert(userPreferences).values({
			userId: userRecord.id,
			inAppNotifications: 0
		});
		const walk = await seedHabit(testDb.db, userRecord.id, { startDate: '2026-01-01' });

		const response = await complete(walk.id, userRecord);
		const body = await response.json();

		expect(body.unlockedMilestones).toHaveLength(1);
		expect((await readMilestones(userRecord.id)).map((row) => row.milestoneKey)).toEqual([
			'active_days_3'
		]);
		expect((await readCreature(userRecord.id)).gold).toBe(body.goldEarned + 25);
		expect(await readNotifications(userRecord.id)).toHaveLength(0);
	});

	it('follows the saved time zone and never counts an earlier day twice after traveling west', async () => {
		const userRecord = await seedUser(testDb.db, {
			timezone: 'America/Chicago',
			activeDays: 2,
			lastActiveDate: '2026-01-09'
		});
		await seedCreature(testDb.db, userRecord.id, { gold: 0 });
		const first = await seedHabit(testDb.db, userRecord.id, { startDate: '2026-01-01' });
		const second = await seedHabit(testDb.db, userRecord.id, { startDate: '2026-01-01' });

		// 2026-01-11T02:00Z is still 2026-01-10 in America/Chicago.
		vi.setSystemTime(new Date('2026-01-11T02:00:00Z'));
		const firstResponse = await complete(first.id, {
			...userRecord,
			timezone: 'America/Chicago'
		});
		expect(firstResponse.status).toBe(200);
		const firstBody = await firstResponse.json();
		expect(firstBody.completion.completedAt).toBe('2026-01-10');
		expect(firstBody.activeDays).toBe(3);
		expect(firstBody.unlockedMilestones).toMatchObject([{ key: 'active_days_3' }]);

		let updated = await readUser(userRecord.id);
		expect(updated.activeDays).toBe(3);
		expect(updated.lastActiveDate).toBe('2026-01-10');

		// Traveling west makes the local date 2026-01-09 while last_active_date is 2026-01-10.
		await testDb.db
			.update(user)
			.set({ timezone: 'America/Los_Angeles' })
			.where(eq(user.id, userRecord.id));
		vi.setSystemTime(new Date('2026-01-10T02:00:00Z'));
		const secondResponse = await complete(second.id, {
			...userRecord,
			timezone: 'America/Los_Angeles'
		});
		expect(secondResponse.status).toBe(200);
		const secondBody = await secondResponse.json();
		expect(secondBody.completion.completedAt).toBe('2026-01-09');
		expect(secondBody.activeDays).toBe(3);
		expect(secondBody.unlockedMilestones).toEqual([]);
		expect(secondBody.milestoneGoldEarned).toBe(0);

		updated = await readUser(userRecord.id);
		expect(updated.activeDays).toBe(3);
		expect(updated.lastActiveDate).toBe('2026-01-10');
		expect(await readMilestones(userRecord.id)).toHaveLength(1);
		expect(await readNotifications(userRecord.id)).toHaveLength(1);
	});

	it('defines all eight decisions with the exact Gold amounts', () => {
		expect(
			ACTIVE_DAY_MILESTONES.map(({ key, days, gold }) => ({ key, days, gold }))
		).toEqual([
			{ key: 'active_days_3', days: 3, gold: 25 },
			{ key: 'active_days_7', days: 7, gold: 50 },
			{ key: 'active_days_14', days: 14, gold: 75 },
			{ key: 'active_days_30', days: 30, gold: 125 },
			{ key: 'active_days_60', days: 60, gold: 200 },
			{ key: 'active_days_100', days: 100, gold: 300 },
			{ key: 'active_days_180', days: 180, gold: 500 },
			{ key: 'active_days_365', days: 365, gold: 1000 }
		]);
	});
});
