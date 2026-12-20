import 'dotenv/config';
import { createScriptClient } from './lib/dbTarget';

/**
 * Report schema drift between the code's expected columns/indexes and the
 * configured database, plus duplicate-row pre-checks before unique indexes are
 * applied. Targets the local database by default; pass --remote for Turso.
 *
 * Read-only. Run with: pnpm db:check-drift [--remote]
 */

const EXPECTED: Record<string, string[]> = {
	user: ['is_admin', 'timezone'],
	creature_stats: ['level_stat_points_spent'],
	contacts: ['status', 'flagged'],
	user_waitlist: ['status', 'flagged'],
	quest_instances: ['quest_date'],
	quest_questions: ['choice_a_outcome', 'choice_b_outcome']
};

const REQUIRED_INDEXES = ['unique_habit_completion_day', 'unique_user_quest_date'];

async function main() {
	const { client } = createScriptClient();

	let drift = false;
	const tableColumns = new Map<string, string[]>();

	for (const [table, columns] of Object.entries(EXPECTED)) {
		const info = await client.execute(`PRAGMA table_info(${table})`);
		const present = info.rows.map((row) => String(row.name));
		tableColumns.set(table, present);
		const missing = columns.filter((column) => !present.includes(column));
		if (missing.length > 0) drift = true;
		console.log(`${table}: ${missing.length ? `MISSING ${missing.join(', ')}` : 'ok'}`);
	}

	for (const indexName of REQUIRED_INDEXES) {
		const idx = await client.execute(
			`SELECT name FROM sqlite_master WHERE type = 'index' AND name = '${indexName}'`
		);
		if (idx.rows.length === 0) {
			drift = true;
			console.log(`${indexName}: MISSING`);
		} else {
			console.log(`${indexName}: ok`);
		}
	}

	const completionDupes = await client.execute(
		'SELECT habit_id, completed_at, count() AS c FROM habit_completion GROUP BY habit_id, completed_at HAVING c > 1 LIMIT 5'
	);
	console.log(`duplicate (habit_id, completed_at) rows: ${completionDupes.rows.length}`);

	const hasQuestDate = tableColumns.get('quest_instances')?.includes('quest_date') ?? false;
	const questDayExpr = hasQuestDate
		? "COALESCE(NULLIF(quest_date, ''), date(created_at), substr(created_at, 1, 10))"
		: 'COALESCE(date(created_at), substr(created_at, 1, 10))';

	const questDupes = await client.execute(
		`SELECT user_id, ${questDayExpr} AS quest_day, count() AS c FROM quest_instances GROUP BY user_id, quest_day HAVING c > 1 LIMIT 20`
	);
	console.log(`duplicate (user_id, quest_date) rows: ${questDupes.rows.length}`);
	if (questDupes.rows.length > 0) {
		drift = true;
		for (const row of questDupes.rows) {
			console.log(
				`  duplicate quest day: user_id=${String(row.user_id)} day=${String(row.quest_day)} count=${String(row.c)}`
			);
		}
	}

	console.log(drift ? '\nDRIFT DETECTED' : '\nNo drift');
	client.close();
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
