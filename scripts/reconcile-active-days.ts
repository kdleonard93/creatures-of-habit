import { pathToFileURL } from 'node:url';
import type { Client } from '@libsql/client';
import { createScriptClient } from './lib/dbTarget';

/**
 * Count active days completed on the old app version after migration 0009 but before the deploy.
 * Run once, right after the deploy (see `MIGRATION_GUIDE.md`).
 * Only raises totals, and awards nothing itself: badges follow on the next new active day.
 * Usage: `pnpm db:reconcile:active-days [--staging | --remote] [--apply]` (dry run, local by default).
 */

const COMPLETION_DAYS = `
	SELECT user_id, COUNT(DISTINCT completed_at) AS days, MAX(completed_at) AS last_day
	FROM habit_completion
	GROUP BY user_id`;

export async function reconcileActiveDays(client: Client, apply: boolean): Promise<number> {
	if (!apply) {
		const result = await client.execute(
			`SELECT COUNT(*) AS total
			FROM "user" JOIN (${COMPLETION_DAYS}) AS history ON history.user_id = "user".id
			WHERE history.days > "user".active_days`
		);
		return Number(result.rows[0].total);
	}

	const result = await client.execute(
		`UPDATE "user"
		SET active_days = history.days,
			last_active_date = MAX(COALESCE("user".last_active_date, ''), history.last_day)
		FROM (${COMPLETION_DAYS}) AS history
		WHERE history.user_id = "user".id AND history.days > "user".active_days`
	);
	return result.rowsAffected;
}

async function main() {
	const apply = process.argv.includes('--apply');
	const { client } = createScriptClient(process.argv, { allowEnvTarget: false });
	try {
		const count = await reconcileActiveDays(client, apply);
		console.log(
			apply
				? `Updated active days for ${count} user(s).`
				: `${count} user(s) need an update. Dry run only, pass --apply to execute.`
		);
	} finally {
		client.close();
	}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	main().catch((error) => {
		console.error(error);
		process.exit(1);
	});
}
