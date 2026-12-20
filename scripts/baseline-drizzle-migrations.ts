import 'dotenv/config';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createScriptClient } from './lib/dbTarget';

/**
 * Record already-applied Drizzle migrations in `__drizzle_migrations` without
 * executing their SQL statements. Useful once on databases that were originally
 * provisioned with `drizzle-kit push` or additive scripts so subsequent
 * `pnpm db:migrate[:remote]` runs only execute newer migrations.
 *
 * Uses the exact table schema, SHA-256 hash, and `created_at` (`when`) values
 * expected by `drizzle-orm` / `drizzle-kit migrate`.
 *
 * Targets the local database by default; pass --remote for Turso.
 * Dry-run is the default; pass --apply to execute.
 * Pass --through <tag> to stop at a specific migration tag.
 *
 *   pnpm db:baseline                                  # dry run (local)
 *   pnpm db:baseline -- --apply                       # execute (local)
 *   pnpm db:baseline -- --remote                      # dry run (Turso)
 *   pnpm db:baseline -- --remote --apply              # execute (Turso)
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

function getArgValue(flag: string): string | null {
	const index = process.argv.indexOf(flag);
	if (index === -1 || index + 1 >= process.argv.length) return null;
	return process.argv[index + 1];
}

async function main() {
	const apply = process.argv.includes('--apply');
	const throughTag = getArgValue('--through');
	const migrationsDir = join(process.cwd(), 'migrations');

	const journal = JSON.parse(
		readFileSync(join(migrationsDir, 'meta', '_journal.json'), 'utf8')
	) as Journal;

	const selectedEntries: JournalEntry[] = [];
	for (const entry of journal.entries) {
		selectedEntries.push(entry);
		if (throughTag && entry.tag === throughTag) {
			break;
		}
	}

	if (throughTag && !selectedEntries.some((entry) => entry.tag === throughTag)) {
		throw new Error(`Migration tag "${throughTag}" not found in migrations/meta/_journal.json`);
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
		console.log('  CREATE TABLE IF NOT EXISTS "__drizzle_migrations" (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)');
	}
	for (const item of toInsert) {
		console.log(`  record ${item.tag} (created_at=${item.createdAt}, hash=${item.hash.slice(0, 12)}...)`);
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
	console.error(error);
	process.exit(1);
});
