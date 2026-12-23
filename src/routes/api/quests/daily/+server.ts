import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';
import { getDailyQuest } from '$lib/server/services/questService';
import { getBossOverview } from '$lib/server/services/bossService';
import { captureServerException } from '$lib/server/observability';
import { logger } from '$lib/utils/logger';

export const GET: RequestHandler = async (event) => {
	const session = await event.locals.auth();
	if (!session?.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	await rateLimit(event, RateLimitPresets.QUEST, perUserKey('quests'));

	try {
		const quest = await getDailyQuest(session.user.id, {
			timeZone: session.user.timezone
		});
		const boss = await getBossOverview(session.user.id, {
			timeZone: session.user.timezone
		});

		return json({ ...quest, boss });
	} catch (error) {
		logger.error('Error getting daily quest', {
			userId: session.user.id,
			error: error instanceof Error ? error.message : String(error)
		});
		captureServerException(error, { operation: 'quests.daily' });
		return json({ error: 'Internal server error' }, { status: 500 });
	}
};
