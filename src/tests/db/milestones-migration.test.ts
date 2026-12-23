import { describe, it, expect, afterEach } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

function splitStatements(sqlText: string): string[] {
	return sqlText
		.split('--> statement-breakpoint')
		.map((part) => part.trim())
		.filter(Boolean);
}

describe('0009 active-day milestone migration', () => {
	const migrationsDir = join(process.cwd(), 'migrations');
	const files = readdirSync(migrationsDir)
		.filter((name) => name.endsWith('.sql'))
		.sort();
	const targetIndex = files.findIndex((name) => name.startsWith('0009_'));
	const targetFile = files[targetIndex];
	let client: Client | null = null;
	let filePath: string | null = null;

	afterEach(() => {
		client?.close();
		client = null;
		if (filePath) {
			for (const suffix of ['', '-wal', '-shm']) {
				rmSync(`${filePath}${suffix}`, { force: true });
			}
		}
	});

	it('only adds schema and backfills active_days and last_active_date from distinct completion days', async () => {
		mkdirSync(join(process.cwd(), '.test-artifacts'), { recursive: true });
		filePath = join(
			process.cwd(),
			'.test-artifacts',
			`milestone-migration-${process.pid}-${randomUUID()}.db`
		);
		client = createClient({ url: `file:${filePath}` });

		for (const name of files.slice(0, targetIndex)) {
			const statements = splitStatements(readFileSync(join(migrationsDir, name), 'utf8'));
			for (const statement of statements) {
				await client.execute(statement);
			}
		}

		await client.batch(
			[
				`INSERT INTO \`user\` (id, email, username, password_hash) VALUES ('u1', 'one@example.com', 'one', 'hash')`,
				`INSERT INTO \`user\` (id, email, username, password_hash) VALUES ('u2', 'two@example.com', 'two', 'hash')`,
				`INSERT INTO habit (id, user_id, title, difficulty, start_date) VALUES ('h1', 'u1', 'Walk', 'easy', '2026-01-01')`,
				`INSERT INTO habit (id, user_id, title, difficulty, start_date) VALUES ('h2', 'u1', 'Read', 'easy', '2026-01-01')`,
				`INSERT INTO habit_completion (id, habit_id, user_id, completed_at, experience_earned) VALUES ('c1', 'h1', 'u1', '2026-01-01', 10)`,
				`INSERT INTO habit_completion (id, habit_id, user_id, completed_at, experience_earned) VALUES ('c2', 'h2', 'u1', '2026-01-01', 10)`,
				`INSERT INTO habit_completion (id, habit_id, user_id, completed_at, experience_earned) VALUES ('c3', 'h1', 'u1', '2026-01-03', 10)`,
				`INSERT INTO habit_completion (id, habit_id, user_id, completed_at, experience_earned) VALUES ('c4', 'h2', 'u1', '2026-01-03', 10)`
			],
			'write'
		);

		const migrationSql = readFileSync(join(migrationsDir, targetFile), 'utf8');
		const statements = splitStatements(migrationSql);
		expect(
			statements.every((statement) =>
				/^(CREATE TABLE|CREATE (UNIQUE )?INDEX|ALTER TABLE \S+ ADD|UPDATE)\b/i.test(statement)
			)
		).toBe(true);
		const alterStatements = statements.filter((statement) =>
			/^ALTER\s+TABLE/i.test(statement)
		);
		expect(alterStatements.every((statement) => /^ALTER\s+TABLE\s+\S+\s+ADD\b/i.test(statement))).toBe(
			true
		);

		for (const statement of statements) {
			await client.execute(statement);
		}

		const users = await client.execute(
			'SELECT id, active_days, last_active_date FROM "user" ORDER BY id'
		);
		expect(users.rows.map((row) => ({ ...row }))).toEqual([
			{ id: 'u1', active_days: 2, last_active_date: '2026-01-03' },
			{ id: 'u2', active_days: 0, last_active_date: null }
		]);

		const table = await client.execute(
			"SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'user_milestone'"
		);
		expect(table.rows).toHaveLength(1);
		const columns = await client.execute('PRAGMA table_info(user_milestone)');
		expect(columns.rows.map((row) => String(row.name))).toEqual([
			'id',
			'user_id',
			'milestone_key',
			'unlocked_at'
		]);
		const indexes = await client.execute(
			"SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'unique_user_milestone_key'"
		);
		expect(indexes.rows).toHaveLength(1);
	});
});
