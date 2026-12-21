import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { DELETE, GET, PATCH } from '../../routes/api/notifications/inbox/+server';
import { POST as completeHabitPost } from '../../routes/api/habits/[id]/complete/+server';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedUser, seedCreature, seedHabit } from '../db/fixtures';
import { createRequestEvent } from '../helpers/requestEvent';
import { clearRateLimitStore } from '$lib/server/rateLimit';
import { notification, userPreferences } from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';

describe('/api/notifications/inbox (real handlers)', () => {
	let testDb: TestDb;
	let owner: Awaited<ReturnType<typeof seedUser>>;
	let other: Awaited<ReturnType<typeof seedUser>>;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
		clearRateLimitStore();
		owner = await seedUser(testDb.db, { emailVerified: true });
		other = await seedUser(testDb.db, {
			email: 'other@example.com',
			username: 'otheruser',
			emailVerified: true
		});
	});

	afterEach(() => {
		testDb.close();
	});

	it('returns 401 when unauthenticated', async () => {
		const getRes = await GET(createRequestEvent({ url: '/api/notifications/inbox', user: null }));
		expect(getRes.status).toBe(401);

		const patchRes = await PATCH(
			createRequestEvent({
				method: 'PATCH',
				url: '/api/notifications/inbox',
				user: null,
				body: { markAllRead: true }
			})
		);
		expect(patchRes.status).toBe(401);

		const deleteRes = await DELETE(
			createRequestEvent({
				method: 'DELETE',
				url: '/api/notifications/inbox',
				user: null,
				body: { clearAll: true }
			})
		);
		expect(deleteRes.status).toBe(401);
	});

	it('returns unread-first notifications scoped to the caller and hides inbox when in-app is disabled', async () => {
		const habitRow = await seedHabit(testDb.db, owner.id, { title: 'Morning Run' });

		await testDb.db.insert(notification).values([
			{
				userId: owner.id,
				type: 'habit_nudge',
				habitId: habitRow.id,
				title: 'Read earlier',
				body: 'Already seen',
				readAt: '2026-06-15T10:00:00.000Z',
				createdAt: '2026-06-15 10:00:00'
			},
			{
				userId: owner.id,
				type: 'habit_nudge',
				habitId: habitRow.id,
				title: 'Unread nudge',
				body: 'Jump back in today!',
				readAt: null,
				createdAt: '2026-06-15 09:00:00'
			},
			{
				userId: owner.id,
				type: 'habit_nudge_email',
				habitId: null,
				dedupeKey: `habit_nudge_email:${owner.id}:2026-06-15`,
				title: 'Internal email marker',
				body: JSON.stringify({ habitIds: [habitRow.id] }),
				readAt: '2026-06-15T18:00:00.000Z',
				createdAt: '2026-06-15 18:00:00'
			},
			{
				userId: other.id,
				type: 'habit_nudge',
				habitId: null,
				title: 'Other user secret',
				body: 'Should not appear',
				readAt: null
			}
		]);

		const res = await GET(createRequestEvent({ url: '/api/notifications/inbox', user: owner }));
		expect(res.status).toBe(200);
		const body = await res.json();
		expect(body.inAppEnabled).toBe(true);
		expect(body.unreadCount).toBe(1);
		expect(body.notifications).toHaveLength(2);
		// Unread comes first even with earlier createdAt
		expect(body.notifications[0].title).toBe('Unread nudge');
		expect(body.notifications[1].title).toBe('Read earlier');

		// Disable in-app notifications
		await testDb.db.insert(userPreferences).values({
			userId: owner.id,
			inAppNotifications: 0
		});
		const disabledRes = await GET(
			createRequestEvent({ url: '/api/notifications/inbox', user: owner })
		);
		const disabledBody = await disabledRes.json();
		expect(disabledBody).toEqual({ notifications: [], unreadCount: 0, inAppEnabled: false });
	});

	it('marks one or all notifications read, enforces ownership, and validates input', async () => {
		const [n1, n2] = await testDb.db
			.insert(notification)
			.values([
				{ userId: owner.id, type: 'habit_nudge', title: 'N1', body: 'Body 1' },
				{ userId: owner.id, type: 'habit_nudge', title: 'N2', body: 'Body 2' }
			])
			.returning();
		const [otherNotification] = await testDb.db
			.insert(notification)
			.values([{ userId: other.id, type: 'habit_nudge', title: 'Other', body: 'Body' }])
			.returning();

		// Invalid body -> 400
		const badRes = await PATCH(
			createRequestEvent({
				method: 'PATCH',
				url: '/api/notifications/inbox',
				user: owner,
				body: {}
			})
		);
		expect(badRes.status).toBe(400);

		// Another user's notification -> 404
		const forbiddenRes = await PATCH(
			createRequestEvent({
				method: 'PATCH',
				url: '/api/notifications/inbox',
				user: owner,
				body: { id: otherNotification.id }
			})
		);
		expect(forbiddenRes.status).toBe(404);

		// Mark single read -> 200
		const singleRes = await PATCH(
			createRequestEvent({
				method: 'PATCH',
				url: '/api/notifications/inbox',
				user: owner,
				body: { id: n1.id }
			})
		);
		expect(singleRes.status).toBe(200);
		expect(await singleRes.json()).toEqual({ updated: 1, unreadCount: 1 });

		// Idempotent repeat -> updated 0
		const repeatRes = await PATCH(
			createRequestEvent({
				method: 'PATCH',
				url: '/api/notifications/inbox',
				user: owner,
				body: { id: n1.id }
			})
		);
		expect(repeatRes.status).toBe(200);
		expect(await repeatRes.json()).toEqual({ updated: 0, unreadCount: 1 });

		// Mark all read -> marks n2 only, leaves other user's notification unread
		const allRes = await PATCH(
			createRequestEvent({
				method: 'PATCH',
				url: '/api/notifications/inbox',
				user: owner,
				body: { markAllRead: true }
			})
		);
		expect(allRes.status).toBe(200);
		expect(await allRes.json()).toEqual({ updated: 1, unreadCount: 0 });

		const [updatedN2] = await testDb.db
			.select()
			.from(notification)
			.where(eq(notification.id, n2.id));
		expect(updatedN2.readAt).toBeTruthy();

		const [stillUnreadOther] = await testDb.db
			.select()
			.from(notification)
			.where(eq(notification.id, otherNotification.id));
		expect(stillUnreadOther.readAt).toBeNull();
	});

	it('soft-dismisses individual or all inbox notifications while keeping rows in DB for dedupe', async () => {
		const [nRead, nUnread] = await testDb.db
			.insert(notification)
			.values([
				{
					userId: owner.id,
					type: 'habit_nudge',
					dedupeKey: `habit_nudge:${owner.id}:2026-06-15:h1`,
					title: 'Read nudge',
					body: 'Already read',
					readAt: '2026-06-15T18:05:00.000Z'
				},
				{
					userId: owner.id,
					type: 'habit_nudge',
					dedupeKey: `habit_nudge:${owner.id}:2026-06-15:h2`,
					title: 'Unread nudge',
					body: 'Fresh nudge',
					readAt: null
				}
			])
			.returning();
		const [otherRow] = await testDb.db
			.insert(notification)
			.values([{ userId: other.id, type: 'habit_nudge', title: 'Other', body: 'Body' }])
			.returning();

		// Invalid body -> 400
		const badRes = await DELETE(
			createRequestEvent({
				method: 'DELETE',
				url: '/api/notifications/inbox',
				user: owner,
				body: {}
			})
		);
		expect(badRes.status).toBe(400);

		// Another user's row -> 404
		const foreignRes = await DELETE(
			createRequestEvent({
				method: 'DELETE',
				url: '/api/notifications/inbox',
				user: owner,
				body: { id: otherRow.id }
			})
		);
		expect(foreignRes.status).toBe(404);

		// Dismiss single read notification -> hidden from GET, preserved in DB
		const dismissSingle = await DELETE(
			createRequestEvent({
				method: 'DELETE',
				url: '/api/notifications/inbox',
				user: owner,
				body: { id: nRead.id }
			})
		);
		expect(dismissSingle.status).toBe(200);
		expect(await dismissSingle.json()).toEqual({ dismissed: 1, unreadCount: 1 });

		// Idempotent repeat dismiss -> dismissed: 0
		const repeatDismiss = await DELETE(
			createRequestEvent({
				method: 'DELETE',
				url: '/api/notifications/inbox',
				user: owner,
				body: { id: nRead.id }
			})
		);
		expect(repeatDismiss.status).toBe(200);
		expect(await repeatDismiss.json()).toEqual({ dismissed: 0, unreadCount: 1 });

		const afterSingle = await (
			await GET(createRequestEvent({ url: '/api/notifications/inbox', user: owner }))
		).json();
		expect(afterSingle.notifications.map((row: { id: string }) => row.id)).toEqual([nUnread.id]);
		expect(afterSingle.unreadCount).toBe(1);

		// Clear all -> dismisses remaining unread item, marks it read, leaves other user intact
		const clearAllRes = await DELETE(
			createRequestEvent({
				method: 'DELETE',
				url: '/api/notifications/inbox',
				user: owner,
				body: { clearAll: true }
			})
		);
		expect(clearAllRes.status).toBe(200);
		expect(await clearAllRes.json()).toEqual({ dismissed: 1, unreadCount: 0 });

		const afterClear = await (
			await GET(createRequestEvent({ url: '/api/notifications/inbox', user: owner }))
		).json();
		expect(afterClear.notifications).toEqual([]);
		expect(afterClear.unreadCount).toBe(0);

		// Rows still exist in DB with dismissedAt and readAt populated so cooldown/dedupe persists
		const persistedOwnerRows = await testDb.db
			.select()
			.from(notification)
			.where(eq(notification.userId, owner.id));
		expect(persistedOwnerRows).toHaveLength(2);
		for (const row of persistedOwnerRows) {
			expect(row.dismissedAt).toBeTruthy();
			expect(row.readAt).toBeTruthy();
		}

		const [untouchedOther] = await testDb.db
			.select()
			.from(notification)
			.where(eq(notification.id, otherRow.id));
		expect(untouchedOther.dismissedAt).toBeNull();
	});

	it('completes a recently nudged habit cleanly while evaluating 24h nudge funnel tracking', async () => {
		await seedCreature(testDb.db, owner.id, { name: 'Alden' });
		const habitRow = await seedHabit(testDb.db, owner.id, {
			title: 'Daily Walk',
			startDate: '2026-01-01'
		});
		await testDb.db.insert(notification).values({
			userId: owner.id,
			type: 'habit_nudge',
			habitId: habitRow.id,
			title: 'Alden checks in',
			body: 'Ready for a quick walk?'
		});

		const res = await completeHabitPost(
			createRequestEvent({
				method: 'POST',
				url: `/api/habits/${habitRow.id}/complete`,
				params: { id: habitRow.id },
				user: owner
			})
		);
		expect(res.status).toBe(200);
		const body = await res.json();
		expect(body.success).toBe(true);
	});
});
