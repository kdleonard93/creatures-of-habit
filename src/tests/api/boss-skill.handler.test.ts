import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { and, asc, eq, sql } from 'drizzle-orm';
import { POST as useBossSkillRoute } from '../../routes/api/quests/boss/skill/+server';
import { POST as startBossFightRoute } from '../../routes/api/quests/boss/start/+server';
import { GET as bossGet } from '../../routes/api/quests/boss/+server';
import { POST as completeHabit } from '../../routes/api/habits/[id]/complete/+server';
import { getBossOverview } from '$lib/server/services/bossService';
import { buildBossSkillView, type BossOverview, type BossSkillUseResult } from '$lib/shared/boss';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedUser, seedCreature, seedHabit } from '../db/fixtures';
import { createRequestEvent } from '../helpers/requestEvent';
import { clearRateLimitStore } from '$lib/server/rateLimit';
import {
	bossEncounter,
	bossEncounterDay,
	creature,
	creatureStats,
	habit,
	habitCompletion,
	habitFrequency,
	habitStreak,
	questTemplates
} from '$lib/server/db/schema';
import { getLevelFromXp } from '$lib/shared/xp/calculations';
import type { CreatureClassType, CreatureStats } from '$lib/types';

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

type Player = { id: string; username: string; timezone?: string | null };

describe('boss skill handler (real endpoint + migrated DB)', () => {
	let testDb: TestDb;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
		clearRateLimitStore();
		await testDb.db.insert(questTemplates).values({
			title: 'Boss Skill Test Quest',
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
		classType?: CreatureClassType;
		experience?: number;
		gold?: number;
		stats?: Partial<CreatureStats>;
	} = {}) {
		const userRecord = await seedUser(testDb.db, {
			email: options.email ?? 'hero@example.com',
			username: options.username ?? 'hero',
			timezone: 'UTC'
		});
		const experience = options.experience ?? 0;
		const creatureRecord = await seedCreature(testDb.db, userRecord.id, {
			name: 'Alden',
			class: options.classType ?? 'warrior',
			race: 'human',
			experience,
			level: getLevelFromXp(experience),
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
			rows.push(await seedHabit(testDb.db, userId, { title: `Habit ${i}`, startDate }));
		}
		return rows;
	}

	async function seedWeekdayHabits(userId: string, weekdays: number[], count: number) {
		const [frequency] = await testDb.db
			.insert(habitFrequency)
			.values({ name: 'custom', days: JSON.stringify(weekdays) })
			.returning();
		const rows = [];
		for (let i = 0; i < count; i++) {
			rows.push(
				await seedHabit(testDb.db, userId, {
					title: `Habit ${weekdays.join('-')} ${i}`,
					startDate: '2026-01-01',
					frequencyId: frequency.id
				})
			);
		}
		return rows;
	}

	async function startFight(userRecord: Player) {
		return startBossFightRoute(
			createRequestEvent({ method: 'POST', url: '/api/quests/boss/start', user: userRecord })
		);
	}

	async function complete(habitId: string, userRecord: Player) {
		return completeHabit(
			createRequestEvent({
				method: 'POST',
				url: `/api/habits/${habitId}/complete`,
				params: { id: habitId },
				user: userRecord
			})
		);
	}

	async function useSkill(
		userRecord: Player,
		body: {
			today?: string;
			uses: number;
			encounterId?: string;
			expectedDamage?: number;
			expectedRestoredMisses?: number;
			expectedRestoredHealth?: number;
		} = { uses: 0 }
	) {
		const today = body.today ?? '2026-01-11';
		const encounterId = body.encounterId ?? (await readEncounter(userRecord.id))?.id ?? 'no-encounter';
		const preview = (await getBossOverview(userRecord.id, { settle: false })).encounter?.skill;
		return useBossSkillRoute(
			createRequestEvent({
				method: 'POST',
				url: '/api/quests/boss/skill',
				user: userRecord,
				body: {
					today,
					uses: body.uses,
					encounterId,
					expectedDamage: body.expectedDamage ?? preview?.strikeDamage ?? 0,
					expectedRestoredMisses: body.expectedRestoredMisses ?? preview?.restoredMisses ?? 0,
					expectedRestoredHealth: body.expectedRestoredHealth ?? preview?.restoredHealth ?? 0
				}
			})
		);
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

	it('uses a charge without counting as a hit or changing habits, streaks, plan, or settlement', async () => {
		setTime('2026-01-11T12:00:00Z');
		const { user: userRecord } = await seedPlayer();
		const habits = await seedDailyHabits(userRecord.id, 5);
		expect((await startFight(userRecord)).status).toBe(200);

		const first = await complete(habits[0].id, userRecord);
		const firstBody = await first.json();
		expect(firstBody.boss).toMatchObject({ skillChargeReady: false });
		const baseDamage = firstBody.boss.damage as number;

		const second = await complete(habits[1].id, userRecord);
		expect((await second.json()).boss).toMatchObject({ skillChargeReady: true });

		const before = await readEncounter(userRecord.id);
		const beforeDays = await readDays(before.id);
		const beforeHabits = await testDb.db.select().from(habit).where(eq(habit.userId, userRecord.id));
		const beforeStreaks = await testDb.db
			.select()
			.from(habitStreak)
			.where(eq(habitStreak.userId, userRecord.id));
		const beforeCompletions = await testDb.db
			.select()
			.from(habitCompletion)
			.where(eq(habitCompletion.userId, userRecord.id));

		const response = await useSkill(userRecord, { today: '2026-01-11', uses: 0 });
		expect(response.status).toBe(200);
		const body = (await response.json()) as BossSkillUseResult;
		const expectedDamage = Math.floor((5 * 3 * baseDamage) / 100);
		expect(body).toMatchObject({
			skillName: 'Finishing Blow',
			damage: expectedDamage,
			remainingHealth: before.bossHealth - expectedDamage,
			result: null,
			rewards: null,
			missesRestored: 0,
			healthRestored: 0,
			empoweredHitsAdded: 0
		});
		expect(body.encounter.skill).toMatchObject({ uses: 1, usesLeft: 1 });

		const after = await readEncounter(userRecord.id);
		expect(after).toMatchObject({
			bossHealth: before.bossHealth - expectedDamage,
			skillUses: 1,
			empoweredHits: 0,
			hearts: before.hearts,
			totalPlannedHits: before.totalPlannedHits
		});
		const afterDays = await readDays(after.id);
		expect(afterDays).toEqual(beforeDays);
		expect(afterDays[0]).toMatchObject({ plannedHits: 5, actualHits: 2, settled: false });
		expect(
			await testDb.db.select().from(habit).where(eq(habit.userId, userRecord.id))
		).toEqual(beforeHabits);
		expect(
			await testDb.db.select().from(habitStreak).where(eq(habitStreak.userId, userRecord.id))
		).toEqual(beforeStreaks);
		expect(
			await testDb.db
				.select()
				.from(habitCompletion)
				.where(eq(habitCompletion.userId, userRecord.id))
		).toEqual(beforeCompletions);

		const third = await complete(habits[2].id, userRecord);
		expect((await third.json()).boss).toMatchObject({ damage: baseDamage });
		expect((await readEncounter(userRecord.id)).skillUses).toBe(1);
		expect((await readDays(after.id))[0].actualHits).toBe(3);
	});

	it('rejects an uncharged use and changes nothing for outdated uses or today', async () => {
		setTime('2026-01-11T12:00:00Z');
		const { user: userRecord } = await seedPlayer();
		const habits = await seedDailyHabits(userRecord.id, 5);
		expect((await startFight(userRecord)).status).toBe(200);

		const uncharged = await useSkill(userRecord, { today: '2026-01-11', uses: 0 });
		expect(uncharged.status).toBe(409);
		expect((await uncharged.json()).error).toMatch(/charge/i);
		expect(await readEncounter(userRecord.id)).toMatchObject({ skillUses: 0, bossHealth: 350 });

		for (const habit of habits.slice(0, 2)) {
			expect((await complete(habit.id, userRecord)).status).toBe(200);
		}
		const before = await readEncounter(userRecord.id);

		const wrongToday = await useSkill(userRecord, { today: '2026-01-10', uses: 0 });
		expect(wrongToday.status).toBe(409);
		const wrongUses = await useSkill(userRecord, { today: '2026-01-11', uses: 1 });
		expect(wrongUses.status).toBe(409);
		const wrongEncounter = await useSkill(userRecord, {
			today: '2026-01-11',
			uses: 0,
			encounterId: 'old-fight'
		});
		expect(wrongEncounter.status).toBe(409);
		const wrongPreview = await useSkill(userRecord, {
			today: '2026-01-11',
			uses: 0,
			expectedDamage: before.bossHealth
		});
		expect(wrongPreview.status).toBe(409);
		expect((await wrongPreview.json()).error).toMatch(/preview changed/i);
		expect(await readEncounter(userRecord.id)).toMatchObject({
			bossHealth: before.bossHealth,
			hearts: before.hearts,
			skillUses: 0,
			empoweredHits: 0
		});

		const used = await useSkill(userRecord, { today: '2026-01-11', uses: 0 });
		expect(used.status).toBe(200);
		const afterUse = await readEncounter(userRecord.id);
		expect(afterUse.skillUses).toBe(1);

		const staleUses = await useSkill(userRecord, { today: '2026-01-11', uses: 0 });
		expect(staleUses.status).toBe(409);
		const staleToday = await useSkill(userRecord, { today: '2026-01-10', uses: 1 });
		expect(staleToday.status).toBe(409);
		expect(await readEncounter(userRecord.id)).toMatchObject({
			bossHealth: afterUse.bossHealth,
			hearts: afterUse.hearts,
			skillUses: 1,
			empoweredHits: afterUse.empoweredHits
		});
	});

	it('recalculates healing after a level-up and rejects a stale HP preview', async () => {
		setTime('2026-01-11T12:00:00Z');
		const { user: player } = await seedPlayer({ experience: 45 });
		const habits = await seedDailyHabits(player.id, 8);
		expect((await startFight(player)).status).toBe(200);
		for (const habit of habits.slice(0, 2)) {
			expect((await complete(habit.id, player)).status).toBe(200);
		}
		const started = await readEncounter(player.id);
		await testDb.db
			.update(bossEncounter)
			.set({ hearts: started.heartsMax - 1 })
			.where(eq(bossEncounter.id, started.id));
		const before = (await getBossOverview(player.id)).encounter!;
		expect(before.skill).toMatchObject({ canUse: true, restoredHealth: 4 });

		expect((await complete(habits[2].id, player)).status).toBe(200);
		const stale = await useSkill(player, { uses: 0, expectedRestoredHealth: before.skill!.restoredHealth });
		expect(stale.status).toBe(409);
		expect((await stale.json()).error).toMatch(/preview changed/i);
		expect(await readEncounter(player.id)).toMatchObject({ hearts: before.hearts, skillUses: 0 });

		const updated = (await getBossOverview(player.id)).encounter!;
		expect(updated).toMatchObject({ playerHealth: 19, playerHealthMax: 25, skill: { restoredHealth: 6 } });
		const used = await useSkill(player, { uses: 0 });
		expect(used.status).toBe(200);
		expect(await used.json()).toMatchObject({
			missesRestored: 1,
			healthRestored: 6,
			encounter: { playerHealth: 25, playerHealthMax: 25 }
		});
	});

	it('spends one charge and applies once when two uses arrive together', async () => {
		setTime('2026-01-11T12:00:00Z');
		const { user: userRecord } = await seedPlayer();
		const habits = await seedDailyHabits(userRecord.id, 5);
		expect((await startFight(userRecord)).status).toBe(200);
		for (const habit of habits.slice(0, 2)) {
			expect((await complete(habit.id, userRecord)).status).toBe(200);
		}
		const before = await readEncounter(userRecord.id);
		const loweredHearts = Math.max(1, before.heartsMax - 2);
		await testDb.db
			.update(bossEncounter)
			.set({ hearts: loweredHearts })
			.where(eq(bossEncounter.id, before.id));

		const responses = await Promise.all([
			useSkill(userRecord, { today: '2026-01-11', uses: 0 }),
			useSkill(userRecord, { today: '2026-01-11', uses: 0 })
		]);
		expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
		const won = responses.find((response) => response.status === 200)!;
		const useBody = (await won.json()) as BossSkillUseResult;
		expect(useBody.missesRestored).toBe(1);
		const after = await readEncounter(userRecord.id);
		expect(after).toMatchObject({
			skillUses: 1,
			hearts: loweredHearts + 1,
			bossHealth: before.bossHealth - useBody.damage
		});
	});

	it('applies a skill use and a habit completion together and pays a win once', async () => {
		setTime('2026-01-11T12:00:00Z');
		const { user: userRecord } = await seedPlayer();
		const habits = await seedDailyHabits(userRecord.id, 5);
		expect((await startFight(userRecord)).status).toBe(200);
		for (const habit of habits.slice(0, 2)) {
			expect((await complete(habit.id, userRecord)).status).toBe(200);
		}
		const encounter = await readEncounter(userRecord.id);
		await testDb.db
			.update(bossEncounter)
			.set({ bossHealth: 10 })
			.where(eq(bossEncounter.id, encounter.id));
		const beforeCreature = await readCreature(userRecord.id);

		const [completionResponse, skillResponse] = await Promise.all([
			complete(habits[2].id, userRecord),
			useSkill(userRecord, { today: '2026-01-11', uses: 0 })
		]);
		expect(completionResponse.status).toBe(200);
		const completionBody = await completionResponse.json();
		let skillBody: BossSkillUseResult | null = null;
		if (skillResponse.status === 200) skillBody = (await skillResponse.json()) as BossSkillUseResult;
		else expect(skillResponse.status).toBe(409);

		const skillWon = skillBody?.result === 'won';
		const completionWon = completionBody.boss?.result === 'won';
		expect([skillWon, completionWon].filter(Boolean)).toHaveLength(1);
		if (skillWon) {
			expect(skillBody?.rewards).toEqual({ xp: 150, gold: 100 });
			expect(completionBody.boss).toBeNull();
		} else {
			expect(completionBody.boss.rewards).toEqual({ xp: 150, gold: 100 });
		}

		const updated = await readCreature(userRecord.id);
		expect(updated.experience).toBe(beforeCreature.experience + completionBody.experienceEarned + 150);
		expect(updated.gold).toBe(beforeCreature.gold + completionBody.goldEarned + 100);
		const finalEncounter = await readEncounter(userRecord.id);
		expect(finalEncounter).toMatchObject({
			status: 'won',
			bossHealth: 0,
			skillUses: skillWon ? 1 : 0
		});
		expect(
			await testDb.db
				.select()
				.from(habitCompletion)
				.where(eq(habitCompletion.userId, userRecord.id))
		).toHaveLength(3);
	});

	it('pays 150 XP and 100 Gold once with the right level when a strike defeats the boss', async () => {
		setTime('2026-01-11T12:00:00Z');
		const { user: userRecord } = await seedPlayer({ experience: 80 });
		const habits = await seedDailyHabits(userRecord.id, 5);
		expect((await startFight(userRecord)).status).toBe(200);
		for (const habit of habits.slice(0, 2)) {
			expect((await complete(habit.id, userRecord)).status).toBe(200);
		}
		const encounter = await readEncounter(userRecord.id);
		await testDb.db
			.update(bossEncounter)
			.set({ bossHealth: 10 })
			.where(eq(bossEncounter.id, encounter.id));
		const before = await readCreature(userRecord.id);

		const response = await useSkill(userRecord, { today: '2026-01-11', uses: 0 });
		expect(response.status).toBe(200);
		const body = (await response.json()) as BossSkillUseResult;
		const expectedExperience = before.experience + 150;
		const expectedLevel = getLevelFromXp(expectedExperience);
		expect(body).toMatchObject({
			result: 'won',
			rewards: { xp: 150, gold: 100 },
			remainingHealth: 0
		});
		expect(body.encounter).toMatchObject({
			status: 'won',
			bossHealth: 0,
			rewards: { xp: 150, gold: 100 },
			skill: null
		});
		expect(await readCreature(userRecord.id)).toMatchObject({
			experience: expectedExperience,
			level: expectedLevel,
			gold: before.gold + 100
		});
		expect(await readEncounter(userRecord.id)).toMatchObject({
			status: 'won',
			bossHealth: 0,
			skillUses: 1
		});

		const again = await useSkill(userRecord, { today: '2026-01-11', uses: 1 });
		expect(again.status).toBe(409);
		expect(await readCreature(userRecord.id)).toMatchObject({
			experience: expectedExperience,
			gold: before.gold + 100
		});
	});

	it('settles past missed days before the skill and rolls back when settlement ends the fight', async () => {
		setTime('2026-01-05T12:00:00Z');
		const { user: healer } = await seedPlayer({ classType: 'cleric' });
		const mondayHabits = await seedWeekdayHabits(healer.id, [1], 3);
		await seedWeekdayHabits(healer.id, [2], 2);
		expect((await startFight(healer)).status).toBe(200);
		const firstMonday = await complete(mondayHabits[0].id, healer);
		const baseDamage = (await firstMonday.json()).boss.damage as number;
		expect((await complete(mondayHabits[1].id, healer)).status).toBe(200);
		const beforeSettle = await readEncounter(healer.id);
		expect(beforeSettle.hearts).toBe(beforeSettle.heartsMax);
		const currentHealthMax = (await getBossOverview(healer.id)).encounter!.playerHealthMax;
		const afterSettlePreview = buildBossSkillView({
			classType: 'cleric',
			plannedHits: 5,
			bossHealth: beforeSettle.bossHealth,
			bossHealthMax: beforeSettle.bossHealthMax,
			hearts: beforeSettle.hearts - 1,
			heartsMax: beforeSettle.heartsMax,
			playerHealthMax: currentHealthMax,
			landedHits: 2,
			skillUses: 0,
			todayHits: { actual: 0, planned: 2 },
			currentDamage: baseDamage
		});

		setTime('2026-01-06T12:00:00Z');
		const healed = await useSkill(healer, {
			today: '2026-01-06',
			uses: 0,
			expectedDamage: afterSettlePreview.strikeDamage,
			expectedRestoredMisses: afterSettlePreview.restoredMisses,
			expectedRestoredHealth: afterSettlePreview.restoredHealth
		});
		expect(healed.status).toBe(200);
		const healedBody = (await healed.json()) as BossSkillUseResult;
		expect(healedBody).toMatchObject({ missesRestored: 1, result: null });
		expect(healedBody.damage).toBeGreaterThan(0);
		const afterHealed = await readEncounter(healer.id);
		expect(afterHealed.hearts).toBe(beforeSettle.hearts);
		const healedDays = await readDays(afterHealed.id);
		expect(healedDays.find((day) => day.day === '2026-01-05')).toMatchObject({
			settled: true,
			actualHits: 2,
			plannedHits: 3
		});
		expect(healedDays.find((day) => day.day === '2026-01-06')).toMatchObject({
			settled: false,
			actualHits: 0,
			plannedHits: 2
		});

		setTime('2026-01-05T12:00:00Z');
		const { user: doomed } = await seedPlayer({
			email: 'doomed@example.com',
			username: 'doomed'
		});
		const doomedHabits = await seedDailyHabits(doomed.id, 5);
		expect((await startFight(doomed)).status).toBe(200);
		for (const habit of doomedHabits.slice(0, 2)) {
			expect((await complete(habit.id, doomed)).status).toBe(200);
		}
		const doomedEncounter = await readEncounter(doomed.id);
		await testDb.db
			.update(bossEncounter)
			.set({ hearts: 1 })
			.where(eq(bossEncounter.id, doomedEncounter.id));
		const beforeLoss = await readCreature(doomed.id);

		setTime('2026-01-06T12:00:00Z');
		const rejected = await useSkill(doomed, { today: '2026-01-06', uses: 0 });
		expect(rejected.status).toBe(409);
		expect((await rejected.json()).error).toMatch(/ended|reload/i);
		expect(await readEncounter(doomed.id)).toMatchObject({
			status: 'active',
			hearts: 1,
			skillUses: 0,
			bossHealth: doomedEncounter.bossHealth
		});
		expect((await readDays(doomedEncounter.id)).find((day) => day.day === '2026-01-05')).toMatchObject({
			settled: false,
			actualHits: 2
		});
		expect(await readCreature(doomed.id)).toMatchObject({
			experience: beforeLoss.experience,
			gold: beforeLoss.gold
		});

		const overviewResponse = await bossGet(
			createRequestEvent({ method: 'GET', url: '/api/quests/boss', user: doomed })
		);
		const overview = (await overviewResponse.json()) as BossOverview;
		expect(overview.encounter).toMatchObject({ status: 'lost', rewards: { xp: 50, gold: 25 } });
		expect(await readCreature(doomed.id)).toMatchObject({
			experience: beforeLoss.experience + 50,
			gold: beforeLoss.gold + 25
		});
		expect((await useSkill(doomed, { today: '2026-01-06', uses: 0 })).status).toBe(409);
	});

	it('applies empowered hits to normal hits, stacks uses, and runs out correctly', async () => {
		setTime('2026-01-11T12:00:00Z');
		const { user: wizard } = await seedPlayer({
			email: 'wizard@example.com',
			username: 'wizard',
			classType: 'wizard'
		});
		const habits = await seedDailyHabits(wizard.id, 10);
		expect((await startFight(wizard)).status).toBe(200);
		const first = await complete(habits[0].id, wizard);
		const baseDamage = (await first.json()).boss.damage as number;
		for (const habit of habits.slice(1, 3)) {
			expect((await complete(habit.id, wizard)).status).toBe(200);
		}
		const beforeSkill = await readEncounter(wizard.id);

		const used = await useSkill(wizard, { today: '2026-01-11', uses: 0 });
		expect(used.status).toBe(200);
		const usedBody = (await used.json()) as BossSkillUseResult;
		expect(usedBody).toMatchObject({
			damage: 0,
			empoweredHitsAdded: 1,
			result: null
		});
		expect(await readEncounter(wizard.id)).toMatchObject({
			empoweredHits: 1,
			skillUses: 1
		});
		expect(beforeSkill.bossHealth - usedBody.damage).toBe(usedBody.remainingHealth);

		const empowered = await complete(habits[3].id, wizard);
		expect((await empowered.json()).boss).toMatchObject({
			damage: 151,
			result: null
		});
		expect((await readEncounter(wizard.id)).empoweredHits).toBe(0);
		const normal = await complete(habits[4].id, wizard);
		expect((await normal.json()).boss).toMatchObject({ damage: baseDamage });

		const { user: stacker } = await seedPlayer({
			email: 'stacker@example.com',
			username: 'stacker',
			classType: 'wizard'
		});
		const stackHabits = await seedDailyHabits(stacker.id, 10);
		expect((await startFight(stacker)).status).toBe(200);
		for (const habit of stackHabits.slice(0, 6)) {
			expect((await complete(habit.id, stacker)).status).toBe(200);
		}
		const firstUse = await useSkill(stacker, { today: '2026-01-11', uses: 0 });
		expect(firstUse.status).toBe(200);
		const secondUse = await useSkill(stacker, { today: '2026-01-11', uses: 1 });
		expect(secondUse.status).toBe(200);
		expect((await readEncounter(stacker.id)).empoweredHits).toBe(2);

		const empoweredWin = await complete(stackHabits[6].id, stacker);
		expect((await empoweredWin.json()).boss).toMatchObject({
			damage: 151,
			result: 'won',
			rewards: { xp: 150, gold: 100 }
		});
		expect((await readEncounter(stacker.id)).empoweredHits).toBe(1);
	});

	it('uses empowered hits on recovered completions in calendar order', async () => {
		setTime('2026-01-05T12:00:00Z');
		const { user: wizard } = await seedPlayer({
			email: 'recover@example.com',
			username: 'recover',
			classType: 'wizard'
		});
		const mondayHabits = await seedWeekdayHabits(wizard.id, [1], 5);
		const tuesdayHabits = await seedWeekdayHabits(wizard.id, [2], 5);
		expect((await startFight(wizard)).status).toBe(200);
		const first = await complete(mondayHabits[0].id, wizard);
		const baseDamage = (await first.json()).boss.damage as number;
		for (const habit of mondayHabits.slice(1, 3)) {
			expect((await complete(habit.id, wizard)).status).toBe(200);
		}
		expect((await useSkill(wizard, { today: '2026-01-05', uses: 0 })).status).toBe(200);
		expect((await readEncounter(wizard.id)).empoweredHits).toBe(1);

		await testDb.db.insert(habitCompletion).values([
			{
				habitId: mondayHabits[3].id,
				userId: wizard.id,
				completedAt: '2026-01-05',
				experienceEarned: 20
			},
			{
				habitId: tuesdayHabits[0].id,
				userId: wizard.id,
				completedAt: '2026-01-06',
				experienceEarned: 20
			}
		]);
		const before = await readEncounter(wizard.id);
		setTime('2026-01-06T12:00:00Z');
		const response = await bossGet(
			createRequestEvent({ method: 'GET', url: '/api/quests/boss', user: wizard })
		);
		expect(response.status).toBe(200);
		const overview = (await response.json()) as BossOverview;
		const empoweredDamage = Math.floor((baseDamage * 150) / 100);
		const expectedHealth = before.bossHealth - empoweredDamage - baseDamage;
		expect(overview.encounter).toMatchObject({
			status: 'active',
			bossHealth: expectedHealth,
			hearts: before.hearts - 1
		});
		expect(overview.encounter?.skill).toMatchObject({ uses: 1 });
		const encounter = await readEncounter(wizard.id);
		expect(encounter.empoweredHits).toBe(0);
		const days = await readDays(encounter.id);
		expect(days.find((day) => day.day === '2026-01-05')).toMatchObject({
			actualHits: 4,
			plannedHits: 5,
			settled: true
		});
		expect(days.find((day) => day.day === '2026-01-06')).toMatchObject({
			actualHits: 1,
			plannedHits: 5,
			settled: false
		});
	});

	it('lets a fight active before the migration use skills, including with no tracked health', async () => {
		setTime('2026-01-11T12:00:00Z');
		const { user: userRecord } = await seedPlayer();
		const habits = await seedDailyHabits(userRecord.id, 5);
		// Old-server row: no player health, skill counters, or skill columns written.
		await testDb.db.run(
			sql`INSERT INTO boss_encounter (id, user_id, week_start, boss_key, story_intro, story_win, story_loss, story_source, total_planned_hits, boss_health, boss_health_max, hearts, hearts_max, status) VALUES (${'legacy-enc'}, ${userRecord.id}, '2026-01-05', 'ironhorn', 'i', 'w', 'l', 'fallback', 5, 350, 350, 2, 3, 'active')`
		);
		await testDb.db.run(
			sql`INSERT INTO boss_encounter_day (id, encounter_id, day, planned_habit_ids, planned_hits, actual_hits, settled) VALUES (${'legacy-day'}, ${'legacy-enc'}, '2026-01-11', ${JSON.stringify(habits.map((habit) => habit.id))}, 5, 2, 0)`
		);

		const viewResponse = await bossGet(
			createRequestEvent({ method: 'GET', url: '/api/quests/boss', user: userRecord })
		);
		const overview = (await viewResponse.json()) as BossOverview;
		expect(overview.encounter).toMatchObject({
			playerHealthMax: 0,
			status: 'active',
			hearts: 2,
			heartsMax: 3,
			skill: {
				name: 'Finishing Blow',
				chargeCost: 2,
				chargesAvailable: 1,
				uses: 0,
				usesLeft: 2,
				canUse: true
			}
		});
		expect(overview.encounter?.skill?.effectText).toMatch(/miss/i);
		expect(overview.encounter?.skill?.effectText).not.toMatch(/health/i);
		expect(overview.encounter?.skill?.description).toContain('as whole misses (rounded up)');
		expect(overview.encounter?.skill?.description).not.toContain('converted to health');

		const response = await useSkill(userRecord, { today: '2026-01-11', uses: 0 });
		expect(response.status).toBe(200);
		const body = (await response.json()) as BossSkillUseResult;
		expect(body).toMatchObject({ missesRestored: 1, healthRestored: 0, result: null });
		expect(body.encounter.hearts).toBe(3);
		expect(body.encounter.skill?.uses).toBe(1);
		expect(await readEncounter(userRecord.id)).toMatchObject({
			playerHealthMax: 0,
			skillUses: 1,
			empoweredHits: 0
		});
	});

	it('does not announce a charge on a habit hit that ends the fight', async () => {
		setTime('2026-01-11T12:00:00Z');
		const { user: engineer } = await seedPlayer({
			email: 'turret@example.com',
			username: 'turret',
			classType: 'engineer'
		});
		const habits = await seedDailyHabits(engineer.id, 5);
		expect((await startFight(engineer)).status).toBe(200);
		const hits = [];
		for (const habit of habits.slice(0, 4)) {
			const response = await complete(habit.id, engineer);
			expect(response.status).toBe(200);
			hits.push((await response.json()).boss);
		}
		expect(hits[1]).toMatchObject({ skillChargeReady: true, result: null });
		expect(hits[3]).toMatchObject({
			result: 'won',
			rewards: { xp: 150, gold: 100 },
			skillChargeReady: false
		});
	});

	it('keeps each player in their own fight, validates input, rate limits, and rejects anonymous callers', async () => {
		setTime('2026-01-11T12:00:00Z');
		const anonymous = await useBossSkillRoute(
			createRequestEvent({ method: 'POST', url: '/api/quests/boss/skill', user: null })
		);
		expect(anonymous.status).toBe(401);

		const playerA = await seedPlayer();
		const playerB = await seedPlayer({ email: 'rival@example.com', username: 'rival' });
		const aHabits = await seedDailyHabits(playerA.user.id, 5);
		const bHabits = await seedDailyHabits(playerB.user.id, 5);
		expect((await startFight(playerA.user)).status).toBe(200);
		expect((await startFight(playerB.user)).status).toBe(200);
		for (const habit of [...aHabits.slice(0, 2), ...bHabits.slice(0, 2)]) {
			const owner = aHabits.includes(habit) ? playerA.user : playerB.user;
			expect((await complete(habit.id, owner)).status).toBe(200);
		}
		const aBefore = await readEncounter(playerA.user.id);
		const bBefore = await readEncounter(playerB.user.id);

		const badBody = await useSkill(playerA.user, { today: 'not-a-day', uses: 0 });
		expect(badBody.status).toBe(400);
		const missingEncounter = await useBossSkillRoute(
			createRequestEvent({
				method: 'POST',
				url: '/api/quests/boss/skill',
				user: playerA.user,
				body: { today: '2026-01-11', uses: 0 }
			})
		);
		expect(missingEncounter.status).toBe(400);
		const noActive = await useSkill(
			(await seedPlayer({ email: 'idle@example.com', username: 'idle' })).user
		);
		expect(noActive.status).toBe(409);
		expect((await noActive.json()).error).toMatch(/active/i);

		const aEncounterId = await readEncounter(playerA.user.id);
		const crossAccount = await useSkill(playerB.user, {
			today: '2026-01-11',
			uses: 0,
			encounterId: aEncounterId.id
		});
		expect(crossAccount.status).toBe(409);
		expect(await readEncounter(playerA.user.id)).toMatchObject({
			skillUses: aBefore.skillUses,
			bossHealth: aBefore.bossHealth
		});

		const bUse = await useSkill(playerB.user, { today: '2026-01-11', uses: 0 });
		expect(bUse.status).toBe(200);
		const bAfter = await readEncounter(playerB.user.id);
		expect(bAfter.skillUses).toBe(1);
		expect(bAfter.bossHealth).toBeLessThan(bBefore.bossHealth);
		expect(await readEncounter(playerA.user.id)).toMatchObject({
			skillUses: aBefore.skillUses,
			bossHealth: aBefore.bossHealth,
			hearts: aBefore.hearts
		});

		clearRateLimitStore();
		for (let i = 0; i < 60; i++) {
			const limited = await useSkill(playerA.user, { today: '2026-01-10', uses: 0 });
			expect(limited.status).toBe(409);
		}
		await expect(
			useSkill(playerA.user, { today: '2026-01-11', uses: 0 })
		).rejects.toMatchObject({ status: 429 });
	});
});
