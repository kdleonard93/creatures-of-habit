import 'dotenv/config';
import type { Client } from '@libsql/client';
import { createScriptClient } from './lib/dbTarget';

/**
 * Apply additive schema changes idempotently to the configured database.
 * Additive only: adds missing columns, backfills quest_date from created_at,
 * and creates missing unique indexes after verifying no duplicate rows exist.
 * Never drops or rewrites a table, so existing data is preserved.
 *
 * Targets the local database by default; pass --remote for Turso. Snapshot the
 * target first (for example `pnpm db:backup --remote` or `turso db dump`).
 * Dry-run is the default; pass --apply to execute.
 *
 *   pnpm db:apply-additive              # dry run (local)
 *   pnpm db:apply-additive --apply      # execute (local)
 *   pnpm db:apply-additive --remote     # dry run (Turso)
 */

interface ColumnPlan {
	table: string;
	column: string;
	definition: string;
}

interface UniqueIndexPlan {
	name: string;
	table: string;
	columns: string;
	duplicateCheckExpr: string;
}

const COLUMNS: ColumnPlan[] = [
	{ table: 'user', column: 'is_admin', definition: 'integer NOT NULL DEFAULT false' },
	{ table: 'user', column: 'timezone', definition: 'text' },
	{
		table: 'creature_stats',
		column: 'level_stat_points_spent',
		definition: 'integer NOT NULL DEFAULT 0'
	},
	{ table: 'contacts', column: 'status', definition: "text NOT NULL DEFAULT 'new'" },
	{ table: 'contacts', column: 'flagged', definition: 'integer NOT NULL DEFAULT false' },
	{ table: 'user_waitlist', column: 'status', definition: "text NOT NULL DEFAULT 'new'" },
	{ table: 'user_waitlist', column: 'flagged', definition: 'integer NOT NULL DEFAULT false' },
	{ table: 'quest_instances', column: 'quest_date', definition: "text NOT NULL DEFAULT ''" },
	{ table: 'quest_questions', column: 'choice_a_outcome', definition: 'text' },
	{ table: 'quest_questions', column: 'choice_b_outcome', definition: 'text' }
];

const UNIQUE_INDEXES: UniqueIndexPlan[] = [
	{
		name: 'unique_habit_completion_day',
		table: 'habit_completion',
		columns: 'habit_id, completed_at',
		duplicateCheckExpr: 'habit_id, completed_at'
	},
	{
		name: 'unique_user_quest_date',
		table: 'quest_instances',
		columns: 'user_id, quest_date',
		duplicateCheckExpr: "user_id, COALESCE(NULLIF(quest_date, ''), date(created_at), substr(created_at, 1, 10))"
	}
];

async function hasColumn(client: Client, table: string, column: string): Promise<boolean> {
	const info = await client.execute(`PRAGMA table_info(${table})`);
	return info.rows.some((row) => String(row.name) === column);
}

async function hasIndex(client: Client, name: string): Promise<boolean> {
	const result = await client.execute(
		`SELECT name FROM sqlite_master WHERE type = 'index' AND name = '${name}'`
	);
	return result.rows.length > 0;
}

async function main() {
	const apply = process.argv.includes('--apply');
	const { client } = createScriptClient();

	const statements: string[] = [];
	const hasQuestDateNow = await hasColumn(client, 'quest_instances', 'quest_date');

	for (const plan of COLUMNS) {
		if (!(await hasColumn(client, plan.table, plan.column))) {
			statements.push(`ALTER TABLE ${plan.table} ADD COLUMN ${plan.column} ${plan.definition}`);
		}
	}

	// Backfill quest_date for existing rows whenever the column is newly added or has blank values.
	let needsQuestDateBackfill = !hasQuestDateNow;
	if (hasQuestDateNow) {
		const blanks = await client.execute(
			"SELECT count() AS c FROM quest_instances WHERE quest_date = '' OR quest_date IS NULL"
		);
		needsQuestDateBackfill = Number(blanks.rows[0]?.c ?? 0) > 0;
	}
	if (needsQuestDateBackfill) {
		statements.push(
			"UPDATE quest_instances SET quest_date = COALESCE(date(created_at), substr(created_at, 1, 10)) WHERE quest_date = '' OR quest_date IS NULL"
		);
	}

	for (const idx of UNIQUE_INDEXES) {
		if (!(await hasIndex(client, idx.name))) {
			const groupExpr =
				idx.table === 'quest_instances' && !hasQuestDateNow
					? 'user_id, COALESCE(date(created_at), substr(created_at, 1, 10))'
					: idx.duplicateCheckExpr;
			const dupes = await client.execute(
				`SELECT count() AS c FROM (SELECT 1 FROM ${idx.table} GROUP BY ${groupExpr} HAVING count() > 1 LIMIT 1)`
			);
			const duplicates = Number(dupes.rows[0]?.c ?? 0);
			if (duplicates > 0) {
				throw new Error(
					`Cannot create ${idx.name}: duplicate rows exist in ${idx.table}. Run pnpm db:check-drift to inspect and resolve them first.`
				);
			}
			statements.push(`CREATE UNIQUE INDEX ${idx.name} ON ${idx.table} (${idx.columns})`);
		}
	}

	if (statements.length === 0) {
		console.log('No changes needed; the database already matches.');
		client.close();
		return;
	}

	console.log(`${apply ? 'Applying' : 'Dry run (pass --apply to execute)'}:\n`);
	for (const statement of statements) console.log(`  ${statement}`);

	if (apply) {
		for (const statement of statements) {
			await client.execute(statement);
			console.log(`  applied: ${statement}`);
		}
		console.log('\nDone.');
	}

	client.close();
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
