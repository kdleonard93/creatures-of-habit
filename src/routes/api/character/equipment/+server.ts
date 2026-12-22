import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	EquipmentError,
	getCharacterShopState
} from '$lib/server/services/equipmentService';
import { perUserKey, rateLimit, RateLimitPresets } from '$lib/server/rateLimit';
import { captureServerException } from '$lib/server/observability';
import { logger } from '$lib/utils/logger';

export const GET: RequestHandler = async (event) => {
	const session = await event.locals.auth();
	if (!session?.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	await rateLimit(event, RateLimitPresets.API, perUserKey('character-equipment'));

	try {
		const state = await getCharacterShopState(session.user.id);
		return json(state);
	} catch (error) {
		if (error instanceof EquipmentError) {
			return json({ error: error.message, code: error.code }, { status: error.statusCode });
		}

		logger.error('Error loading character equipment state', {
			userId: session.user.id,
			error: error instanceof Error ? error.message : String(error)
		});
		captureServerException(error, { operation: 'character.equipment.get' });
		return json({ error: 'Internal server error' }, { status: 500 });
	}
};
