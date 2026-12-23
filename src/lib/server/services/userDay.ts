import { eq } from 'drizzle-orm';
import type { db } from '$lib/server/db';
import { user } from '$lib/server/db/schema';
import { getDateOnlyInTimeZone } from '$lib/shared/streaks/schedule';

type DbExecutor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * The player's local day from their saved time zone. Call it inside the transaction
 * that uses it, so a zone saved mid-request cannot settle or complete the wrong day.
 */
export async function getUserToday(
	exec: DbExecutor,
	userId: string,
	now = new Date()
): Promise<string> {
	const [row] = await exec
		.select({ timezone: user.timezone })
		.from(user)
		.where(eq(user.id, userId))
		.limit(1);
	return getDateOnlyInTimeZone(now, row?.timezone ?? 'UTC');
}
