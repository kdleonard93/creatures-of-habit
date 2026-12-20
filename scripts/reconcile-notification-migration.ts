import 'dotenv/config';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Client } from '@libsql/client';
import { createScriptClient } from './lib/dbTarget';

/**
 * Reconcile a database that already applied the temporary pre-release
 * `0002_sleepy_blazing_skull` migration (which created `notification` with
 * `dedupe_key` already present).
 *
 * The canonical chain is `0002_loving_brother_voodoo` (creates `notification`)
 * followed by `0003_notification_dedupe_key` (adds `dedupe_key` and its unique
 * index). Running that chain against a legacy `0002_sleepy_blazing_skull`
 * database would retry `CREATE TABLE notification` and `ALTER TABLE ADD
 * dedupe_key`, both of which would fail.
 *
 * This script verifies the live `notification` schema matches `0003`, then
 * atomically replaces the legacy migration-history row with the canonical
 * `0002` + `0003` records. Afterwards `pnpm db:migrate[:remote]` resumes after
 * `0003`.
 *
 * Targets the local database by default; pass --remote for Turso.
 * Dry-run is the default; pass --apply to execute.
 *
 *   pnpm db:reconcile:notification-migration                                      # dry run (local)
 *   pnpm db:reconcile:notification-migration --apply                              # execute (local)
 *   pnpm db:reconcile:notification-migration --remote                             # dry run (Turso)
 *   pnpm db:reconcile:notification-migration --remote --apply                     # execute (Turso)
 */

const LEGACY_TAG = '0002_sleepy_blazing_skull';
const LEGACY_HASH = 'f7d48f75cd2b47b9a8bb73d59660a59d7b50cea6cb152ce387773305864db149';
const LEGACY_CREATED_AT = 1797749770489;
const CANONICAL_TAGS = ['0002_loving_brother_voodoo', '0003_notification_dedupe_key'];

const EXPECTED_NOTIFICATION_COLUMNS = [
	{ name: 'id', notNull: true, primaryKey: true },
	{ name: 'user_id', notNull: true, primaryKey: false },
	{ name: 'type', notNull: true, primaryKey: false },
	{ name: 'habit_id', notNull: false, primaryKey: false },
	{ name: 'dedupe_key', notNull: false, primaryKey: false },
	{ name: 'title', notNull: true, primaryKey: false },
	{ name: 'body', notNull: true, primaryKey: false },
	{ name: 'read_at', notNull: false, primaryKey: false },
	{ name: 'created_at', notNull: true, primaryKey: false }
];

const EXPECTED_NOTIFICATION_INDEXES = [
	{
		name: 'notification_dedupe_key_unique',
		columns: ['dedupe_key'],
		isUnique: true
	},
	{
		name: 'idx_notification_user_read',
		columns: ['user_id', 'read_at'],
		isUnique: false
	},
	{
		name: 'idx_notification_user_type_created',
		columns: ['user_id', 'type', 'created_at'],
		isUnique: false
	}
];

interface JournalEntry {
	idx: number;
	when: number;
	tag: string;
}

interface Journal {
	entries: JournalEntry[];
}

interface PlannedRecord {
	tag: string;
	hash: string;
	createdAt: number;
}

interface MigrationRow {
	hash: string;
	createdAt: number;
}

async function verifyNotificationSchema(client: Client): Promise<string[]> {
	const problems: string[] = [];
	const info = await client.execute('PRAGMA table_info("notification")');
	if (info.rows.length === 0) {
		problems.push('missing table "notification"');
		return problems;
	}

	const liveColumns = new Map(
		info.rows.map((row) => [
			String(row.name),
			{ notNull: Number(row.notnull) === 1, primaryKey: Number(row.pk) === 1 }
		])
	);
	for (const column of EXPECTED_NOTIFICATION_COLUMNS) {
		const live = liveColumns.get(column.name);
		if (!live) {
			problems.push(`missing column "notification.${column.name}"`);
			continue;
		}
		if (live.notNull !== column.notNull) {
			problems.push(
				`column "notification.${column.name}" nullability does not match the canonical 0003 state`
			);
		}
		if (live.primaryKey !== column.primaryKey) {
			problems.push(
				`column "notification.${column.name}" primary-key constraint does not match the canonical 0003 state`
			);
		}
	}

	const indexList = await client.execute('PRAGMA index_list("notification")');
	for (const expected of EXPECTED_NOTIFICATION_INDEXES) {
		let matched = false;
		for (const row of indexList.rows) {
			const name = String(row.name);
			const unique = Number(row.unique) === 1;
			// A partial index cannot stand in for a full-table canonical index.
			const partial = Number(row.partial) === 1;
			if (name !== expected.name || unique !== expected.isUnique || partial) continue;
			const indexInfo = await client.execute(`PRAGMA index_info("${name}")`);
			const columns = indexInfo.rows
				.sort((a, b) => Number(a.seqno) - Number(b.seqno))
				.map((col) => String(col.name));
			if (
				columns.length === expected.columns.length &&
				columns.every((col, idx) => col === expected.columns[idx])
			) {
				matched = true;
				break;
			}
		}
		if (!matched) {
			const kind = expected.isUnique ? 'unique index' : 'index';
			problems.push(
				`missing ${kind} "${expected.name}" on "notification(${expected.columns.join(', ')})"`
			);
		}
	}

	return problems;
}

function loadCanonicalRecords(migrationsDir: string): PlannedRecord[] {
	const journal = JSON.parse(
		readFileSync(join(migrationsDir, 'meta', '_journal.json'), 'utf8')
	) as Journal;

	return CANONICAL_TAGS.map((tag) => {
		const entry = journal.entries.find((item) => item.tag === tag);
		if (!entry) {
			throw new Error(`Migration tag "${tag}" not found in migrations/meta/_journal.json`);
		}
		const sqlText = readFileSync(join(migrationsDir, `${tag}.sql`), 'utf8');
		return {
			tag,
			hash: createHash('sha256').update(sqlText).digest('hex'),
			createdAt: entry.when
		};
	});
}

async function main() {
	const apply = process.argv.includes('--apply');
	const migrationsDir = join(process.cwd(), 'migrations');
	const canonical = loadCanonicalRecords(migrationsDir);
	const { client } = createScriptClient();

	try {
		const tableCheck = await client.execute(
			"SELECT name FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'"
		);
		if (tableCheck.rows.length === 0) {
			console.log(
				'No __drizzle_migrations table; there is no legacy migration record to reconcile.'
			);
			return;
		}

		const existingResult = await client.execute(
			'SELECT hash, created_at FROM "__drizzle_migrations"'
		);
		const existing: MigrationRow[] = existingResult.rows.map((row) => ({
			hash: String(row.hash),
			createdAt: Number(row.created_at)
		}));

		const legacyRows = existing.filter(
			(row) => row.hash === LEGACY_HASH || row.createdAt === LEGACY_CREATED_AT
		);
		if (legacyRows.length === 0) {
			console.log(`No legacy "${LEGACY_TAG}" migration record found; nothing to reconcile.`);
			return;
		}

		const problems = await verifyNotificationSchema(client);
		if (problems.length > 0) {
			throw new Error(
				`Refusing to reconcile "${LEGACY_TAG}"; notification schema does not match the canonical 0003 state:\n  - ${problems.join('\n  - ')}\nApply pending migrations or restore the backup before retrying.`
			);
		}

		const existingHashes = new Set(existing.map((row) => row.hash));
		const existingCreatedAt = new Set(existing.map((row) => row.createdAt));
		const toInsert = canonical.filter(
			(item) => !existingHashes.has(item.hash) && !existingCreatedAt.has(item.createdAt)
		);

		console.log(
			`${apply ? 'Applying' : 'Dry run (pass --apply to execute)'} reconciliation for legacy "${LEGACY_TAG}":`
		);
		for (const row of legacyRows) {
			console.log(
				`  remove ${LEGACY_TAG} record (created_at=${row.createdAt}, hash=${row.hash.slice(0, 12)}...)`
			);
		}
		for (const item of toInsert) {
			console.log(
				`  record ${item.tag} (created_at=${item.createdAt}, hash=${item.hash.slice(0, 12)}...)`
			);
		}

		if (apply) {
			const tx = await client.transaction('write');
			try {
				for (const row of legacyRows) {
					await tx.execute({
						sql: 'DELETE FROM "__drizzle_migrations" WHERE hash = ? AND created_at = ?',
						args: [row.hash, row.createdAt]
					});
				}
				for (const item of toInsert) {
					await tx.execute({
						sql: 'INSERT INTO "__drizzle_migrations" ("hash", "created_at") VALUES (?, ?)',
						args: [item.hash, item.createdAt]
					});
				}
				await tx.commit();
			} catch (error) {
				await tx.rollback();
				throw error;
			}
			console.log(
				`\nDone. Run pnpm db:migrate${process.argv.includes('--remote') ? ':remote' : ''}; it will resume after ${CANONICAL_TAGS[CANONICAL_TAGS.length - 1]}.`
			);
		}
	} finally {
		client.close();
	}
}

main().catch((error) => {
	console.error(error instanceof Error ? error.message : error);
	process.exit(1);
});
