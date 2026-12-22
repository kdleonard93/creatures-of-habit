import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { EquipmentError, purchaseEquipment } from '$lib/server/services/equipmentService';
import { perUserKey, rateLimit, RateLimitPresets } from '$lib/server/rateLimit';
import { captureServerException } from '$lib/server/observability';
import { logger } from '$lib/utils/logger';

const buyEquipmentSchema = z.object({
	itemId: z.string().trim().min(1, 'Item ID is required').max(100, 'Invalid item ID')
});

export const POST: RequestHandler = async (event) => {
	const session = await event.locals.auth();
	if (!session?.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	await rateLimit(event, RateLimitPresets.API, perUserKey('character-equipment-buy'));

	let rawBody: unknown;
	try {
		rawBody = await event.request.json();
	} catch {
		return json({ error: 'Invalid JSON body' }, { status: 400 });
	}

	const parsed = buyEquipmentSchema.safeParse(rawBody);
	if (!parsed.success) {
		return json(
			{ error: parsed.error.issues[0]?.message ?? 'Invalid request body' },
			{ status: 400 }
		);
	}

	try {
		const result = await purchaseEquipment(session.user.id, parsed.data.itemId);
		return json({
			success: true,
			...result
		});
	} catch (error) {
		if (error instanceof EquipmentError) {
			return json({ error: error.message, code: error.code }, { status: error.statusCode });
		}

		logger.error('Error purchasing equipment', {
			userId: session.user.id,
			itemId: parsed.data.itemId,
			error: error instanceof Error ? error.message : String(error)
		});
		captureServerException(error, { operation: 'character.equipment.buy' });
		return json({ error: 'Internal server error' }, { status: 500 });
	}
};
