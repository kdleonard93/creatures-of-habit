import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';
import { activateQuest, QuestError } from '$lib/server/services/questService';
import { logger } from '$lib/utils/logger';
import { captureServerException } from '$lib/server/observability';

export const POST: RequestHandler = async (event) => {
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
		const result = await activateQuest(questId, session.user.id);
		return json(result);
	} catch (error) {
		if (error instanceof QuestError) {
			return json({ error: error.message }, { status: error.statusCode });
		}

		logger.error('Error activating quest', {
			error: error instanceof Error ? error.message : String(error),
			questId
		});
		captureServerException(error, { operation: 'quests.activate' });
		return json({ error: 'Internal server error' }, { status: 500 });
	}
};
