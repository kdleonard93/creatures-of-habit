import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { spendStatBoostPoints, QuestError } from '$lib/server/services/questService';
import { logger } from '$lib/utils/logger';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';
import { captureServerException } from '$lib/server/observability';

const boostStatSchema = z.object({
	stat: z.string().trim().min(1, 'Stat and points are required'),
	points: z
		.number({ invalid_type_error: 'Points must be a positive whole number' })
		.int('Points must be a positive whole number')
		.positive('Points must be a positive whole number'),
	source: z
		.enum(['auto', 'boost', 'level'], {
			errorMap: () => ({ message: 'Source must be "auto", "boost", or "level"' })
		})
		.default('auto')
});

export const POST: RequestHandler = async (event) => {
	const session = await event.locals.auth();
	if (!session?.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	await rateLimit(event, RateLimitPresets.API, perUserKey('boost-stat'));

	let body: unknown;
	try {
		body = await event.request.json();
	} catch {
		return json({ error: 'Invalid JSON body' }, { status: 400 });
	}

	const raw = (body ?? {}) as Record<string, unknown>;
	if (raw.stat === undefined || raw.stat === null || raw.points === undefined || raw.points === null) {
		return json({ error: 'Stat and points are required' }, { status: 400 });
	}

	const parsed = boostStatSchema.safeParse(raw);
	if (!parsed.success) {
		return json({ error: parsed.error.issues[0]?.message ?? 'Invalid request body' }, { status: 400 });
	}

	try {
		const result = await spendStatBoostPoints(
			session.user.id,
			parsed.data.stat,
			parsed.data.points,
			parsed.data.source
		);

		return json(result);
	} catch (error) {
		if (error instanceof QuestError) {
			return json({ error: error.message }, { status: error.statusCode });
		}

		logger.error('Error boosting stat', {
			error: error instanceof Error ? error.message : String(error)
		});
		captureServerException(error, { operation: 'character.boost_stat' });
		return json({ error: 'Internal server error' }, { status: 500 });
	}
};
