import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';
import { BossError, startBossFight } from '$lib/server/services/bossService';
import { logger } from '$lib/utils/logger';
import { captureServerException } from '$lib/server/observability';
export const POST: RequestHandler = async (event) => {
	const session = await event.locals.auth();
	if (!session?.user) return json({ error: 'Unauthorized' }, { status: 401 });
	await rateLimit(event, RateLimitPresets.QUEST, perUserKey('boss-start'));
	try {
		const expectedToday = event.url.searchParams.get('today') ?? undefined;
		const expectedWeekStart = event.url.searchParams.get('weekStart') ?? undefined;
		const encounter = await startBossFight(session.user.id, { expectedToday, expectedWeekStart });
		return json({ success: true, encounter });
	} catch (error) {
		if (error instanceof BossError) return json({ error: error.message }, { status: error.statusCode });
		logger.error('Error starting boss fight', {
			userId: session.user.id,
			error: error instanceof Error ? error.message : String(error)
		});
		captureServerException(error, { operation: 'boss.start' });
		return json({ error: 'Failed to start boss fight' }, { status: 500 });
	}
};
