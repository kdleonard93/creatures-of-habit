import 'dotenv/config';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Client } from '@libsql/client';
import { createScriptClient } from './lib/dbTarget';

/**
 * Record already-applied Drizzle migrations in `__drizzle_migrations` without
 * executing their SQL statements. Useful once on databases that were originally
 * provisioned with `drizzle-kit push` or additive scripts so subsequent
 * `pnpm db:migrate[:remote]` runs only execute newer migrations.
 *
 * Requires an explicit `--through <tag>` cutoff AND validates the target
 * database against the corresponding Drizzle snapshot (`migrations/meta/<idx>_snapshot.json`),
 * checking every required table, column, nullable-column contract, and index
 * before recording any migration.
 *
 * Targets the local database by default; pass --remote for Turso.
 * Dry-run is the default; pass --apply to execute.
 *
 *   pnpm db:baseline -- --through 0001_overjoyed_scrambler                  # dry run (local)
 *   pnpm db:baseline -- --through 0001_overjoyed_scrambler --apply          # execute (local)
 *   pnpm db:baseline -- --remote --through 0001_overjoyed_scrambler         # dry run (Turso)
 *   pnpm db:baseline -- --remote --through 0001_overjoyed_scrambler --apply # execute (Turso)
 */

interface JournalEntry {
	idx: number;
	version: string;
	when: number;
	tag: string;
	breakpoints: boolean;
}

interface Journal {
	entries: JournalEntry[];
}

interface SnapshotColumn {
	name: string;
	type: string;
	primaryKey: boolean;
	notNull: boolean;
}

interface SnapshotIndex {
	name: string;
	columns: string[];
	isUnique: boolean;
	where?: string;
}

interface SnapshotTable {
	name: string;
	columns: Record<string, SnapshotColumn>;
	indexes: Record<string, SnapshotIndex>;
}

interface DrizzleSnapshot {
	tables: Record<string, SnapshotTable>;
}

interface LiveIndex {
	name: string;
	isUnique: boolean;
	partial: boolean;
	whereClause: string | null;
	columns: string[];
}

function normalizeSqlPredicate(predicate: string): string {
	return predicate.replace(/[`"]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function extractWhereClause(createIndexSql: string | null): string | null {
	if (!createIndexSql) return null;
	const match = /\bWHERE\s+(.+)$/i.exec(createIndexSql.trim());
	return match ? match[1].trim() : null;
}

function parseRequiredThroughTag(argv: string[]): string {
	const index = argv.indexOf('--through');
	if (index === -1) {
		throw new Error(
			'Missing required --through <migration_tag> cutoff. Example: pnpm db:baseline -- --through 0001_overjoyed_scrambler'
		);
	}
	const value = argv[index + 1];
	if (!value || value.startsWith('-')) {
		throw new Error(
			'Flag --through requires a migration tag value (for example: --through 0001_overjoyed_scrambler).'
		);
	}
	return value;
}

async function getLiveTableIndexes(client: Client, tableName: string): Promise<LiveIndex[]> {
	const [list, master] = await Promise.all([
		client.execute(`PRAGMA index_list("${tableName}")`),
		client.execute({
			sql: "SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = ?",
			args: [tableName]
		})
	]);
	const sqlByName = new Map(
		master.rows.map((row) => [String(row.name), row.sql ? String(row.sql) : null])
	);
	const result: LiveIndex[] = [];

	for (const row of list.rows) {
		const idxName = String(row.name);
		const isUnique = Number(row.unique) === 1;
		// PRAGMA index_list exposes partial indexes (indexes with a WHERE clause)
		// via the `partial` column.
		const partial = Number(row.partial) === 1;
		const whereClause = partial ? extractWhereClause(sqlByName.get(idxName) ?? null) : null;
		const info = await client.execute(`PRAGMA index_info("${idxName}")`);
		const columns = info.rows
			.sort((a, b) => Number(a.seqno) - Number(b.seqno))
			.map((col) => String(col.name));
		result.push({ name: idxName, isUnique, partial, whereClause, columns });
	}

	return result;
}

function hasMatchingIndex(liveIndexes: LiveIndex[], expected: SnapshotIndex): boolean {
	const expectedPartial = Boolean(expected.where);
	return liveIndexes.some((live) => {
		if (expectedPartial) {
			if (!live.partial || !live.whereClause || !expected.where) {
				return false;
			}
			if (normalizeSqlPredicate(live.whereClause) !== normalizeSqlPredicate(expected.where)) {
				return false;
			}
		} else if (live.partial) {
			// A partial index only protects rows matching its WHERE clause and can never
			// satisfy a snapshot index that expects full-table uniqueness/coverage.
			return false;
		}
		if (expected.isUnique && !live.isUnique) {
			return false;
		}
		// Match on exact ordered columns (whether the index keeps the snapshot name
		// or is an equivalent SQLite autoindex / inline UNIQUE constraint).
		if (live.columns.length !== expected.columns.length) {
			return false;
		}
		return live.columns.every((col, idx) => col === expected.columns[idx]);
	});
}

async function verifySnapshotApplied(
	client: Client,
	migrationsDir: string,
	entry: JournalEntry
): Promise<string[]> {
	const snapshotName = `${String(entry.idx).padStart(4, '0')}_snapshot.json`;
	const snapshotPath = join(migrationsDir, 'meta', snapshotName);
	const snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8')) as DrizzleSnapshot;

	const problems: string[] = [];

	for (const table of Object.values(snapshot.tables)) {
		const info = await client.execute(`PRAGMA table_info("${table.name}")`);
		if (info.rows.length === 0) {
			problems.push(`missing table "${table.name}"`);
			continue;
		}

		const liveColumns = new Map<string, { notNull: boolean }>();
		for (const row of info.rows) {
			liveColumns.set(String(row.name), { notNull: Number(row.notnull) === 1 });
		}

		for (const col of Object.values(table.columns)) {
			const live = liveColumns.get(col.name);
			if (!live) {
				problems.push(`missing column "${table.name}.${col.name}"`);
				continue;
			}
			// Enforce nullable-column contract (for example quest_date and quest outcome columns
			// must be nullable so rollback / static fallback writes remain valid).
			if (!col.notNull && live.notNull) {
				problems.push(
					`column "${table.name}.${col.name}" is NOT NULL but snapshot requires nullable`
				);
			}
		}

		const expectedIndexes = Object.values(table.indexes ?? {});
		if (expectedIndexes.length > 0) {
			const liveIndexes = await getLiveTableIndexes(client, table.name);
			for (const idx of expectedIndexes) {
				if (!hasMatchingIndex(liveIndexes, idx)) {
					const kind = idx.isUnique ? 'unique index' : 'index';
					problems.push(
						`missing ${kind} "${idx.name}" on "${table.name}(${idx.columns.join(', ')})"`
					);
				}
			}
		}
	}

	return problems;
}

async function main() {
	const apply = process.argv.includes('--apply');
	const throughTag = parseRequiredThroughTag(process.argv);
	const migrationsDir = join(process.cwd(), 'migrations');

	const journal = JSON.parse(
		readFileSync(join(migrationsDir, 'meta', '_journal.json'), 'utf8')
	) as Journal;

	const selectedEntries: JournalEntry[] = [];
	for (const entry of journal.entries) {
		selectedEntries.push(entry);
		if (entry.tag === throughTag) {
			break;
		}
	}

	const cutoffEntry = selectedEntries.find((entry) => entry.tag === throughTag);
	if (!cutoffEntry) {
		const available = journal.entries.map((e) => e.tag).join(', ');
		throw new Error(
			`Migration tag "${throughTag}" not found in migrations/meta/_journal.json. Available: ${available}`
		);
	}

	const planned = selectedEntries.map((entry) => {
		const sqlText = readFileSync(join(migrationsDir, `${entry.tag}.sql`), 'utf8');
		const hash = createHash('sha256').update(sqlText).digest('hex');
		return {
			tag: entry.tag,
			hash,
			createdAt: entry.when
		};
	});

	const { client } = createScriptClient();

	// Verify the target DB satisfies the full cumulative Drizzle snapshot at the chosen cutoff.
	const problems = await verifySnapshotApplied(client, migrationsDir, cutoffEntry);
	if (problems.length > 0) {
		client.close();
		throw new Error(
			`Refusing to baseline through "${cutoffEntry.tag}"; target database does not match snapshot:\n  - ${problems.join('\n  - ')}\nPass an earlier --through tag or run pnpm db:migrate instead.`
		);
	}

	const tableCheck = await client.execute(
		"SELECT name FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'"
	);
	const tableExists = tableCheck.rows.length > 0;

	const existingCreatedAt = new Set<number>();
	const existingHashes = new Set<string>();
	if (tableExists) {
		const existing = await client.execute('SELECT hash, created_at FROM "__drizzle_migrations"');
		for (const row of existing.rows) {
			existingHashes.add(String(row.hash));
			existingCreatedAt.add(Number(row.created_at));
		}
	}

	const toInsert = planned.filter(
		(item) => !existingHashes.has(item.hash) && !existingCreatedAt.has(item.createdAt)
	);

	if (toInsert.length === 0) {
		console.log('All selected migrations are already recorded in __drizzle_migrations.');
		client.close();
		return;
	}

	console.log(`${apply ? 'Applying' : 'Dry run (pass --apply to execute)'}:`);
	if (!tableExists) {
		console.log(
			'  CREATE TABLE IF NOT EXISTS "__drizzle_migrations" (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)'
		);
	}
	for (const item of toInsert) {
		console.log(
			`  record ${item.tag} (created_at=${item.createdAt}, hash=${item.hash.slice(0, 12)}...)`
		);
	}

	if (apply) {
		await client.execute(
			'CREATE TABLE IF NOT EXISTS "__drizzle_migrations" (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)'
		);
		for (const item of toInsert) {
			await client.execute({
				sql: 'INSERT INTO "__drizzle_migrations" ("hash", "created_at") VALUES (?, ?)',
				args: [item.hash, item.createdAt]
			});
			console.log(`  recorded: ${item.tag}`);
		}
		console.log('\nDone. Future `pnpm db:migrate` runs will start after these migrations.');
	}

	client.close();
}

main().catch((error) => {
	console.error(error instanceof Error ? error.message : error);
	process.exit(1);
});
