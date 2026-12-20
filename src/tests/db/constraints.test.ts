import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createTestDb, type TestDb } from './test-db';
import { seedCreature, seedHabit, seedUser } from './fixtures';
import {
	creature,
	creatureEquipment,
	habitCategory,
	habitStreak,
	questInstances,
	questQuestions
} from '$lib/server/db/schema';

describe('database uniqueness constraints and indexes (D-2, D-6)', () => {
	let testDb: TestDb;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
	});

	afterEach(() => {
		testDb.close();
	});

	it('drops redundant indexes while keeping needed lookup indexes', async () => {
		const result = await testDb.client.execute(
			"SELECT name FROM sqlite_master WHERE type = 'index'"
		);
		const names = new Set(result.rows.map((row) => String(row.name)));

		expect(names.has('idx_daily_tracker_user_habit_date')).toBe(false);
		expect(names.has('idx_quest_questions_instance')).toBe(false);

		expect(names.has('idx_daily_tracker_user_date')).toBe(true);
		expect(names.has('unique_user_habit_date')).toBe(true);
		expect(names.has('unique_creature_user')).toBe(true);
		expect(names.has('unique_creature_equipment_slot')).toBe(true);
		expect(names.has('unique_habit_category_user_name')).toBe(true);
		expect(names.has('unique_habit_streak_habit')).toBe(true);
		expect(names.has('unique_quest_question_number')).toBe(true);
	});

	it('rejects a second creature for the same user', async () => {
		const user = await seedUser(testDb.db);
		await seedCreature(testDb.db, user.id);

		await expect(
			testDb.db.insert(creature).values({
				userId: user.id,
				name: 'Second Creature',
				class: 'warrior',
				race: 'human'
			})
		).rejects.toThrow();
	});

	it('rejects duplicate equipment slots on the same creature', async () => {
		const user = await seedUser(testDb.db);
		const created = await seedCreature(testDb.db, user.id);

		await testDb.db.insert(creatureEquipment).values({
			creatureId: created.id,
			slot: 'weapon',
			itemId: 'iron-sword'
		});

		await expect(
			testDb.db.insert(creatureEquipment).values({
				creatureId: created.id,
				slot: 'weapon',
				itemId: 'steel-sword'
			})
		).rejects.toThrow();
	});

	it('rejects duplicate category names for the same user while allowing them across users', async () => {
		const alice = await seedUser(testDb.db, { email: 'alice@example.com', username: 'alice' });
		const bob = await seedUser(testDb.db, { email: 'bob@example.com', username: 'bob' });

		await testDb.db.insert(habitCategory).values({ userId: alice.id, name: 'Focus' });
		await testDb.db.insert(habitCategory).values({ userId: bob.id, name: 'Focus' });

		await expect(
			testDb.db.insert(habitCategory).values({ userId: alice.id, name: 'Focus' })
		).rejects.toThrow();
	});

	it('rejects a second habit_streak row for the same habit', async () => {
		const user = await seedUser(testDb.db);
		const createdHabit = await seedHabit(testDb.db, user.id);

		await testDb.db.insert(habitStreak).values({
			habitId: createdHabit.id,
			userId: user.id,
			currentStreak: 1,
			longestStreak: 1
		});

		await expect(
			testDb.db.insert(habitStreak).values({
				habitId: createdHabit.id,
				userId: user.id,
				currentStreak: 2,
				longestStreak: 2
			})
		).rejects.toThrow();
	});

	it('rejects duplicate question numbers within the same quest instance', async () => {
		const user = await seedUser(testDb.db);
		const [instance] = await testDb.db
			.insert(questInstances)
			.values({
				userId: user.id,
				questDate: '2026-12-20',
				title: 'Test Quest',
				description: 'Test',
				narrative: 'Test narrative',
				status: 'available'
			})
			.returning();

		await testDb.db.insert(questQuestions).values({
			questInstanceId: instance.id,
			questionNumber: 1,
			questionText: 'Q1',
			choiceA: 'A',
			choiceB: 'B',
			correctChoice: 'A',
			requiredStat: 'strength',
			difficultyThreshold: 10
		});

		await expect(
			testDb.db.insert(questQuestions).values({
				questInstanceId: instance.id,
				questionNumber: 1,
				questionText: 'Duplicate Q1',
				choiceA: 'A',
				choiceB: 'B',
				correctChoice: 'B',
				requiredStat: 'wisdom',
				difficultyThreshold: 10
			})
		).rejects.toThrow();
	});
});
