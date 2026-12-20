import 'dotenv/config';
import { createScriptClient } from './lib/dbTarget';
import { getDateOnlyInTimeZone } from '../src/lib/shared/streaks/schedule';
import { parseSqliteUtcTimestamp } from '../src/lib/utils/date';

/**
 * Timezone-aware backfill for `quest_instances.quest_date`.
 *
 * Computes each unbackfilled row's `quest_date` using the owning user's stored
 * IANA timezone (falling back to UTC), matching the runtime rule in
 * `questService.getDailyQuest`. Colliding rows for the same `(user_id, quest_date)`
 * are skipped cleanly (leaving `quest_date` NULL so `unique_user_quest_date` is
 * never violated) and reported so you can inspect them.
 *
 * Targets the local database by default; pass --remote for Turso.
 * Dry-run is the default; pass --apply to execute.
 *
 *   pnpm db:backfill:quest-dates                     # dry run (local)
 *   pnpm db:backfill:quest-dates -- --apply          # execute (local)
 *   pnpm db:backfill:quest-dates -- --remote         # dry run (Turso)
 *   pnpm db:backfill:quest-dates -- --remote --apply # execute (Turso)
 */

interface QuestRow {
	id: string;
	userId: string;
	createdAt: string;
	status: string;
	timezone: string | null;
}

const STATUS_PRIORITY: Record<string, number> = {
	completed: 3,
	active: 2,
	available: 1
};

async function main() {
	const apply = process.argv.includes('--apply');
	const { client } = createScriptClient();

	const tableInfo = await client.execute('PRAGMA table_info(quest_instances)');
	const hasQuestDate = tableInfo.rows.some((row) => String(row.name) === 'quest_date');
	if (!hasQuestDate) {
		console.error(
			'Column quest_instances.quest_date does not exist yet. Run pnpm db:migrate[:remote] first.'
		);
		client.close();
		process.exit(1);
	}

	// Track already-populated (user_id, quest_date) keys so we never collide.
	const existingRes = await client.execute(
		"SELECT user_id, quest_date FROM quest_instances WHERE quest_date IS NOT NULL AND quest_date != ''"
	);
	const occupied = new Set<string>(
		existingRes.rows.map((row) => `${String(row.user_id)}::${String(row.quest_date)}`)
	);

	// Load rows needing backfill, ordered so the most progressed / newest row wins ties.
	const pendingRes = await client.execute(
		`SELECT q.id, q.user_id, q.created_at, q.status, u.timezone
		 FROM quest_instances q
		 LEFT JOIN user u ON u.id = q.user_id
		 WHERE q.quest_date IS NULL OR q.quest_date = ''
		 ORDER BY q.created_at DESC`
	);

	const pending: QuestRow[] = pendingRes.rows.map((row) => ({
		id: String(row.id),
		userId: String(row.user_id),
		createdAt: String(row.created_at),
		status: String(row.status),
		timezone: row.timezone === null || row.timezone === undefined ? null : String(row.timezone)
	}));

	if (pending.length === 0) {
		console.log('No quest_instances rows need quest_date backfill.');
		client.close();
		return;
	}

	// Prefer completed > active > available, then newest created_at on the same user/day.
	pending.sort((a, b) => {
		const pDiff = (STATUS_PRIORITY[b.status] ?? 0) - (STATUS_PRIORITY[a.status] ?? 0);
		if (pDiff !== 0) return pDiff;
		return b.createdAt.localeCompare(a.createdAt);
	});

	const updates: Array<{ id: string; userId: string; questDate: string; timezone: string }> = [];
	const skipped: Array<{ id: string; userId: string; reason: string }> = [];

	for (const row of pending) {
		const parsed = parseSqliteUtcTimestamp(row.createdAt);
		if (!parsed) {
			skipped.push({ id: row.id, userId: row.userId, reason: `unparseable created_at=${row.createdAt}` });
			continue;
		}

		const tz = row.timezone || 'UTC';
		const localDate = getDateOnlyInTimeZone(parsed, tz);
		const key = `${row.userId}::${localDate}`;

		if (occupied.has(key)) {
			skipped.push({
				id: row.id,
				userId: row.userId,
				reason: `duplicate local date ${localDate} (${tz}); kept NULL to satisfy unique_user_quest_date`
			});
			continue;
		}

		occupied.add(key);
		updates.push({ id: row.id, userId: row.userId, questDate: localDate, timezone: tz });
	}

	console.log(`Found ${pending.length} row(s) missing quest_date.`);
	console.log(`Planned updates: ${updates.length}`);
	console.log(`Skipped collisions/unparseable: ${skipped.length}`);

	for (const item of skipped.slice(0, 20)) {
		console.log(`  skip id=${item.id} user=${item.userId}: ${item.reason}`);
	}

	if (!apply) {
		console.log('\nDry run complete (pass --apply to execute updates).');
		for (const u of updates.slice(0, 10)) {
			console.log(`  would set id=${u.id} quest_date=${u.questDate} (${u.timezone})`);
		}
		if (updates.length > 10) {
			console.log(`  ... and ${updates.length - 10} more`);
		}
		client.close();
		return;
	}

	for (const u of updates) {
		await client.execute({
			sql: 'UPDATE quest_instances SET quest_date = ? WHERE id = ?',
			args: [u.questDate, u.id]
		});
	}

	console.log(`\nBackfilled ${updates.length} quest_instances row(s).`);
	client.close();
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
