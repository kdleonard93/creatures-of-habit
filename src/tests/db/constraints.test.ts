import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClient } from '@libsql/client';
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

function splitStatements(sqlText: string): string[] {
	return sqlText
		.split('--> statement-breakpoint')
		.map((part) => part.trim())
		.filter(Boolean);
}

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
		expect(names.has('idx_quest_answers_instance')).toBe(false);

		expect(names.has('idx_habit_user_archived')).toBe(true);
		expect(names.has('idx_habit_completion_user_date')).toBe(true);
		expect(names.has('idx_session_user')).toBe(true);
		expect(names.has('idx_session_expires')).toBe(true);
		expect(names.has('idx_password_reset_user')).toBe(true);
		expect(names.has('idx_password_reset_expires')).toBe(true);
		expect(names.has('idx_email_verification_user')).toBe(true);
		expect(names.has('idx_email_verification_expires')).toBe(true);
		expect(names.has('idx_contacts_created_at')).toBe(true);
		expect(names.has('unique_creature_user')).toBe(true);
		expect(names.has('unique_creature_equipment_slot')).toBe(true);
		expect(names.has('unique_creature_equipment_item')).toBe(true);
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

	it('enforces one equipped item per slot while allowing unequipped items in the same slot', async () => {
		const user = await seedUser(testDb.db);
		const created = await seedCreature(testDb.db, user.id);

		await testDb.db.insert(creatureEquipment).values({
			creatureId: created.id,
			slot: 'weapon',
			itemId: 'iron-sword',
			equipped: 1
		});

		// Multiple unequipped items in the same slot are allowed.
		await testDb.db.insert(creatureEquipment).values([
			{
				creatureId: created.id,
				slot: 'weapon',
				itemId: 'training-sword',
				equipped: 0
			},
			{
				creatureId: created.id,
				slot: 'weapon',
				itemId: 'wooden-sword',
				equipped: 0
			}
		]);

		// A second equipped item in the same slot is rejected.
		await expect(
			testDb.db.insert(creatureEquipment).values({
				creatureId: created.id,
				slot: 'weapon',
				itemId: 'steel-sword',
				equipped: 1
			})
		).rejects.toThrow();

		// A duplicate copy of an already-owned itemId for the same creature is rejected.
		await expect(
			testDb.db.insert(creatureEquipment).values({
				creatureId: created.id,
				slot: 'weapon',
				itemId: 'training-sword',
				equipped: 0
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

	it('migration 0004 reconciles duplicate habit_category rows and repoints habit references before creating unique index', async () => {
		const mem = createClient({ url: 'file::memory:' });
		try {
			await mem.execute('PRAGMA foreign_keys = ON');
			const migrationsDir = join(process.cwd(), 'migrations');
			for (const file of [
				'0000_boring_toxin.sql',
				'0001_overjoyed_scrambler.sql',
				'0002_loving_brother_voodoo.sql',
				'0003_notification_dedupe_key.sql'
			]) {
				const sqlText = readFileSync(join(migrationsDir, file), 'utf8');
				for (const stmt of splitStatements(sqlText)) {
					await mem.execute(stmt);
				}
			}

			await mem.execute(
				"INSERT INTO user (id, email, username, password_hash) VALUES ('u1', 'a@example.com', 'alice', 'hash')"
			);
			await mem.execute(
				"INSERT INTO habit_category (id, user_id, name, description, is_default, created_at) VALUES ('cat-custom', 'u1', 'Health', 'custom', 0, '2026-01-01 00:00:00')"
			);
			await mem.execute(
				"INSERT INTO habit_category (id, user_id, name, description, is_default, created_at) VALUES ('cat-default-old', 'u1', 'Health', 'default old', 1, '2026-01-02 00:00:00')"
			);
			await mem.execute(
				"INSERT INTO habit_category (id, user_id, name, description, is_default, created_at) VALUES ('cat-default-dup', 'u1', 'Health', 'default dup', 1, '2026-01-03 00:00:00')"
			);
			await mem.execute(
				"INSERT INTO habit (id, user_id, category_id, title, start_date) VALUES ('h1', 'u1', 'cat-default-dup', 'Run', '2026-01-05')"
			);
			await mem.execute(
				"INSERT INTO habit (id, user_id, category_id, title, start_date) VALUES ('h2', 'u1', 'cat-custom', 'Stretch', '2026-01-05')"
			);

			const migration0004 = readFileSync(
				join(migrationsDir, '0004_db_constraint_hardening.sql'),
				'utf8'
			);
			for (const stmt of splitStatements(migration0004)) {
				await mem.execute(stmt);
			}

			const remainingCategories = await mem.execute(
				"SELECT id, name FROM habit_category WHERE user_id = 'u1'"
			);
			expect(remainingCategories.rows).toHaveLength(1);
			expect(String(remainingCategories.rows[0].id)).toBe('cat-default-old');

			const habits = await mem.execute(
				"SELECT id, category_id FROM habit WHERE user_id = 'u1' ORDER BY id ASC"
			);
			expect(habits.rows.map((row) => String(row.category_id))).toEqual([
				'cat-default-old',
				'cat-default-old'
			]);

			await expect(
				mem.execute(
					"INSERT INTO habit_category (id, user_id, name) VALUES ('cat-new-dup', 'u1', 'Health')"
				)
			).rejects.toThrow();
		} finally {
			mem.close();
		}
	});

	it('migration 0007 deduplicates duplicate (creature_id, item_id) rows keeping equipped copy first', async () => {
		const mem = createClient({ url: 'file::memory:' });
		try {
			await mem.execute('PRAGMA foreign_keys = ON');
			const migrationsDir = join(process.cwd(), 'migrations');
			for (const file of [
				'0000_boring_toxin.sql',
				'0001_overjoyed_scrambler.sql',
				'0002_loving_brother_voodoo.sql',
				'0003_notification_dedupe_key.sql',
				'0004_db_constraint_hardening.sql',
				'0005_notification_dismissed_at.sql',
				'0006_schema_hygiene.sql'
			]) {
				const sqlText = readFileSync(join(migrationsDir, file), 'utf8');
				for (const stmt of splitStatements(sqlText)) {
					await mem.execute(stmt);
				}
			}

			await mem.execute(
				"INSERT INTO user (id, email, username, password_hash) VALUES ('u1', 'a@example.com', 'alice', 'hash')"
			);
			await mem.execute(
				"INSERT INTO creature (id, user_id, name, class, race) VALUES ('c1', 'u1', 'Ember', 'warrior', 'human')"
			);
			// Duplicate item_id rows: one unequipped inserted first, one equipped inserted second.
			await mem.execute(
				"INSERT INTO creature_equipment (id, creature_id, slot, item_id, equipped) VALUES ('eq-unequipped', 'c1', 'weapon', 'common-sword', 0)"
			);
			await mem.execute(
				"INSERT INTO creature_equipment (id, creature_id, slot, item_id, equipped) VALUES ('eq-equipped', 'c1', 'weapon', 'common-sword', 1)"
			);

			const migration0007 = readFileSync(
				join(migrationsDir, '0007_gold_and_equipment_shop.sql'),
				'utf8'
			);
			for (const stmt of splitStatements(migration0007)) {
				await mem.execute(stmt);
			}

			const remaining = await mem.execute(
				"SELECT id, equipped FROM creature_equipment WHERE creature_id = 'c1'"
			);
			expect(remaining.rows).toHaveLength(1);
			expect(String(remaining.rows[0].id)).toBe('eq-equipped');
			expect(Number(remaining.rows[0].equipped)).toBe(1);

			await expect(
				mem.execute(
					"INSERT INTO creature_equipment (id, creature_id, slot, item_id, equipped) VALUES ('eq-dup', 'c1', 'weapon', 'common-sword', 0)"
				)
			).rejects.toThrow();
		} finally {
			mem.close();
		}
	});
});
