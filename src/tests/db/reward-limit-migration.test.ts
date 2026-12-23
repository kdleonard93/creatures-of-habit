import { describe, it, expect, afterEach } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

function runDriftCheck(filePath: string) {
	return spawnSync('pnpm', ['exec', 'tsx', 'scripts/check-schema-drift.ts'], {
		cwd: process.cwd(),
		env: {
			...process.env,
			DB_TARGET: 'local',
			LOCAL_DATABASE_URL: `file:${filePath}`,
			TURSO_DATABASE_URL: '',
			TURSO_AUTH_TOKEN: ''
		},
		encoding: 'utf8'
	});
}

function splitStatements(sqlText: string): string[] {
	return sqlText
		.split('--> statement-breakpoint')
		.map((part) => part.trim())
		.filter(Boolean);
}

describe('0010 daily reward limit migration', () => {
	const migrationsDir = join(process.cwd(), 'migrations');
	const files = readdirSync(migrationsDir)
		.filter((name) => name.endsWith('.sql'))
		.sort();
	const targetIndex = files.findIndex((name) => name.startsWith('0010_'));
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

	it('adds reward_date and rewarded_completions without a backfill and the drift checker sees both', async () => {
		expect(targetFile).toBeDefined();
		mkdirSync(join(process.cwd(), '.test-artifacts'), { recursive: true });
		filePath = join(
			process.cwd(),
			'.test-artifacts',
			`reward-limit-migration-${process.pid}-${randomUUID()}.db`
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
				`INSERT INTO \`user\` (id, email, username, password_hash) VALUES ('u1', 'one@example.com', 'one', 'hash')`
			],
			'write'
		);

		const before = runDriftCheck(filePath);
		expect(before.status).toBe(1);
		expect(before.stdout).toContain(
			'user: MISSING reward_date, rewarded_completions'
		);

		const statements = splitStatements(readFileSync(join(migrationsDir, targetFile), 'utf8'));
		expect(statements.length).toBeGreaterThan(0);
		expect(
			statements.every((statement) => /^ALTER TABLE \S+ ADD\b/i.test(statement))
		).toBe(true);

		for (const statement of statements) {
			await client.execute(statement);
		}

		// Apply any later migrations so the full drift checker can see the current schema.
		for (const laterName of files.slice(targetIndex + 1)) {
			const laterStatements = splitStatements(
				readFileSync(join(migrationsDir, laterName), 'utf8')
			);
			for (const statement of laterStatements) {
				await client.execute(statement);
			}
		}

		const columns = await client.execute('PRAGMA table_info("user")');
		const names = columns.rows.map((row) => String(row.name));
		expect(names).toEqual(expect.arrayContaining(['reward_date', 'rewarded_completions']));

		const users = await client.execute(
			'SELECT id, reward_date, rewarded_completions FROM "user" ORDER BY id'
		);
		expect(users.rows.map((row) => ({ ...row }))).toEqual([
			{ id: 'u1', reward_date: null, rewarded_completions: 0 }
		]);

		const after = runDriftCheck(filePath);
		expect(after.status).toBe(0);
		expect(after.stdout).toContain('user: ok');
		expect(after.stdout).toContain('No drift');
	});
});
