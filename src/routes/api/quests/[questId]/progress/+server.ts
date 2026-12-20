import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';
import { db } from '$lib/server/db';
import { questInstances, questQuestions } from '$lib/server/db/schema';
import { and, asc, eq } from 'drizzle-orm';
import { captureServerException } from '$lib/server/observability';

export const GET: RequestHandler = async (event) => {
    const { params } = event;
    await rateLimit(event, RateLimitPresets.QUEST, perUserKey('quests'));
    try {
        const session = await event.locals.auth();
        if (!session?.user) {
            return json({ error: 'Unauthorized' }, { status: 401 });
        }

        const { questId } = params;
        if (!questId) {
            return json({ error: 'Quest ID is required' }, { status: 400 });
        }

        // Get quest instance
        const [quest] = await db
            .select()
            .from(questInstances)
            .where(
                and(
                    eq(questInstances.id, questId),
                    eq(questInstances.userId, session.user.id)
                )
            )
            .limit(1);

        if (!quest) {
            return json({ error: 'Quest not found' }, { status: 404 });
        }

        // Get all questions for this quest in question order
        const questions = await db
            .select()
            .from(questQuestions)
            .where(eq(questQuestions.questInstanceId, questId))
            .orderBy(asc(questQuestions.questionNumber));

        const safeQuestions = questions.map(question => ({
            id: question.id,
            questionNumber: question.questionNumber,
            questionText: question.questionText,
            choiceA: question.choiceA,
            choiceB: question.choiceB,
            requiredStat: question.requiredStat,
            difficultyThreshold: question.difficultyThreshold
        }));

        return json({
            currentQuestion: quest.currentQuestion,
            totalQuestions: quest.totalQuestions,
            correctAnswers: quest.correctAnswers,
            questions: safeQuestions
        });
    } catch (error) {
        console.error('Error getting quest progress:', error);
        captureServerException(error, { operation: 'quests.progress' });
        return json({ error: 'Internal server error' }, { status: 500 });
    }
};
