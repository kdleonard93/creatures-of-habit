import 'dotenv/config';
import { createScriptClient } from './lib/dbTarget';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Create a consistent logical SQL backup (schema plus data) of the configured database.
 * Read-only against the source. Uses a single read-only batch so remote Turso backups
 * avoid interactive transaction timeouts while staying consistent.
 *
 *   pnpm db:backup [--staging | --remote]
 *
 * Restore with: turso db shell <db> < <file>   (or the SQLite CLI)
 */

function quote(value: unknown): string {
	if (value === null || value === undefined) return 'NULL';
	if (typeof value === 'number') return String(value);
	if (typeof value === 'bigint') return String(value);
	if (value instanceof ArrayBuffer) {
		return `X'${Buffer.from(value).toString('hex')}'`;
	}
	if (ArrayBuffer.isView(value)) {
		return `X'${Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString('hex')}'`;
	}
	return `'${String(value).replace(/'/g, "''")}'`;
}

async function main() {
	const { client, target } = createScriptClient();
	const url = target.remote ? new URL(target.url).host : target.url;

	try {
		const objects = await client.execute(
			"SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 0 ELSE 1 END, name"
		);

		const lines: string[] = [
			`-- Backup of ${url}`,
			`-- ${new Date().toISOString()}`,
			'PRAGMA foreign_keys=OFF;',
			'BEGIN TRANSACTION;'
		];

		for (const row of objects.rows) {
			lines.push(`${String(row.sql)};`);
		}

		const tables = objects.rows
			.filter((r) => String(r.type) === 'table')
			.map((r) => String(r.name));

		if (tables.length > 0) {
			const results = await client.batch(
				tables.map((table) => ({ sql: `SELECT * FROM "${table}"`, args: [] })),
				'read'
			);
			for (let i = 0; i < tables.length; i++) {
				const table = tables[i];
				const data = results[i];
				for (const record of data.rows) {
					const columns = Object.keys(record);
					const values = columns.map((column) => quote(record[column]));
					lines.push(
						`INSERT INTO "${table}" (${columns.map((c) => `"${c}"`).join(', ')}) VALUES (${values.join(', ')});`
					);
				}
			}
		}

		lines.push('COMMIT;');

		const dir = join(process.cwd(), '.test-artifacts', 'backups');
		mkdirSync(dir, { recursive: true });
		const safeName = url.replace(/[^a-z0-9]+/gi, '_');
		const file = join(dir, `${safeName}-${Date.now()}.sql`);
		writeFileSync(file, lines.join('\n'));

		console.log(`Backup written: ${file}`);
		console.log(`Tables: ${tables.length}`);
	} finally {
		client.close();
	}
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
