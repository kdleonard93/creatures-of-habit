import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';
import { BossError, useBossSkill } from '$lib/server/services/bossService';
import { logger } from '$lib/utils/logger';
import { captureServerException } from '$lib/server/observability';

const skillUseSchema = z.object({
	today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid today'),
	uses: z.number().int().min(0, 'Invalid uses'),
	encounterId: z.string().min(1, 'Invalid encounter'),
	expectedDamage: z.number().int().min(0, 'Invalid expected damage'),
	expectedRestoredMisses: z.number().int().min(0, 'Invalid expected misses'),
	expectedRestoredHealth: z.number().int().min(0, 'Invalid expected health')
});

export const POST: RequestHandler = async (event) => {
	const session = await event.locals.auth();
	if (!session?.user) return json({ error: 'Unauthorized' }, { status: 401 });
	await rateLimit(event, RateLimitPresets.QUEST, perUserKey('boss-skill'));

	let body: unknown;
	try {
		body = await event.request.json();
	} catch {
		return json({ error: 'Invalid JSON body' }, { status: 400 });
	}
	const parsed = skillUseSchema.safeParse(body);
	if (!parsed.success) {
		return json(
			{ error: parsed.error.issues[0]?.message ?? 'Invalid request body' },
			{ status: 400 }
		);
	}

	try {
		const result = await useBossSkill(session.user.id, {
			expectedToday: parsed.data.today,
			expectedUses: parsed.data.uses,
			expectedEncounterId: parsed.data.encounterId,
			expectedDamage: parsed.data.expectedDamage,
			expectedRestoredMisses: parsed.data.expectedRestoredMisses,
			expectedRestoredHealth: parsed.data.expectedRestoredHealth
		});
		return json({ success: true, ...result });
	} catch (error) {
		if (error instanceof BossError) return json({ error: error.message }, { status: error.statusCode });
		logger.error('Error using boss skill', {
			userId: session.user.id,
			error: error instanceof Error ? error.message : String(error)
		});
		captureServerException(error, { operation: 'boss.skill' });
		return json({ error: 'Failed to use boss skill' }, { status: 500 });
	}
};
