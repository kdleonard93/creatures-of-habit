import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';
import { getQuestProgress, QuestError } from '$lib/server/services/questService';
import { captureServerException } from '$lib/server/observability';
import { logger } from '$lib/utils/logger';

export const GET: RequestHandler = async (event) => {
	const session = await event.locals.auth();
	if (!session?.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	await rateLimit(event, RateLimitPresets.QUEST, perUserKey('quests'));

	const { questId } = event.params;
	if (!questId) {
		return json({ error: 'Quest ID is required' }, { status: 400 });
	}

	try {
		const progress = await getQuestProgress(questId, session.user.id);
		return json(progress);
	} catch (error) {
		if (error instanceof QuestError) {
			return json({ error: error.message }, { status: error.statusCode });
		}

		logger.error('Error getting quest progress', {
			userId: session.user.id,
			questId,
			error: error instanceof Error ? error.message : String(error)
		});
		captureServerException(error, { operation: 'quests.progress' });
		return json({ error: 'Internal server error' }, { status: 500 });
	}
};
