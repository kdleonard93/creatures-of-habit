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

describe('0011 weekly boss fight migration', () => {
	const migrationsDir = join(process.cwd(), 'migrations');
	const files = readdirSync(migrationsDir)
		.filter((name) => name.endsWith('.sql'))
		.sort();
	const targetIndex = files.findIndex((name) => name.startsWith('0011_'));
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

	it('adds the boss tables, columns, and unique indexes only and the drift checker sees them', async () => {
		expect(targetFile).toBeDefined();
		mkdirSync(join(process.cwd(), '.test-artifacts'), { recursive: true });
		filePath = join(
			process.cwd(),
			'.test-artifacts',
			`boss-migration-${process.pid}-${randomUUID()}.db`
		);
		client = createClient({ url: `file:${filePath}` });

		for (const name of files.slice(0, targetIndex)) {
			const statements = splitStatements(readFileSync(join(migrationsDir, name), 'utf8'));
			for (const statement of statements) {
				await client.execute(statement);
			}
		}

		const before = runDriftCheck(filePath);
		expect(before.status).toBe(1);
		expect(before.stdout).toContain('boss_encounter: MISSING');
		expect(before.stdout).toContain('boss_encounter_day: MISSING');
		expect(before.stdout).toContain('unique_boss_encounter_user_week: MISSING');
		expect(before.stdout).toContain('unique_boss_encounter_day: MISSING');

		const statements = splitStatements(readFileSync(join(migrationsDir, targetFile), 'utf8'));
		expect(statements.length).toBeGreaterThan(0);
		expect(
			statements.every((statement) => /^CREATE (TABLE|INDEX|UNIQUE INDEX)\b/i.test(statement))
		).toBe(true);

		for (const statement of statements) {
			await client.execute(statement);
		}
		// A fight started before later migrations must survive them.
		await client.execute('PRAGMA foreign_keys = OFF');
		await client.execute(
			`INSERT INTO boss_encounter (id, user_id, week_start, boss_key, story_intro, story_win, story_loss, total_planned_hits, boss_health, boss_health_max, hearts, hearts_max) VALUES ('old', 'u1', '2026-01-05', 'ironhorn', 'i', 'w', 'l', 10, 500, 700, 4, 5)`
		);
		await client.execute(
			`INSERT INTO boss_encounter_day (id, encounter_id, day, planned_habit_ids, planned_hits, actual_hits, settled) VALUES ('old-day', 'old', '2026-01-05', '[]', 5, 2, 0)`
		);
		for (const laterName of files.slice(targetIndex + 1)) {
			const laterStatements = splitStatements(
				readFileSync(join(migrationsDir, laterName), 'utf8')
			);
			for (const statement of laterStatements) {
				await client.execute(statement);
			}
		}

		const old = await client.execute(
			`SELECT status, hearts, hearts_max, player_health_max, skill_uses, empowered_hits FROM boss_encounter WHERE id = 'old'`
		);
		expect(old.rows[0]).toMatchObject({
			status: 'active',
			hearts: 4,
			hearts_max: 5,
			player_health_max: 0,
			skill_uses: 0,
			empowered_hits: 0
		});
		const oldDay = await client.execute(
			`SELECT planned_hits, actual_hits, settled FROM boss_encounter_day WHERE id = 'old-day'`
		);
		expect(oldDay.rows[0]).toMatchObject({ planned_hits: 5, actual_hits: 2, settled: 0 });

		const encounterColumns = await client.execute('PRAGMA table_info("boss_encounter")');
		expect(encounterColumns.rows.map((row) => String(row.name))).toEqual(
			expect.arrayContaining([
				'user_id',
				'week_start',
				'boss_key',
				'story_intro',
				'story_win',
				'story_loss',
				'total_planned_hits',
				'boss_health',
				'boss_health_max',
				'hearts',
				'hearts_max',
				'player_health_max',
				'skill_uses',
				'empowered_hits',
				'status',
				'created_at',
				'ended_at'
			])
		);
		const dayColumns = await client.execute('PRAGMA table_info("boss_encounter_day")');
		expect(dayColumns.rows.map((row) => String(row.name))).toEqual(
			expect.arrayContaining([
				'encounter_id',
				'day',
				'planned_habit_ids',
				'planned_hits',
				'actual_hits',
				'settled'
			])
		);

		const after = runDriftCheck(filePath);
		expect(after.status).toBe(0);
		expect(after.stdout).toContain('boss_encounter: ok');
		expect(after.stdout).toContain('boss_encounter_day: ok');
		expect(after.stdout).toContain('No drift');
	});
});
