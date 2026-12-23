import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { eq } from 'drizzle-orm';

const toastMocks = vi.hoisted(() => ({
	success: vi.fn(),
	error: vi.fn(),
	info: vi.fn()
}));

vi.mock('svelte-sonner', () => ({ toast: toastMocks }));
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn().mockResolvedValue(undefined) }));

import { completeHabitAction } from '$lib/client/habitActions';
import { POST as completeHabit } from '../../routes/api/habits/[id]/complete/+server';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedUser, seedCreature, seedHabit } from '../db/fixtures';
import { createRequestEvent } from '../helpers/requestEvent';
import { clearRateLimitStore } from '$lib/server/rateLimit';
import { habitCompletion, user, userMilestone } from '$lib/server/db/schema';

describe('completeHabitAction milestone toast', () => {
	let testDb: TestDb;
	const originalFetch = globalThis.fetch;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
		clearRateLimitStore();
		toastMocks.success.mockClear();
		toastMocks.error.mockClear();
		toastMocks.info.mockClear();
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-01-10T12:00:00Z'));
	});

	afterEach(() => {
		globalThis.fetch = originalFetch;
		vi.useRealTimers();
		testDb.close();
	});

	it('tells the player what they unlocked and how much Gold it paid', async () => {
		const userRecord = await seedUser(testDb.db, {
			timezone: 'UTC',
			activeDays: 2,
			lastActiveDate: '2026-01-09'
		});
		await seedCreature(testDb.db, userRecord.id, { gold: 0 });
		const walk = await seedHabit(testDb.db, userRecord.id, { startDate: '2026-01-01' });

		globalThis.fetch = (async (input: string | URL | Request) => {
			const url =
				typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
			const match = url.match(/\/api\/habits\/([^/]+)\/complete/);
			if (!match) throw new Error(`Unexpected fetch ${url}`);
			return completeHabit(
				createRequestEvent({
					method: 'POST',
					url,
					params: { id: match[1] },
					user: userRecord
				})
			);
		}) as unknown as typeof fetch;

		const result = await completeHabitAction(walk.id);

		expect(result).toBe(true);
		const messages = toastMocks.success.mock.calls.map(([message]) => String(message));
		expect(
			messages.some(
				(message) =>
					message.includes('Milestone unlocked') &&
					message.includes('First Steps') &&
					message.includes('3 active days') &&
					message.includes('25 Gold')
			)
		).toBe(true);

		const [updatedUser] = await testDb.db
			.select()
			.from(user)
			.where(eq(user.id, userRecord.id));
		expect(updatedUser.activeDays).toBe(3);
		expect(await testDb.db.select().from(userMilestone)).toHaveLength(1);
		expect(
			await testDb.db
				.select()
				.from(habitCompletion)
				.where(eq(habitCompletion.habitId, walk.id))
		).toHaveLength(1);
	});

	it('shows the daily limit message instead of Gained 0 XP and still shows milestone toasts', async () => {
		const userRecord = await seedUser(testDb.db, {
			timezone: 'UTC',
			activeDays: 2,
			lastActiveDate: '2026-01-09',
			rewardDate: '2026-01-10',
			rewardedCompletions: 10
		});
		await seedCreature(testDb.db, userRecord.id, { gold: 0 });
		const walk = await seedHabit(testDb.db, userRecord.id, { startDate: '2026-01-01' });

		globalThis.fetch = (async (input: string | URL | Request) => {
			const url =
				typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
			const match = url.match(/\/api\/habits\/([^/]+)\/complete/);
			if (!match) throw new Error(`Unexpected fetch ${url}`);
			return completeHabit(
				createRequestEvent({
					method: 'POST',
					url,
					params: { id: match[1] },
					user: userRecord
				})
			);
		}) as unknown as typeof fetch;

		const result = await completeHabitAction(walk.id);
		expect(result).toBe(true);

		const messages = toastMocks.success.mock.calls.map(([message]) => String(message));
		expect(messages.some((message) => /gained 0 xp/i.test(message))).toBe(false);
		expect(
			messages.some(
				(message) =>
					/habit completed/i.test(message) &&
					/daily limit of 10 rewarded habits has been reached/i.test(message)
			)
		).toBe(true);
		expect(
			messages.some(
				(message) => message.includes('Milestone unlocked') && message.includes('First Steps')
			)
		).toBe(true);

		const [completion] = await testDb.db
			.select()
			.from(habitCompletion)
			.where(eq(habitCompletion.habitId, walk.id));
		expect(completion.experienceEarned).toBe(0);
	});

	it('shows earned XP and Gold for a rewarded completion', async () => {
		const userRecord = await seedUser(testDb.db, { timezone: 'UTC' });
		await seedCreature(testDb.db, userRecord.id, { gold: 0 });
		const walk = await seedHabit(testDb.db, userRecord.id, {
			difficulty: 'easy',
			startDate: '2026-01-01'
		});

		globalThis.fetch = (async (input: string | URL | Request) => {
			const url =
				typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
			const match = url.match(/\/api\/habits\/([^/]+)\/complete/);
			if (!match) throw new Error(`Unexpected fetch ${url}`);
			return completeHabit(
				createRequestEvent({
					method: 'POST',
					url,
					params: { id: match[1] },
					user: userRecord
				})
			);
		}) as unknown as typeof fetch;

		await completeHabitAction(walk.id);

		expect(toastMocks.success).toHaveBeenCalledWith(expect.stringContaining('Gained 10 XP and 5 Gold'));
	});

	it('formats large Gold amounts with separators', async () => {
		globalThis.fetch = async () =>
			Response.json({
				experienceEarned: 10,
				newLevel: 1,
				previousLevel: 1,
				milestoneGoldEarned: 2275,
				unlockedMilestones: [{ name: 'Year of Habits', days: 365, gold: 1000 }]
			});

		await completeHabitAction('habit-1');

		expect(toastMocks.success).toHaveBeenCalledWith(expect.stringContaining('+2,275 Gold'));
	});

	it('describes boss hits and results inside the habit toast and never exceeds three toasts', async () => {
		globalThis.fetch = async () =>
			Response.json({
				experienceEarned: 20,
				goldEarned: 10,
				newLevel: 2,
				previousLevel: 1,
				boss: {
					bossName: 'Ironhorn the Minotaur',
					damage: 102,
					remainingHealth: 248,
					result: null,
					rewards: null
				}
			});
		await completeHabitAction('habit-1');
		expect(toastMocks.success).toHaveBeenLastCalledWith('Gained 20 XP and 10 Gold!', {
			description: 'Ironhorn the Minotaur takes 102 damage! 248 health left.'
		});

		globalThis.fetch = async () =>
			Response.json({
				experienceEarned: 20,
				goldEarned: 10,
				newLevel: 3,
				previousLevel: 1,
				milestoneGoldEarned: 25,
				unlockedMilestones: [{ name: 'First Steps', days: 3, gold: 25 }],
				boss: {
					bossName: 'Ironhorn the Minotaur',
					damage: 102,
					remainingHealth: 0,
					result: 'won',
					rewards: { xp: 150, gold: 100 }
				}
			});
		toastMocks.success.mockClear();
		await completeHabitAction('habit-2');
		expect(toastMocks.success).toHaveBeenCalledTimes(3);
		expect(toastMocks.success).toHaveBeenLastCalledWith('Gained 20 XP and 10 Gold!', {
			description:
				'Ironhorn the Minotaur takes 102 damage and is defeated! +150 XP and +100 Gold.'
		});

		globalThis.fetch = async () =>
			Response.json({
				experienceEarned: 20,
				goldEarned: 10,
				newLevel: 1,
				previousLevel: 1,
				boss: {
					bossName: 'Ironhorn the Minotaur',
					damage: 0,
					remainingHealth: 248,
					result: 'lost',
					rewards: { xp: 50, gold: 25 }
				}
			});
		await completeHabitAction('habit-3');
		expect(toastMocks.success).toHaveBeenCalledWith('Gained 20 XP and 10 Gold!', {
			description: 'Your fight with Ironhorn the Minotaur has ended. +50 XP and +25 Gold.'
		});
	});

	it('mentions a newly ready boss skill charge in the habit toast', async () => {
		globalThis.fetch = async () =>
			Response.json({
				experienceEarned: 20,
				goldEarned: 10,
				newLevel: 1,
				previousLevel: 1,
				boss: {
					bossName: 'Ironhorn the Minotaur',
					damage: 102,
					remainingHealth: 248,
					result: null,
					rewards: null,
					skillChargeReady: true
				}
			});
		await completeHabitAction('habit-charge');
		expect(toastMocks.success).toHaveBeenLastCalledWith('Gained 20 XP and 10 Gold!', {
			description:
				'Ironhorn the Minotaur takes 102 damage! 248 health left. Your class skill is charged.'
		});
	});
});
