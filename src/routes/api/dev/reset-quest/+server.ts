import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireDevUser } from '$lib/server/devGuard';
import { resetDailyQuest } from '$lib/server/services/questService';
import { logger } from '$lib/utils/logger';

export const POST: RequestHandler = async (event) => {
	const guard = await requireDevUser(event);
	if (!guard.ok) return guard.response;

	try {
		const result = await resetDailyQuest(guard.user.id, {
			timeZone: guard.user.timezone
		});

		return json({
			ok: true,
			reset: result.success,
			message: result.message
		});
	} catch (error) {
		logger.error('Dev reset-quest failed', {
			error: error instanceof Error ? error.message : String(error)
		});
		return json({ error: 'Failed to reset daily quest' }, { status: 500 });
	}
};
