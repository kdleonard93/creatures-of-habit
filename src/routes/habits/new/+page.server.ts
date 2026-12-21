import type { PageServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { habitCategory } from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
import { ensureDefaultCategories } from '$lib/server/services/habitService';
import { captureServerException } from '$lib/server/observability';
import { logger } from '$lib/utils/logger';

export const load: PageServerLoad = async ({ locals }) => {
	const session = await locals.auth();

	if (!session?.user) {
		throw redirect(302, '/login');
	}

	const userId = session.user.id;

	const categories = await db
		.select({
			id: habitCategory.id,
			name: habitCategory.name,
			description: habitCategory.description
		})
		.from(habitCategory)
		.where(eq(habitCategory.userId, userId));

	if (categories.length === 0) {
		try {
			const defaults = await ensureDefaultCategories(userId);
			return { categories: defaults };
		} catch (error) {
			logger.error('Error creating default categories', {
				userId,
				error: error instanceof Error ? error.message : String(error)
			});
			captureServerException(error, { operation: 'habits.new.default_categories' });
			return { categories: [] };
		}
	}

	return { categories };
};
