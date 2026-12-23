import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import { and, asc, eq } from 'drizzle-orm';
import BossFightCard from '$lib/components/quests/BossFightCard.svelte';
import CharacterDetailsPage from '../../routes/character/details/+page.svelte';
import { load as characterLoad } from '../../routes/character/details/+page.server';
import { POST as startBossFightRoute } from '../../routes/api/quests/boss/start/+server';
import { GET as bossGet } from '../../routes/api/quests/boss/+server';
import { POST as updateTimezone } from '../../routes/api/user/timezone/+server';
import type { BossOverview } from '$lib/shared/boss';
import { POST as completeHabit } from '../../routes/api/habits/[id]/complete/+server';
import { POST as createHabit } from '../../routes/api/habits/+server';
import { PUT as updateHabit } from '../../routes/api/habits/[id]/+server';
import { DELETE as archiveHabit } from '../../routes/api/habits/[id]/+server';
import { DELETE as permanentlyDeleteHabit } from '../../routes/api/habits/[id]/permanent-delete/+server';
import { load as questsLoad } from '../../routes/quests/+page.server';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedUser, seedCreature, seedHabit } from '../db/fixtures';
import { createRequestEvent } from '../helpers/requestEvent';
import { clearRateLimitStore } from '$lib/server/rateLimit';
import {
	bossEncounter,
	bossEncounterDay,
	creature,
	creatureEquipment,
	creatureStats,
	habitCompletion,
	habitFrequency,
	questTemplates,
	user,
	userMilestone
} from '$lib/server/db/schema';
import { getLevelFromXp, getXpRequiredForLevel } from '$lib/shared/xp/calculations';
import type { CreatureStats } from '$lib/types';

const BASE_STATS: CreatureStats = {
	strength: 10,
	dexterity: 10,
	constitution: 10,
	intelligence: 10,
	wisdom: 10,
	charisma: 10
};

function setTime(iso: string) {
	vi.setSystemTime(new Date(iso));
}

describe('weekly boss fight handlers (real endpoints + migrated DB)', () => {
	let testDb: TestDb;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
		clearRateLimitStore();
		await testDb.db.insert(questTemplates).values({
			title: 'Boss Test Quest',
			description: 'Seeded quest template.',
			setting: 'forest',
			difficulty: 'easy'
		});
		vi.useFakeTimers({ toFake: ['Date'] });
	});

	afterEach(() => {
		vi.useRealTimers();
		testDb.close();
	});

	async function seedPlayer(options: {
		email?: string;
		username?: string;
		timezone?: string;
		experience?: number;
		level?: number;
		gold?: number;
		activeDays?: number;
		lastActiveDate?: string;
		rewardDate?: string;
		rewardedCompletions?: number;
		stats?: Partial<CreatureStats>;
		withCreature?: boolean;
		name?: string;
	} = {}) {
		const userRecord = await seedUser(testDb.db, {
			email: options.email ?? 'hero@example.com',
			username: options.username ?? 'hero',
			timezone: options.timezone ?? 'UTC',
			...(options.activeDays !== undefined ? { activeDays: options.activeDays } : {}),
			...(options.lastActiveDate !== undefined ? { lastActiveDate: options.lastActiveDate } : {}),
			...(options.rewardDate !== undefined ? { rewardDate: options.rewardDate } : {}),
			...(options.rewardedCompletions !== undefined
				? { rewardedCompletions: options.rewardedCompletions }
				: {})
		});
		if (options.withCreature === false) {
			return { user: userRecord, creature: null };
		}
		const creatureRecord = await seedCreature(testDb.db, userRecord.id, {
			name: options.name ?? 'Alden',
			class: 'warrior',
			race: 'human',
			experience: options.experience ?? 0,
			level: options.level ?? 1,
			gold: options.gold ?? 0
		});
		await testDb.db.insert(creatureStats).values({
			creatureId: creatureRecord.id,
			...BASE_STATS,
			...(options.stats ?? {})
		});
		return { user: userRecord, creature: creatureRecord };
	}

	async function seedDailyHabits(userId: string, count: number, startDate = '2026-01-01') {
		const rows = [];
		for (let i = 0; i < count; i++) {
			rows.push(
				await seedHabit(testDb.db, userId, {
					title: `Habit ${i}`,
					startDate
				})
			);
		}
		return rows;
	}

	async function startFight(userRecord: { id: string; username: string; timezone?: string | null }) {
		return startBossFightRoute(
			createRequestEvent({
				method: 'POST',
				url: '/api/quests/boss/start',
				user: userRecord
			})
		);
	}

	async function complete(
		habitId: string,
		userRecord: { id: string; username: string; timezone?: string | null }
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

	async function loadBossView(userRecord: {
		id: string;
		username: string;
		timezone?: string | null;
	}): Promise<BossOverview> {
		const response = await bossGet(
			createRequestEvent({
				method: 'GET',
				url: '/api/quests/boss',
				user: userRecord
			})
		);
		expect(response.status).toBe(200);
		return (await response.json()) as BossOverview;
	}

	async function readEncounter(userId: string) {
		const [row] = await testDb.db
			.select()
			.from(bossEncounter)
			.where(eq(bossEncounter.userId, userId))
			.orderBy(asc(bossEncounter.weekStart));
		return row;
	}

	async function readDays(encounterId: string) {
		return testDb.db
			.select()
			.from(bossEncounterDay)
			.where(eq(bossEncounterDay.encounterId, encounterId))
			.orderBy(asc(bossEncounterDay.day));
	}

	async function readCreature(userId: string) {
		const [row] = await testDb.db.select().from(creature).where(eq(creature.userId, userId));
		return row;
	}

	it('saves the right plan for daily, weekly, and custom habits, respects dates, and skips archived and completed-today habits', async () => {
		setTime('2026-01-05T12:00:00Z');
		const { user: userRecord } = await seedPlayer();

		const daily = await seedHabit(testDb.db, userRecord.id, {
			title: 'Daily',
			startDate: '2026-01-01'
		});
		const doneToday = await seedHabit(testDb.db, userRecord.id, {
			title: 'Done Today',
			startDate: '2026-01-01'
		});
		const [weeklyFreq] = await testDb.db
			.insert(habitFrequency)
			.values({ name: 'weekly', days: null })
			.returning();
		const weekly = await seedHabit(testDb.db, userRecord.id, {
			title: 'Weekly Wednesday',
			startDate: '2026-01-07',
			frequencyId: weeklyFreq.id
		});
		const [customFreq] = await testDb.db
			.insert(habitFrequency)
			.values({ name: 'custom', days: JSON.stringify([1, 3, 5]) })
			.returning();
		const custom = await seedHabit(testDb.db, userRecord.id, {
			title: 'Mon Wed Fri',
			startDate: '2026-01-01',
			frequencyId: customFreq.id
		});
		const future = await seedHabit(testDb.db, userRecord.id, {
			title: 'Starts Friday',
			startDate: '2026-01-09'
		});
		const tomorrow = await seedHabit(testDb.db, userRecord.id, {
			title: 'Starts Tomorrow',
			startDate: '2026-01-06'
		});
		await seedHabit(testDb.db, userRecord.id, {
			title: 'Archived',
			startDate: '2026-01-01',
			isArchived: true
		});
		await seedHabit(testDb.db, userRecord.id, {
			title: 'Inactive',
			startDate: '2026-01-01',
			isActive: false
		});
		await seedHabit(testDb.db, userRecord.id, {
			title: 'Ended',
			startDate: '2025-12-01',
			endDate: '2026-01-03'
		});
		await testDb.db.insert(habitCompletion).values({
			habitId: doneToday.id,
			userId: userRecord.id,
			completedAt: '2026-01-05',
			experienceEarned: 20
		});

		const response = await startFight(userRecord);
		expect(response.status).toBe(200);
		const body = await response.json();
		expect(body.encounter).toMatchObject({
			weekStart: '2026-01-05',
			weekEnd: '2026-01-11',
			totalPlannedHits: 26,
			bossHealth: 1820,
			bossHealthMax: 1820,
			hearts: 11,
			heartsMax: 11,
			playerHealth: 11,
			playerHealthMax: 11,
			status: 'active'
		});

		const encounter = await readEncounter(userRecord.id);
		const days = await readDays(encounter.id);
		const plannedByDay = Object.fromEntries(
			days.map((day) => [day.day, (JSON.parse(day.plannedHabitIds) as string[]).sort()])
		);
		const expectDay = (day: string, ids: string[]) =>
			expect(plannedByDay[day]).toEqual([...ids].sort());

		expectDay('2026-01-05', [daily.id, custom.id]);
		expectDay('2026-01-06', [daily.id, doneToday.id, tomorrow.id]);
		expectDay('2026-01-07', [daily.id, doneToday.id, weekly.id, custom.id, tomorrow.id]);
		expectDay('2026-01-08', [daily.id, doneToday.id, tomorrow.id]);
		expectDay('2026-01-09', [daily.id, doneToday.id, custom.id, future.id, tomorrow.id]);
		expectDay('2026-01-10', [daily.id, doneToday.id, future.id, tomorrow.id]);
		expectDay('2026-01-11', [daily.id, doneToday.id, future.id, tomorrow.id]);
		expect(days.map((day) => day.plannedHits)).toEqual([2, 3, 5, 3, 5, 4, 4]);
	});

	it('counts more than 10 habits in a day as 10 planned hits', async () => {
		setTime('2026-01-11T12:00:00Z');
		const { user: userRecord } = await seedPlayer();
		await seedDailyHabits(userRecord.id, 12, '2026-01-01');

		const response = await startFight(userRecord);
		expect(response.status).toBe(200);
		const body = await response.json();
		expect(body.encounter).toMatchObject({
			totalPlannedHits: 10,
			bossHealth: 700,
			hearts: 5
		});

		const encounter = await readEncounter(userRecord.id);
		const days = await readDays(encounter.id);
		expect(days).toHaveLength(1);
		expect(days[0]).toMatchObject({ day: '2026-01-11', plannedHits: 10 });
		expect((JSON.parse(days[0].plannedHabitIds) as string[]).length).toBe(12);
	});

	it('rejects a start with fewer than 5 planned hits and saves nothing', async () => {
		setTime('2026-01-11T12:00:00Z');
		const { user: userRecord } = await seedPlayer();
		await seedDailyHabits(userRecord.id, 4, '2026-01-01');

		const response = await startFight(userRecord);
		expect(response.status).toBe(400);
		const body = await response.json();
		expect(body.error).toContain('at least 5');
		expect(await testDb.db.select().from(bossEncounter)).toHaveLength(0);
		expect(await testDb.db.select().from(bossEncounterDay)).toHaveLength(0);
	});

	it('rejects a second fight in the same week and after changing time zones to replay an earlier week', async () => {
		setTime('2026-01-05T12:00:00Z');
		const { user: userRecord } = await seedPlayer();
		await seedDailyHabits(userRecord.id, 5);

		expect((await startFight(userRecord)).status).toBe(200);
		const second = await startFight(userRecord);
		expect(second.status).toBe(409);
		expect(await testDb.db.select().from(bossEncounter)).toHaveLength(1);

		const { user: westUser } = await seedPlayer({
			email: 'west@example.com',
			username: 'westuser',
			timezone: 'UTC'
		});
		await seedDailyHabits(westUser.id, 5);
		setTime('2026-01-12T03:00:00Z');
		expect((await startFight(westUser)).status).toBe(200);

		// Same instant in Los Angeles is still Sunday 2026-01-11 (week of 2026-01-05).
		await testDb.db
			.update(user)
			.set({ timezone: 'America/Los_Angeles' })
			.where(eq(user.id, westUser.id));
		const westResponse = await startFight({
			...westUser,
			timezone: 'America/Los_Angeles'
		});
		expect(westResponse.status).toBe(409);
		expect(
			await testDb.db.select().from(bossEncounter).where(eq(bossEncounter.userId, westUser.id))
		).toHaveLength(1);
	});

	it('lands one hit per planned completion, applies gear at hit time, and caps the bonus between 0 and 25', async () => {
		setTime('2026-01-11T12:00:00Z');
		const { user: userRecord, creature: creatureRecord } = await seedPlayer();
		const habits = await seedDailyHabits(userRecord.id, 5);
		expect((await startFight(userRecord)).status).toBe(200);

		const first = await complete(habits[0].id, userRecord);
		expect(first.status).toBe(200);
		const firstBody = await first.json();
		expect(firstBody.boss).toMatchObject({
			damage: 102,
			remainingHealth: 248,
			result: null,
			rewards: null
		});

		const duplicate = await complete(habits[0].id, userRecord);
		expect(duplicate.status).toBe(400);
		expect((await readEncounter(userRecord.id)).bossHealth).toBe(248);
		expect((await readDays((await readEncounter(userRecord.id)).id))[0].actualHits).toBe(1);

		await testDb.db.insert(creatureEquipment).values({
			creatureId: creatureRecord!.id,
			slot: 'weapon',
			itemId: 'uncommon-steel-blade',
			equipped: 1
		});
		const second = await complete(habits[1].id, userRecord);
		expect(second.status).toBe(200);
		expect(await second.json()).toMatchObject({
			boss: { damage: 103, remainingHealth: 145, result: null, rewards: null }
		});

		const low = await seedPlayer({
			email: 'low@example.com',
			username: 'lowuser',
			stats: {
				strength: 1,
				dexterity: 1,
				constitution: 1,
				intelligence: 1,
				wisdom: 1,
				charisma: 1
			}
		});
		const lowHabits = await seedDailyHabits(low.user.id, 5);
		expect((await startFight(low.user)).status).toBe(200);
		const lowResponse = await complete(lowHabits[0].id, low.user);
		expect((await lowResponse.json()).boss.damage).toBe(100);

		const high = await seedPlayer({
			email: 'high@example.com',
			username: 'highuser',
			stats: {
				strength: 40,
				dexterity: 40,
				constitution: 40,
				intelligence: 40,
				wisdom: 40,
				charisma: 40
			}
		});
		const highHabits = await seedDailyHabits(high.user.id, 5);
		expect((await startFight(high.user)).status).toBe(200);
		const highResponse = await complete(highHabits[0].id, high.user);
		expect((await highResponse.json()).boss.damage).toBe(125);
	});

	it('never lets habits created after the start hit, even when created, completed, and deleted', async () => {
		setTime('2026-01-11T12:00:00Z');
		const { user: userRecord } = await seedPlayer();
		await seedDailyHabits(userRecord.id, 5);
		expect((await startFight(userRecord)).status).toBe(200);
		const before = await readEncounter(userRecord.id);

		for (let i = 0; i < 3; i++) {
			const createdResponse = await createHabit(
				createRequestEvent({
					method: 'POST',
					url: '/api/habits',
					user: userRecord,
					body: {
						title: `Throwaway ${i}`,
						difficulty: 'easy',
						frequency: 'daily',
						startDate: '2026-01-11'
					}
				})
			);
			expect(createdResponse.status).toBe(200);
			const { habit: created } = (await createdResponse.json()) as { habit: { id: string } };
			const completion = await complete(created.id, userRecord);
			expect(completion.status).toBe(200);
			expect((await completion.json()).boss).toBeNull();
			expect(
				(
					await archiveHabit(
						createRequestEvent({
							method: 'DELETE',
							url: `/api/habits/${created.id}`,
							params: { id: created.id },
							user: userRecord
						})
					)
				).status
			).toBe(200);
			expect(
				(
					await permanentlyDeleteHabit(
						createRequestEvent({
							method: 'DELETE',
							url: `/api/habits/${created.id}/permanent-delete`,
							params: { id: created.id },
							user: userRecord
						})
					)
				).status
			).toBe(200);
		}

		const after = await readEncounter(userRecord.id);
		expect(after.bossHealth).toBe(before.bossHealth);
		expect(after.hearts).toBe(before.hearts);
		expect((await readDays(after.id))[0].actualHits).toBe(0);
	});

	it('keeps the plan, boss health, and hearts unchanged when a planned habit is edited, archived, or deleted', async () => {
		setTime('2026-01-05T12:00:00Z');
		const { user: userRecord } = await seedPlayer();
		const habits = await seedDailyHabits(userRecord.id, 5);
		expect((await startFight(userRecord)).status).toBe(200);
		const target = habits[0];
		const before = await readEncounter(userRecord.id);
		const beforeDays = await readDays(before.id);
		const beforeTodayIds = JSON.parse(beforeDays[0].plannedHabitIds) as string[];
		expect(beforeTodayIds).toContain(target.id);

		const editResponse = await updateHabit(
			createRequestEvent({
				method: 'PUT',
				url: `/api/habits/${target.id}`,
				params: { id: target.id },
				user: userRecord,
				body: {
					title: 'Edited title',
					difficulty: 'easy',
					frequency: 'daily',
					startDate: '2026-01-08'
				}
			})
		);
		expect(editResponse.status).toBe(200);
		expect(
			(
				await archiveHabit(
					createRequestEvent({
						method: 'DELETE',
						url: `/api/habits/${target.id}`,
						params: { id: target.id },
						user: userRecord
					})
				)
			).status
		).toBe(200);
		expect(
			(
				await permanentlyDeleteHabit(
					createRequestEvent({
						method: 'DELETE',
						url: `/api/habits/${target.id}/permanent-delete`,
						params: { id: target.id },
						user: userRecord
					})
				)
			).status
		).toBe(200);

		const after = await readEncounter(userRecord.id);
		expect(after.bossHealth).toBe(before.bossHealth);
		expect(after.hearts).toBe(before.hearts);
		expect(after.totalPlannedHits).toBe(before.totalPlannedHits);
		const afterDays = await readDays(after.id);
		expect(afterDays).toHaveLength(beforeDays.length);
		expect(afterDays[0].plannedHits).toBe(beforeDays[0].plannedHits);
		expect(JSON.parse(afterDays[0].plannedHabitIds) as string[]).toContain(target.id);
	});

	it('stops hitting once a day reaches its planned hit cap even if more planned habits remain', async () => {
		setTime('2026-01-10T12:00:00Z');
		const { user: userRecord } = await seedPlayer();
		const habits = await seedDailyHabits(userRecord.id, 12);
		const started = (await (await startFight(userRecord)).json()).encounter;
		expect(started).toMatchObject({ totalPlannedHits: 20, bossHealth: 1400 });

		for (const habit of habits.slice(0, 10)) {
			const response = await complete(habit.id, userRecord);
			expect(response.status).toBe(200);
			expect((await response.json()).boss).toMatchObject({
				damage: 102,
				result: null,
				rewards: null
			});
		}
		const capped = await readEncounter(userRecord.id);
		expect(capped.bossHealth).toBe(1400 - 10 * 102);
		const saturday = (await readDays(capped.id)).find((day) => day.day === '2026-01-10');
		expect(saturday).toMatchObject({ plannedHits: 10, actualHits: 10, settled: false });

		const extra = await complete(habits[10].id, userRecord);
		expect(extra.status).toBe(200);
		expect((await extra.json()).boss).toBeNull();
		const after = await readEncounter(userRecord.id);
		expect(after.bossHealth).toBe(capped.bossHealth);
		expect((await readDays(after.id)).find((day) => day.day === '2026-01-10')?.actualHits).toBe(10);
	});

	it('does not hit on a day that was already settled, even after traveling west', async () => {
		setTime('2026-01-10T12:00:00Z');
		const { user: userRecord } = await seedPlayer();
		const habits = await seedDailyHabits(userRecord.id, 5);
		expect((await startFight(userRecord)).status).toBe(200);
		for (const habit of habits.slice(0, 4)) {
			expect((await complete(habit.id, userRecord)).status).toBe(200);
		}
		const before = await readEncounter(userRecord.id);
		expect(before.bossHealth).toBe(700 - 4 * 102);

		// Sunday 05:00 UTC settles Saturday after one missed hit, then the player travels west to Saturday.
		setTime('2026-01-11T05:00:00Z');
		await loadBossView(userRecord);
		const settled = await readEncounter(userRecord.id);
		expect(settled.status).toBe('active');
		expect(settled.hearts).toBe(4);
		expect((await readDays(settled.id)).find((day) => day.day === '2026-01-10')).toMatchObject({
			settled: true,
			actualHits: 4,
			plannedHits: 5
		});

		await testDb.db
			.update(user)
			.set({ timezone: 'Pacific/Honolulu' })
			.where(eq(user.id, userRecord.id));
		const traveling = await complete(habits[4].id, {
			...userRecord,
			timezone: 'Pacific/Honolulu'
		});
		expect(traveling.status).toBe(200);
		const body = await traveling.json();
		expect(body.boss).toBeNull();
		expect(body.completion.completedAt).toBe('2026-01-10');

		const after = await readEncounter(userRecord.id);
		expect(after.bossHealth).toBe(settled.bossHealth);
		expect((await readDays(after.id)).find((day) => day.day === '2026-01-10')).toMatchObject({
			settled: true,
			actualHits: 4
		});
	});

	it('still hits over the daily reward limit and pays full boss rewards with the right level', async () => {
		setTime('2026-01-11T12:00:00Z');
		const { user: userRecord } = await seedPlayer({
			rewardDate: '2026-01-11',
			rewardedCompletions: 10
		});
		const habits = await seedDailyHabits(userRecord.id, 5);
		expect((await startFight(userRecord)).status).toBe(200);

		const first = await complete(habits[0].id, userRecord);
		expect(first.status).toBe(200);
		expect(await first.json()).toMatchObject({
			rewardLimitReached: true,
			experienceEarned: 0,
			goldEarned: 0,
			boss: { damage: 102, remainingHealth: 248, result: null, rewards: null },
			newLevel: 1,
			newGold: 0
		});

		for (const index of [1, 2]) {
			const response = await complete(habits[index].id, userRecord);
			expect(response.status).toBe(200);
			expect(await response.json()).toMatchObject({
				rewardLimitReached: true,
				experienceEarned: 0,
				goldEarned: 0
			});
		}

		const winning = await complete(habits[3].id, userRecord);
		expect(winning.status).toBe(200);
		const body = await winning.json();
		expect(body).toMatchObject({
			rewardLimitReached: true,
			experienceEarned: 0,
			goldEarned: 0,
			boss: {
				damage: 102,
				remainingHealth: 0,
				result: 'won',
				rewards: { xp: 150, gold: 100 }
			},
			newLevel: getLevelFromXp(150),
			previousLevel: 1,
			leveledUp: true,
			newGold: 100
		});
		const updated = await readCreature(userRecord.id);
		expect(updated.experience).toBe(150);
		expect(updated.level).toBe(getLevelFromXp(150));
		expect(updated.gold).toBe(100);
		expect((await readEncounter(userRecord.id)).status).toBe('won');
	});

	it('combines habit, milestone, and boss rewards in one completion and includes all in final XP, level, and Gold', async () => {
		setTime('2026-01-10T12:00:00Z');
		const { user: userRecord } = await seedPlayer({
			activeDays: 2,
			lastActiveDate: '2026-01-10',
			rewardDate: '2026-01-10',
			rewardedCompletions: 0
		});
		const [saturdayFreq] = await testDb.db
			.insert(habitFrequency)
			.values({ name: 'custom', days: JSON.stringify([6]) })
			.returning();
		const [sundayFreq] = await testDb.db
			.insert(habitFrequency)
			.values({ name: 'custom', days: JSON.stringify([0]) })
			.returning();
		const saturdayHabits = [];
		for (let i = 0; i < 4; i++) {
			saturdayHabits.push(
				await seedHabit(testDb.db, userRecord.id, {
					title: `Saturday ${i}`,
					startDate: '2026-01-01',
					frequencyId: saturdayFreq.id
				})
			);
		}
		const sundayHabit = await seedHabit(testDb.db, userRecord.id, {
			title: 'Sunday',
			startDate: '2026-01-01',
			frequencyId: sundayFreq.id
		});
		expect((await startFight(userRecord)).status).toBe(200);
		const started = await readEncounter(userRecord.id);
		expect(started.totalPlannedHits).toBe(5);

		for (const habit of saturdayHabits.slice(0, 3)) {
			const response = await complete(habit.id, userRecord);
			expect(response.status).toBe(200);
			expect((await response.json()).boss.result).toBeNull();
		}
		expect((await readEncounter(userRecord.id)).bossHealth).toBe(44);

		setTime('2026-01-11T12:00:00Z');
		const response = await complete(sundayHabit.id, userRecord);
		expect(response.status).toBe(200);
		const body = await response.json();
		expect(body).toMatchObject({
			experienceEarned: 20,
			goldEarned: 10,
			milestoneGoldEarned: 25,
			boss: {
				damage: 102,
				remainingHealth: 0,
				result: 'won',
				rewards: { xp: 150, gold: 100 }
			},
			previousLevel: getLevelFromXp(60),
			newLevel: getLevelFromXp(230),
			newGold: 165
		});

		const updated = await readCreature(userRecord.id);
		expect(updated.experience).toBe(230);
		expect(updated.level).toBe(getLevelFromXp(230));
		expect(updated.gold).toBe(165);
		const milestones = await testDb.db
			.select()
			.from(userMilestone)
			.where(
				and(eq(userMilestone.userId, userRecord.id), eq(userMilestone.milestoneKey, 'active_days_3'))
			);
		expect(milestones).toHaveLength(1);
		const days = await readDays(started.id);
		expect(days.find((day) => day.day === '2026-01-10')).toMatchObject({
			settled: true,
			actualHits: 3,
			plannedHits: 4
		});
	});

	it('settles several missed days in one load, costs health per missed hit, and settles each day once', async () => {
		setTime('2026-01-05T12:00:00Z');
		const { user: userRecord } = await seedPlayer();
		await seedDailyHabits(userRecord.id, 2);
		expect((await startFight(userRecord)).status).toBe(200);
		const started = await readEncounter(userRecord.id);
		expect(started.heartsMax).toBe(6);

		setTime('2026-01-07T12:00:00Z');
		const firstLoad = await loadBossView(userRecord);
		expect(firstLoad.state).toBe('active');
		expect(firstLoad.encounter).toMatchObject({
			hearts: 2,
			playerHealth: 4,
			playerHealthMax: 11,
			daysLeft: 5,
			todayHits: { actual: 0, planned: 2 }
		});
		let days = await readDays(started.id);
		expect(days.find((day) => day.day === '2026-01-05')?.settled).toBe(true);
		expect(days.find((day) => day.day === '2026-01-06')?.settled).toBe(true);
		expect(days.find((day) => day.day === '2026-01-07')?.settled).toBe(false);

		await loadBossView(userRecord);
		const again = await readEncounter(userRecord.id);
		expect(again.hearts).toBe(2);
		expect(again.status).toBe('active');
		days = await readDays(started.id);
		expect(days.filter((day) => day.settled)).toHaveLength(2);
	});

	it('locks in the miss allowance at the start based on effective health', async () => {
		setTime('2026-01-05T12:00:00Z');
		const frail = await seedPlayer({ stats: { constitution: 6 } });
		const sturdy = await seedPlayer({
			email: 'sturdy@example.com',
			username: 'sturdy',
			stats: { constitution: 14 }
		});
		for (const player of [frail, sturdy]) {
			await testDb.db
				.update(creature)
				.set({ class: 'wizard' })
				.where(eq(creature.id, player.creature!.id));
			await seedDailyHabits(player.user.id, 2);
		}
		await testDb.db.insert(creatureEquipment).values({
			creatureId: sturdy.creature!.id,
			slot: 'armor',
			itemId: 'common-armor',
			equipped: 1
		});
		expect((await startFight(frail.user)).status).toBe(200);
		expect((await startFight(sturdy.user)).status).toBe(200);
		// Constitution 14, plus 1 for human and 1 for Leather Armor.
		expect(await readEncounter(frail.user.id)).toMatchObject({ playerHealthMax: 4, hearts: 3 });
		expect(await readEncounter(sturdy.user.id)).toMatchObject({ playerHealthMax: 9, hearts: 5 });

		await testDb.db
			.update(creatureStats)
			.set({ constitution: 40 })
			.where(eq(creatureStats.creatureId, frail.creature!.id));
		setTime('2026-01-07T12:00:00Z');
		expect((await loadBossView(frail.user)).encounter).toMatchObject({
			status: 'lost',
			playerHealth: 0,
			playerHealthMax: 4
		});
		expect((await loadBossView(sturdy.user)).encounter).toMatchObject({ status: 'active' });
	});

	it('matches Character Details max HP during an active fight without giving back missed hits', async () => {
		setTime('2026-01-05T12:00:00Z');
		const { user: player, creature: hero } = await seedPlayer({
			level: 3,
			experience: getXpRequiredForLevel(3)
		});
		await testDb.db.update(creature).set({ class: 'cleric' }).where(eq(creature.id, hero!.id));
		await seedDailyHabits(player.id, 1);
		expect((await startFight(player)).status).toBe(200);
		expect(await readEncounter(player.id)).toMatchObject({ playerHealthMax: 18, hearts: 3, heartsMax: 3 });

		setTime('2026-01-06T12:00:00Z');
		expect((await loadBossView(player)).encounter).toMatchObject({ playerHealth: 12, hearts: 2 });
		// Older creatures can rely on XP when their stored level is missing.
		await testDb.db
			.update(creature)
			.set({ level: null, experience: getXpRequiredForLevel(5) })
			.where(eq(creature.id, hero!.id));
		await testDb.db.insert(creatureEquipment).values({
			creatureId: hero!.id,
			slot: 'armor',
			itemId: 'common-armor',
			equipped: 1
		});

		const characterData = await characterLoad(
			createRequestEvent({ url: '/character/details', user: player }) as never
		);
		const boss = await loadBossView(player);
		render(CharacterDetailsPage, {
			props: { data: { ...characterData, user: player, creatureGold: characterData.creature.gold } }
		});
		render(BossFightCard, { props: { boss } });
		expect(screen.getByText('33 max HP')).toBeInTheDocument();
		expect(screen.getByText('22 / 33 HP')).toBeInTheDocument();
		expect(await readEncounter(player.id)).toMatchObject({ playerHealthMax: 18, hearts: 2, heartsMax: 3 });
	});

	it('follows the saved time zone and traveling west neither settles early nor reopens a settled day', async () => {
		setTime('2026-01-11T20:00:00Z');
		const { user: chicagoUser } = await seedPlayer({
			timezone: 'America/Chicago'
		});
		await seedDailyHabits(chicagoUser.id, 5);
		const startResponse = await startFight(chicagoUser);
		expect(startResponse.status).toBe(200);
		const started = (await startResponse.json()).encounter;
		expect(started).toMatchObject({
			weekStart: '2026-01-05',
			weekEnd: '2026-01-11',
			totalPlannedHits: 5
		});

		// 2026-01-12T06:00Z is Monday in Chicago but still Sunday in Los Angeles.
		setTime('2026-01-12T06:00:00Z');
		await testDb.db
			.update(user)
			.set({ timezone: 'America/Los_Angeles' })
			.where(eq(user.id, chicagoUser.id));
		const laUser = { ...chicagoUser, timezone: 'America/Los_Angeles' };
		await loadBossView(laUser);
		let encounter = await readEncounter(chicagoUser.id);
		expect(encounter.status).toBe('active');
		expect(encounter.hearts).toBe(3);
		expect((await readDays(encounter.id))[0].settled).toBe(false);
		expect(await readCreature(chicagoUser.id)).toMatchObject({ experience: 0, gold: 0 });

		await testDb.db
			.update(user)
			.set({ timezone: 'America/Chicago' })
			.where(eq(user.id, chicagoUser.id));
		await loadBossView({ ...chicagoUser, timezone: 'America/Chicago' });
		encounter = await readEncounter(chicagoUser.id);
		expect(encounter.status).toBe('lost');
		expect((await readDays(encounter.id))[0]).toMatchObject({
			settled: true,
			actualHits: 0
		});
		// Loss with no hits pays nothing.
		expect(await readCreature(chicagoUser.id)).toMatchObject({ experience: 0, gold: 0 });
		const endedAt = encounter.endedAt;

		// Traveling west back to Sunday must not reopen the settled day or pay twice.
		await loadBossView(laUser);
		const afterTravel = await readEncounter(chicagoUser.id);
		expect(afterTravel.status).toBe('lost');
		expect(afterTravel.endedAt).toBe(endedAt);
		expect((await readDays(afterTravel.id))[0].settled).toBe(true);
		expect(await readCreature(chicagoUser.id)).toMatchObject({ experience: 0, gold: 0 });
	});

	it('pays a win exactly once when two completions arrive together', async () => {
		setTime('2026-01-11T12:00:00Z');
		const { user: userRecord } = await seedPlayer();
		const habits = await seedDailyHabits(userRecord.id, 5);
		expect((await startFight(userRecord)).status).toBe(200);
		for (const habit of habits.slice(0, 3)) {
			const response = await complete(habit.id, userRecord);
			expect(response.status).toBe(200);
		}
		expect((await readEncounter(userRecord.id)).bossHealth).toBe(44);

		const responses = await Promise.all([
			complete(habits[3].id, userRecord),
			complete(habits[4].id, userRecord)
		]);
		const bodies = await Promise.all(responses.map((response) => response.json()));
		expect(responses.map((response) => response.status)).toEqual([200, 200]);
		expect(bodies.filter((body) => body.boss?.result === 'won')).toHaveLength(1);
		expect(bodies.filter((body) => body.boss?.result === 'won')[0].boss.rewards).toEqual({
			xp: 150,
			gold: 100
		});
		expect(bodies.filter((body) => body.boss === null)).toHaveLength(1);

		const updated = await readCreature(userRecord.id);
		expect(updated.experience).toBe(5 * 20 + 150);
		expect(updated.gold).toBe(5 * 10 + 100);
		expect((await readEncounter(userRecord.id)).status).toBe('won');
	});

	it('pays a loss with hits exactly once when two page loads settle at the same moment', async () => {
		setTime('2026-01-11T12:00:00Z');
		const { user: userRecord } = await seedPlayer();
		const habits = await seedDailyHabits(userRecord.id, 5);
		expect((await startFight(userRecord)).status).toBe(200);
		expect((await complete(habits[0].id, userRecord)).status).toBe(200);

		setTime('2026-01-12T12:00:00Z');
		const eventA = createRequestEvent({ method: 'GET', url: '/api/quests/boss', user: userRecord });
		const eventB = createRequestEvent({ method: 'GET', url: '/api/quests/boss', user: userRecord });
		const responses = await Promise.all([bossGet(eventA), bossGet(eventB)]);
		expect(responses.map((response) => response.status)).toEqual([200, 200]);

		const encounter = await readEncounter(userRecord.id);
		expect(encounter.status).toBe('lost');
		expect(encounter.hearts).toBe(0);
		expect(encounter.endedAt).toBeTruthy();
		const updated = await readCreature(userRecord.id);
		expect(updated.experience).toBe(20 + 50);
		expect(updated.gold).toBe(10 + 25);

		// The rollover loss story and rewards stay visible alongside the new week preview.
		const rollover = await loadBossView(userRecord);
		expect(rollover).toMatchObject({
			state: 'not_started',
			encounter: {
				status: 'lost',
				rewards: { xp: 50, gold: 25 },
				daysLeft: 0
			},
			preview: { totalPlannedHits: 35 }
		});
		expect(rollover.encounter?.story.loss.length).toBeGreaterThan(0);
	});

	it('ends the fight after Sunday even when the player and the boss both have health left', async () => {
		setTime('2026-01-10T12:00:00Z');
		const { user: userRecord } = await seedPlayer();
		const habits = await seedDailyHabits(userRecord.id, 5);
		expect((await startFight(userRecord)).status).toBe(200);
		for (const day of ['2026-01-10', '2026-01-11']) {
			setTime(`${day}T12:00:00Z`);
			for (const habit of habits.slice(0, 3)) {
				expect((await complete(habit.id, userRecord)).status).toBe(200);
			}
		}
		expect((await loadBossView(userRecord)).state).toBe('active');
		const before = await readCreature(userRecord.id);

		setTime('2026-01-12T12:00:00Z');
		await loadBossView(userRecord);
		const encounter = await readEncounter(userRecord.id);
		expect(encounter).toMatchObject({ status: 'lost', hearts: 1, bossHealth: 700 - 6 * 102 });
		expect(await readCreature(userRecord.id)).toMatchObject({
			experience: before.experience + 50,
			gold: before.gold + 25
		});
	});

	it('settles by the saved time zone, not the one the request started with', async () => {
		setTime('2026-01-11T20:00:00Z');
		const { user: chicagoUser } = await seedPlayer({ timezone: 'America/Chicago' });
		await seedDailyHabits(chicagoUser.id, 5);
		expect((await startFight(chicagoUser)).status).toBe(200);

		// Monday in Chicago, still Sunday in Los Angeles, which another tab has just saved.
		setTime('2026-01-12T06:00:00Z');
		await testDb.db
			.update(user)
			.set({ timezone: 'America/Los_Angeles' })
			.where(eq(user.id, chicagoUser.id));
		expect((await loadBossView(chicagoUser)).state).toBe('active');
		expect((await readEncounter(chicagoUser.id)).status).toBe('active');
	});

	it('lands a winning Sunday hit when a westward time zone was saved after the request signed in', async () => {
		setTime('2026-01-11T20:00:00Z');
		const { user: chicagoUser } = await seedPlayer({ timezone: 'America/Chicago' });
		const habits = await seedDailyHabits(chicagoUser.id, 5);
		expect((await startFight(chicagoUser)).status).toBe(200);
		for (const habit of habits.slice(0, 3)) {
			expect((await complete(habit.id, chicagoUser)).status).toBe(200);
		}

		// Monday in Chicago, still Sunday in Los Angeles. The session still says Chicago.
		setTime('2026-01-12T06:00:00Z');
		await testDb.db
			.update(user)
			.set({ timezone: 'America/Los_Angeles' })
			.where(eq(user.id, chicagoUser.id));
		const response = await complete(habits[3].id, chicagoUser);
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({
			completion: { completedAt: '2026-01-11' },
			boss: { result: 'won', rewards: { xp: 150, gold: 100 } }
		});
		expect((await readEncounter(chicagoUser.id)).status).toBe('won');
	});

	it('refuses to settle or start on a different local day than the client expects', async () => {
		setTime('2026-01-11T12:00:00Z');
		const { user: userRecord } = await seedPlayer();
		await seedDailyHabits(userRecord.id, 5);
		expect((await startFight(userRecord)).status).toBe(200);

		// Another device saved a zone where it is already Monday, while the page still expects Sunday.
		setTime('2026-01-12T06:00:00Z');
		await testDb.db.update(user).set({ timezone: 'America/Chicago' }).where(eq(user.id, userRecord.id));
		const earlySettle = await bossGet(
			createRequestEvent({
				method: 'GET',
				url: '/api/quests/boss?today=2026-01-11',
				user: userRecord
			})
		);
		expect(earlySettle.status).toBe(409);
		expect((await readEncounter(userRecord.id)).status).toBe('active');
		expect((await readDays((await readEncounter(userRecord.id)).id))[0].settled).toBe(false);

		const earlyStart = await startBossFightRoute(
			createRequestEvent({
				method: 'POST',
				url: '/api/quests/boss/start?today=2026-01-11&weekStart=2026-01-05',
				user: userRecord
			})
		);
		expect(earlyStart.status).toBe(409);
		expect(await testDb.db.select().from(bossEncounter)).toHaveLength(1);
	});

	it('credits Sunday recovery hits before closing the fight for the ended week', async () => {
		setTime('2026-01-10T12:00:00Z');
		const { user: userRecord } = await seedPlayer();
		const [saturdayFreq] = await testDb.db
			.insert(habitFrequency)
			.values({ name: 'custom', days: JSON.stringify([6]) })
			.returning();
		const [sundayFreq] = await testDb.db
			.insert(habitFrequency)
			.values({ name: 'custom', days: JSON.stringify([0]) })
			.returning();
		const saturdayHabits = [];
		for (let i = 0; i < 4; i++) {
			saturdayHabits.push(
				await seedHabit(testDb.db, userRecord.id, {
					title: `Saturday ${i}`,
					startDate: '2026-01-01',
					frequencyId: saturdayFreq.id
				})
			);
		}
		const sundayHabit = await seedHabit(testDb.db, userRecord.id, {
			title: 'Sunday',
			startDate: '2026-01-01',
			frequencyId: sundayFreq.id
		});
		expect((await startFight(userRecord)).status).toBe(200);
		for (const habit of saturdayHabits.slice(0, 3)) {
			expect((await complete(habit.id, userRecord)).status).toBe(200);
		}
		await testDb.db.insert(habitCompletion).values({
			habitId: sundayHabit.id,
			userId: userRecord.id,
			completedAt: '2026-01-11',
			experienceEarned: 20
		});

		setTime('2026-01-12T12:00:00Z');
		const overview = await loadBossView(userRecord);
		expect(overview.encounter).toMatchObject({
			status: 'won',
			bossHealth: 0,
			rewards: { xp: 150, gold: 100 }
		});
	});

	it('credits a completion saved by an older server exactly once and lets it win on Sunday', async () => {
		setTime('2026-01-11T12:00:00Z');
		const { user: userRecord } = await seedPlayer();
		const habits = await seedDailyHabits(userRecord.id, 5);
		expect((await startFight(userRecord)).status).toBe(200);
		for (const habit of habits.slice(0, 3)) {
			expect((await complete(habit.id, userRecord)).status).toBe(200);
		}
		const before = await readCreature(userRecord.id);
		await testDb.db.insert(habitCompletion).values({
			habitId: habits[3].id,
			userId: userRecord.id,
			completedAt: '2026-01-11',
			experienceEarned: 20
		});

		setTime('2026-01-12T12:00:00Z');
		const first = await loadBossView(userRecord);
		expect(first.encounter).toMatchObject({
			status: 'won',
			bossHealth: 0,
			rewards: { xp: 150, gold: 100 }
		});
		expect(await readCreature(userRecord.id)).toMatchObject({
			experience: before.experience + 150,
			gold: before.gold + 100
		});
		await loadBossView(userRecord);
		expect(await readCreature(userRecord.id)).toMatchObject({
			experience: before.experience + 150,
			gold: before.gold + 100
		});
	});

	it('credits an older server completion on the same day without double counting', async () => {
		setTime('2026-01-11T12:00:00Z');
		const { user: userRecord } = await seedPlayer();
		const habits = await seedDailyHabits(userRecord.id, 10);
		expect((await startFight(userRecord)).status).toBe(200);
		for (const habit of habits.slice(0, 2)) {
			expect((await complete(habit.id, userRecord)).status).toBe(200);
		}
		await testDb.db.insert(habitCompletion).values({
			habitId: habits[2].id,
			userId: userRecord.id,
			completedAt: '2026-01-11',
			experienceEarned: 20
		});
		const first = await loadBossView(userRecord);
		expect(first.encounter).toMatchObject({
			status: 'active',
			bossHealth: 700 - 3 * 102,
			todayHits: { actual: 3, planned: 10 }
		});
		const again = await loadBossView(userRecord);
		expect(again.encounter).toMatchObject({
			bossHealth: 700 - 3 * 102,
			todayHits: { actual: 3, planned: 10 }
		});
	});

	it('settles an earlier missed day before applying later recovered hits', async () => {
		setTime('2026-01-12T12:00:00Z');
		const player = await seedPlayer({
			stats: { constitution: 8, intelligence: 40, wisdom: 40 }
		});
		await testDb.db
			.update(creature)
			.set({ class: 'wizard' })
			.where(eq(creature.id, player.creature!.id));
		const [mondayFreq] = await testDb.db
			.insert(habitFrequency)
			.values({ name: 'custom', days: JSON.stringify([1]) })
			.returning();
		const [tuesdayFreq] = await testDb.db
			.insert(habitFrequency)
			.values({ name: 'custom', days: JSON.stringify([2]) })
			.returning();
		for (let i = 0; i < 2; i++) {
			await seedHabit(testDb.db, player.user.id, {
				title: `Monday ${i}`,
				startDate: '2026-01-01',
				frequencyId: mondayFreq.id
			});
		}
		const tuesdayHabits = [];
		for (let i = 0; i < 3; i++) {
			tuesdayHabits.push(
				await seedHabit(testDb.db, player.user.id, {
					title: `Tuesday ${i}`,
					startDate: '2026-01-01',
					frequencyId: tuesdayFreq.id
				})
			);
		}
		expect((await startFight(player.user)).status).toBe(200);
		expect(await readEncounter(player.user.id)).toMatchObject({
			hearts: 2,
			heartsMax: 2,
			bossHealth: 350
		});
		for (const habit of tuesdayHabits) {
			await testDb.db.insert(habitCompletion).values({
				habitId: habit.id,
				userId: player.user.id,
				completedAt: '2026-01-13',
				experienceEarned: 20
			});
		}

		setTime('2026-01-13T12:00:00Z');
		const overview = await loadBossView(player.user);
		expect(overview.encounter).toMatchObject({
			status: 'lost',
			rewards: { xp: 0, gold: 0 }
		});
		expect(await readCreature(player.user.id)).toMatchObject({ experience: 0, gold: 0 });
	});

	it('still renders the quests page when the boss snapshot fails', async () => {
		setTime('2026-01-11T12:00:00Z');
		const { user: userRecord } = await seedPlayer();
		await testDb.db.run('ALTER TABLE boss_encounter RENAME COLUMN player_health_max TO missing');
		try {
			const page = await questsLoad(
				createRequestEvent({ url: '/quests', method: 'GET', user: userRecord }) as never
			);
			expect(page).toMatchObject({ userTimezone: 'UTC', boss: null });
		} finally {
			await testDb.db.run('ALTER TABLE boss_encounter RENAME COLUMN missing TO player_health_max');
		}
	});

	it('settles and pays when no daily quest can be generated', async () => {
		await testDb.db.delete(questTemplates);
		setTime('2026-01-11T12:00:00Z');
		const { user: userRecord } = await seedPlayer();
		const habits = await seedDailyHabits(userRecord.id, 5);
		expect((await startFight(userRecord)).status).toBe(200);
		expect((await complete(habits[0].id, userRecord)).status).toBe(200);
		setTime('2026-01-12T12:00:00Z');
		expect((await loadBossView(userRecord)).state).toBe('not_started');
		expect(await readCreature(userRecord.id)).toMatchObject({ experience: 70, gold: 35 });
	});

	it('keeps the initial /quests server load read-only and settles after timezone sync', async () => {
		setTime('2026-01-11T20:00:00Z');
		const { user: chicagoUser } = await seedPlayer({ timezone: 'America/Chicago' });
		await seedDailyHabits(chicagoUser.id, 5);
		const started = (await (await startFight(chicagoUser)).json()).encounter;

		// Monday in Chicago, still Sunday evening in Los Angeles.
		setTime('2026-01-12T06:00:00Z');
		const page = (await questsLoad(
			createRequestEvent({ url: '/quests', method: 'GET', user: chicagoUser }) as never
		)) as { boss: BossOverview };
		expect(page.boss).toMatchObject({ state: 'active', encounter: { hearts: 3 } });
		let encounter = await readEncounter(chicagoUser.id);
		expect(encounter).toMatchObject({ status: 'active', hearts: 3 });
		expect((await readDays(started.id))[0].settled).toBe(false);
		expect(await readCreature(chicagoUser.id)).toMatchObject({ experience: 0, gold: 0 });

		const syncResponse = await updateTimezone(
			createRequestEvent({
				method: 'POST',
				url: '/api/user/timezone',
				user: chicagoUser,
				body: { timezone: 'America/Los_Angeles' }
			})
		);
		expect(syncResponse.status).toBe(200);
		const laUser = { ...chicagoUser, timezone: 'America/Los_Angeles' };
		const synced = await loadBossView(laUser);
		expect(synced).toMatchObject({ state: 'active', encounter: { hearts: 3 } });
		encounter = await readEncounter(chicagoUser.id);
		expect(encounter).toMatchObject({ status: 'active', hearts: 3 });
		expect((await readDays(started.id))[0].settled).toBe(false);

		// Next local day in Los Angeles finally settles Sunday.
		setTime('2026-01-12T08:00:00Z');
		await loadBossView(laUser);
		encounter = await readEncounter(chicagoUser.id);
		expect(encounter.status).toBe('lost');
		expect((await readDays(started.id))[0].settled).toBe(true);
		expect(await readCreature(chicagoUser.id)).toMatchObject({ experience: 0, gold: 0 });
	});

	it('leaves nothing changed when a completion is rejected or fails', async () => {
		setTime('2026-01-10T12:00:00Z');
		const { user: rejectedUser } = await seedPlayer();
		await seedDailyHabits(rejectedUser.id, 5);
		const archived = await seedHabit(testDb.db, rejectedUser.id, {
			title: 'Archived',
			startDate: '2026-01-01',
			isArchived: true
		});
		expect((await startFight(rejectedUser)).status).toBe(200);
		setTime('2026-01-11T12:00:00Z');
		expect((await complete(archived.id, rejectedUser)).status).toBe(400);

		let encounter = await readEncounter(rejectedUser.id);
		let days = await readDays(encounter.id);
		expect(encounter).toMatchObject({ status: 'active', hearts: 5, bossHealth: 700 });
		expect(days.find((day) => day.day === '2026-01-10')).toMatchObject({
			settled: false,
			actualHits: 0
		});
		expect(await readCreature(rejectedUser.id)).toMatchObject({
			experience: 0,
			level: 1,
			gold: 0
		});

		const { user: brokenUser } = await seedPlayer({
			email: 'broken@example.com',
			username: 'broken',
			withCreature: false
		});
		const brokenHabits = await seedDailyHabits(brokenUser.id, 5);
		setTime('2026-01-10T12:00:00Z');
		expect((await startFight(brokenUser)).status).toBe(200);
		setTime('2026-01-11T12:00:00Z');
		const failed = await complete(brokenHabits[0].id, brokenUser);
		expect(failed.status).toBe(500);
		encounter = await readEncounter(brokenUser.id);
		days = await readDays(encounter.id);
		expect(encounter).toMatchObject({ status: 'active', hearts: 4, bossHealth: 700 });
		expect(days.find((day) => day.day === '2026-01-10')).toMatchObject({
			settled: false,
			actualHits: 0
		});
		expect(
			await testDb.db
				.select()
				.from(habitCompletion)
				.where(eq(habitCompletion.userId, brokenUser.id))
		).toHaveLength(0);
	});

	it('keeps each player isolated from another player boss fight', async () => {
		setTime('2026-01-11T12:00:00Z');
		const playerA = await seedPlayer();
		const playerB = await seedPlayer({
			email: 'rival@example.com',
			username: 'rival',
			name: 'Rival'
		});
		const aHabits = await seedDailyHabits(playerA.user.id, 5);
		const bHabits = await seedDailyHabits(playerB.user.id, 6);
		const startedA = (await (await startFight(playerA.user)).json()).encounter;

		const pageB = (await questsLoad(
			createRequestEvent({ url: '/quests', method: 'GET', user: playerB.user }) as never
		)) as { boss: { state: string; encounter: unknown } };
		expect(pageB.boss.state).toBe('not_started');
		expect(pageB.boss.encounter).toBeNull();

		const bComplete = await complete(bHabits[0].id, playerB.user);
		expect(bComplete.status).toBe(200);
		expect((await bComplete.json()).boss).toBeNull();
		expect((await complete(aHabits[0].id, playerB.user)).status).toBe(404);
		const startedB = (await (await startFight(playerB.user)).json()).encounter;
		expect(startedB.id).not.toBe(startedA.id);

		const aEncounter = await readEncounter(playerA.user.id);
		expect(aEncounter).toMatchObject({ bossHealth: 350, hearts: 3 });
		expect((await readDays(aEncounter.id))[0].actualHits).toBe(0);
		expect((await readEncounter(playerB.user.id)).id).toBe(startedB.id);
	});

	it('rate limits the start route and rejects unauthenticated callers', async () => {
		setTime('2026-01-11T12:00:00Z');
		const anonymousLoad = await bossGet(
			createRequestEvent({ method: 'GET', url: '/api/quests/boss', user: null })
		);
		expect(anonymousLoad.status).toBe(401);
		const unauthorized = await startBossFightRoute(
			createRequestEvent({ method: 'POST', url: '/api/quests/boss/start', user: null })
		);
		expect(unauthorized.status).toBe(401);

		const { user: userRecord } = await seedPlayer();
		await seedDailyHabits(userRecord.id, 5);
		clearRateLimitStore();
		expect((await startFight(userRecord)).status).toBe(200);
		for (let i = 1; i < 60; i++) {
			const response = await startFight(userRecord);
			expect(response.status).toBe(409);
		}
		await expect(startFight(userRecord)).rejects.toMatchObject({ status: 429 });
	});
});
