import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getBossOverview } from '$lib/server/services/bossService';
import { captureServerException } from '$lib/server/observability';
import { logger } from '$lib/utils/logger';

export const load: PageServerLoad = async ({ locals }) => {
	const session = await locals.auth();

	if (!session?.user) {
		throw redirect(302, '/login');
	}

	const userId = session.user.id;
	// The page can load the boss on its own, so a failure here must not block the daily quest.
	const boss = await getBossOverview(userId, { settle: false }).catch((error) => {
		logger.error('Error loading boss fight preview', {
			userId,
			error: error instanceof Error ? error.message : String(error)
		});
		captureServerException(error, { operation: 'boss.preview' });
		return null;
	});

	return {
		userTimezone: session.user.timezone ?? null,
		boss
	};
};
