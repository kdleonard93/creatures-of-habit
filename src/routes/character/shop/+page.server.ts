import { error, isHttpError, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import {
	EquipmentError,
	getCharacterShopState
} from '$lib/server/services/equipmentService';
import { captureServerException } from '$lib/server/observability';
import { logger } from '$lib/utils/logger';

export const load: PageServerLoad = async ({ locals }) => {
	const session = await locals.auth();

	if (!session?.user) {
		throw redirect(302, '/login');
	}

	if (!session.user.emailVerified) {
		throw redirect(302, '/verify-email-pending');
	}

	try {
		return await getCharacterShopState(session.user.id);
	} catch (err) {
		if (isHttpError(err)) {
			throw err;
		}
		if (err instanceof EquipmentError) {
			throw error(err.statusCode, err.message);
		}
		logger.error('Error loading equipment shop', {
			userId: session.user.id,
			error: err instanceof Error ? err.message : String(err)
		});
		captureServerException(err, { operation: 'character.shop.load' });
		throw error(500, 'Failed to load equipment shop');
	}
};
