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
	user: [
		'is_admin',
		'timezone',
		'active_days',
		'last_active_date',
		'reward_date',
		'rewarded_completions'
	],
	user_milestone: ['id', 'user_id', 'milestone_key', 'unlocked_at'],
	creature: ['gold'],
	creature_stats: ['level_stat_points_spent'],
	creature_equipment: ['acquired_at'],
	habit: ['reminder_time'],
	contacts: ['status', 'flagged'],
	user_waitlist: ['status', 'flagged'],
	quest_instances: ['quest_date'],
	quest_questions: ['choice_a_outcome', 'choice_b_outcome'],
	boss_encounter: ['id', 'user_id', 'week_start', 'boss_key', 'story_intro', 'story_win', 'story_loss', 'story_source', 'total_planned_hits', 'boss_health', 'boss_health_max', 'hearts', 'hearts_max', 'player_health_max', 'skill_uses', 'empowered_hits', 'status', 'created_at', 'ended_at'],
	boss_encounter_day: ['id', 'encounter_id', 'day', 'planned_habit_ids', 'planned_hits', 'actual_hits', 'settled'],
	notification: [
		'user_id',
		'type',
		'habit_id',
		'dedupe_key',
		'title',
		'body',
		'read_at',
		'dismissed_at'
	]
};

const REQUIRED_INDEXES = [
	'unique_habit_completion_day',
	'idx_habit_user_archived',
	'idx_habit_reminder_time',
	'idx_habit_completion_user_date',
	'idx_session_user',
	'idx_session_expires',
	'idx_password_reset_user',
	'idx_password_reset_expires',
	'idx_email_verification_user',
	'idx_email_verification_expires',
	'idx_contacts_created_at',
	'unique_user_quest_date',
	'notification_dedupe_key_unique',
	'idx_notification_user_read',
	'idx_notification_user_dismissed',
	'unique_creature_user',
	'unique_creature_equipment_slot',
	'unique_creature_equipment_item',
	'unique_habit_category_user_name',
	'unique_habit_streak_habit',
	'unique_quest_question_number',
	'unique_user_milestone_key',
	'unique_boss_encounter_user_week', 'unique_boss_encounter_day', 'idx_boss_encounter_user_status'
];

const REDUNDANT_INDEXES = [
	'idx_daily_tracker_user_habit_date',
	'idx_quest_questions_instance',
	'idx_quest_answers_instance'
];

const REMOVED_TABLES = ['daily_habit_tracker', 'user_key'];

const DUPLICATE_CHECKS: Array<{ label: string; sql: string; table?: string }> = [
	{
		label: 'duplicate (habit_id, completed_at) rows',
		sql: 'SELECT habit_id, completed_at, count() AS c FROM habit_completion GROUP BY habit_id, completed_at HAVING c > 1 LIMIT 5'
	},
	{
		label: 'duplicate creature(user_id) rows',
		sql: 'SELECT user_id, count() AS c FROM creature GROUP BY user_id HAVING c > 1 LIMIT 5'
	},
	{
		label: 'duplicate equipped creature_equipment(creature_id, slot) rows',
		sql: 'SELECT creature_id, slot, count() AS c FROM creature_equipment WHERE equipped = 1 GROUP BY creature_id, slot HAVING c > 1 LIMIT 5'
	},
	{
		label: 'duplicate creature_equipment(creature_id, item_id) rows',
		sql: 'SELECT creature_id, item_id, count() AS c FROM creature_equipment GROUP BY creature_id, item_id HAVING c > 1 LIMIT 5'
	},
	{
		label: 'duplicate habit_category(user_id, name) rows',
		sql: 'SELECT user_id, name, count() AS c FROM habit_category GROUP BY user_id, name HAVING c > 1 LIMIT 5'
	},
	{
		label: 'duplicate habit_streak(habit_id) rows',
		sql: 'SELECT habit_id, count() AS c FROM habit_streak GROUP BY habit_id HAVING c > 1 LIMIT 5'
	},
	{
		label: 'duplicate quest_questions(quest_instance_id, question_number) rows',
		sql: 'SELECT quest_instance_id, question_number, count() AS c FROM quest_questions GROUP BY quest_instance_id, question_number HAVING c > 1 LIMIT 5'
	},
	{
		label: 'duplicate user_milestone(user_id, milestone_key) rows',
		sql: 'SELECT user_id, milestone_key, count() AS c FROM user_milestone GROUP BY user_id, milestone_key HAVING c > 1 LIMIT 5'
	},
	{ label: 'duplicate boss_encounter(user_id, week_start) rows', sql: 'SELECT user_id, week_start, count() AS c FROM boss_encounter GROUP BY user_id, week_start HAVING c > 1 LIMIT 5', table: 'boss_encounter' },
	{ label: 'duplicate boss_encounter_day(encounter_id, day) rows', sql: 'SELECT encounter_id, day, count() AS c FROM boss_encounter_day GROUP BY encounter_id, day HAVING c > 1 LIMIT 5', table: 'boss_encounter_day' }
];

async function main() {
	const { client } = createScriptClient();

	try {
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

		for (const indexName of REDUNDANT_INDEXES) {
			const idx = await client.execute(
				`SELECT name FROM sqlite_master WHERE type = 'index' AND name = '${indexName}'`
			);
			if (idx.rows.length > 0) {
				drift = true;
				console.log(`${indexName}: REDUNDANT (should be dropped)`);
			}
		}

		for (const tableName of REMOVED_TABLES) {
			const tbl = await client.execute(
				`SELECT name FROM sqlite_master WHERE type = 'table' AND name = '${tableName}'`
			);
			if (tbl.rows.length > 0) {
				drift = true;
				console.log(`${tableName}: LEGACY TABLE STILL PRESENT (should be dropped)`);
			}
		}

		for (const check of DUPLICATE_CHECKS) {
			if (check.table && !tableColumns.get(check.table)?.length) {
				console.log(`${check.label}: skipped (table missing)`);
				continue;
			}
			const dupes = await client.execute(check.sql);
			if (dupes.rows.length > 0) drift = true;
			console.log(`${check.label}: ${dupes.rows.length}`);
		}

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
		if (questDupes.length > 0) drift = true;
		for (const [key, count] of questDupes.slice(0, 20)) {
			const [userId, day] = key.split('::');
			console.log(`  duplicate quest day: user_id=${userId} day=${day} count=${count}`);
		}

		console.log(drift ? '\nDRIFT DETECTED' : '\nNo drift');
		if (drift) {
			process.exitCode = 1;
		}
	} finally {
		client.close();
	}
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
