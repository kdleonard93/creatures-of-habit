import 'dotenv/config';
import { createScriptClient } from './lib/dbTarget';
import { getDateOnlyInTimeZone } from '../src/lib/shared/streaks/schedule';
import { parseSqliteUtcTimestamp } from '../src/lib/utils/date';

/**
 * Report schema drift between the code's expected columns/indexes and the
 * configured database, plus duplicate-row checks (timezone-aware for quests).
 * Targets the local database by default; pass --remote for Turso.
 *
 * Read-only. Run with: pnpm db:check-drift [--remote]
 */

const EXPECTED: Record<string, string[]> = {
	user: ['is_admin', 'timezone'],
	creature_stats: ['level_stat_points_spent'],
	contacts: ['status', 'flagged'],
	user_waitlist: ['status', 'flagged'],
	quest_instances: ['quest_date'],
	quest_questions: ['choice_a_outcome', 'choice_b_outcome'],
	notification: ['user_id', 'type', 'habit_id', 'dedupe_key', 'title', 'body', 'read_at']
};

const REQUIRED_INDEXES = [
	'unique_habit_completion_day',
	'unique_user_quest_date',
	'notification_dedupe_key_unique',
	'idx_notification_user_read'
];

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
	const hasUserTimezone = tableColumns.get('user')?.includes('timezone') ?? false;
	const questDateCol = hasQuestDate ? 'q.quest_date' : 'NULL AS quest_date';
	const userTimezoneCol = hasUserTimezone ? 'u.timezone' : 'NULL AS timezone';
	const questSelect = `SELECT q.user_id, ${questDateCol}, q.created_at, ${userTimezoneCol} FROM quest_instances q LEFT JOIN user u ON u.id = q.user_id`;

	const questRows = await client.execute(questSelect);
	let unbackfilled = 0;
	const dayCounts = new Map<string, number>();

	for (const row of questRows.rows) {
		const userId = String(row.user_id);
		const storedDate =
			row.quest_date !== null && row.quest_date !== undefined && String(row.quest_date) !== ''
				? String(row.quest_date)
				: null;

		let effectiveDay = storedDate;
		if (!effectiveDay) {
			unbackfilled++;
			const parsed = parseSqliteUtcTimestamp(String(row.created_at));
			if (parsed) {
				const tz =
					row.timezone !== null && row.timezone !== undefined ? String(row.timezone) : 'UTC';
				effectiveDay = getDateOnlyInTimeZone(parsed, tz);
			}
		}

		if (effectiveDay) {
			const key = `${userId}::${effectiveDay}`;
			dayCounts.set(key, (dayCounts.get(key) ?? 0) + 1);
		}
	}

	const questDupes = [...dayCounts.entries()].filter(([, count]) => count > 1);
	if (hasQuestDate) {
		console.log(`quest_instances rows awaiting quest_date backfill: ${unbackfilled}`);
	}
	console.log(`duplicate (user_id, local_quest_date) groups: ${questDupes.length}`);
	for (const [key, count] of questDupes.slice(0, 20)) {
		const [userId, day] = key.split('::');
		console.log(`  duplicate quest day: user_id=${userId} day=${day} count=${count}`);
	}

	console.log(drift ? '\nDRIFT DETECTED' : '\nNo drift');
	client.close();
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
