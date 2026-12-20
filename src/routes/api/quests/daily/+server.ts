import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';
import { getDailyQuest } from '$lib/server/services/questService';
import { captureServerException } from '$lib/server/observability';

export const GET: RequestHandler = async (event) => {
    await rateLimit(event, RateLimitPresets.QUEST, perUserKey('quests'));
    try {
        const session = await event.locals.auth();
        if (!session?.user) {
            return json({ error: 'Unauthorized' }, { status: 401 });
        }

        const quest = await getDailyQuest(session.user.id, {
            timeZone: session.user.timezone
        });
        
        return json(quest);
    } catch (error) {
        console.error('Error getting daily quest:', error);
        captureServerException(error, { operation: 'quests.daily' });
        return json({ error: 'Internal server error' }, { status: 500 });
    }
};
