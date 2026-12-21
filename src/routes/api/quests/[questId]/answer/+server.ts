import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';
import { answerQuestion, QuestError } from '$lib/server/services/questService';
import { logger } from '$lib/utils/logger';
import { captureServerException } from '$lib/server/observability';

const answerSchema = z.object({
	questionId: z.string().trim().min(1, 'Question ID and choice are required'),
	choice: z.enum(['A', 'B'], {
		errorMap: () => ({ message: 'Choice must be A or B' })
	})
});

export const POST: RequestHandler = async (event) => {
	const session = await event.locals.auth();
	if (!session?.user) {
		return json({ error: 'Unauthorized' }, { status: 401 });
	}

	await rateLimit(event, RateLimitPresets.QUEST, perUserKey('quests'));

	const { questId } = event.params;
	if (!questId) {
		return json({ error: 'Quest ID is required' }, { status: 400 });
	}

	let body: unknown;
	try {
		body = await event.request.json();
	} catch {
		return json({ error: 'Invalid JSON body' }, { status: 400 });
	}

	const raw = (body ?? {}) as Record<string, unknown>;
	if (typeof raw.questionId !== 'string' || !raw.questionId.trim() || !raw.choice) {
		return json({ error: 'Question ID and choice are required' }, { status: 400 });
	}

	const parsed = answerSchema.safeParse(raw);
	if (!parsed.success) {
		return json({ error: parsed.error.issues[0]?.message ?? 'Invalid answer payload' }, { status: 400 });
	}

	try {
		const result = await answerQuestion(
			questId,
			parsed.data.questionId,
			parsed.data.choice,
			session.user.id
		);
		return json(result);
	} catch (error) {
		if (error instanceof QuestError) {
			return json({ error: error.message }, { status: error.statusCode });
		}

		logger.error('Error answering question:', {
			error: error instanceof Error ? error.message : String(error),
			questId
		});
		captureServerException(error, { operation: 'quests.answer' });
		return json({ error: 'Internal server error' }, { status: 500 });
	}
};
