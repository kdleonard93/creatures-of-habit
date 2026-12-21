import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';
import { ensureDefaultCategories } from '$lib/server/services/habitService';
import { captureServerException } from '$lib/server/observability';
import { logger } from '$lib/utils/logger';

// Idempotent: inserts only the defaults the user does not already have by name.
export const POST: RequestHandler = async (event) => {
	const session = await event.locals.auth();

	if (!session?.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	await rateLimit(event, RateLimitPresets.API, perUserKey('categories'));

	try {
		const categories = await ensureDefaultCategories(session.user.id);
		return json({ categories });
	} catch (error) {
		logger.error('Error ensuring default categories', {
			userId: session.user.id,
			error: error instanceof Error ? error.message : String(error)
		});
		captureServerException(error, { operation: 'categories.defaults' });
		return json({ error: 'Failed to create default categories' }, { status: 500 });
	}
};
