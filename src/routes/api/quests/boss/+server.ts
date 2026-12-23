import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';
import { BossError, getBossOverview } from '$lib/server/services/bossService';
import { logger } from '$lib/utils/logger';
import { captureServerException } from '$lib/server/observability';

export const GET: RequestHandler = async (event) => {
	const session = await event.locals.auth();
	if (!session?.user) return json({ error: 'Unauthorized' }, { status: 401 });

	await rateLimit(event, RateLimitPresets.QUEST, perUserKey('boss'));

	try {
		const expectedToday = event.url.searchParams.get('today') ?? undefined;
		return json(await getBossOverview(session.user.id, { expectedToday }));
	} catch (error) {
		if (error instanceof BossError) return json({ error: error.message }, { status: error.statusCode });
		logger.error('Error loading boss fight', {
			userId: session.user.id,
			error: error instanceof Error ? error.message : String(error)
		});
		captureServerException(error, { operation: 'boss.overview' });
		return json({ error: 'Failed to load boss fight' }, { status: 500 });
	}
};
