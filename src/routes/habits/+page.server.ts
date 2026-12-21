import type { PageServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { habitCategory } from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
import { loadUserHabitsWithStatus } from '$lib/server/services/habitService';

export const load: PageServerLoad = async ({ locals }) => {
	const session = await locals.auth();

	if (!session?.user) {
		throw redirect(302, '/login');
	}

	const userId = session.user.id;
	const timeZone = session.user.timezone ?? 'UTC';

	const [habits, categories] = await Promise.all([
		loadUserHabitsWithStatus(userId, timeZone),
		db
			.select({
				id: habitCategory.id,
				name: habitCategory.name
			})
			.from(habitCategory)
			.where(eq(habitCategory.userId, userId))
	]);

	return {
		habits,
		categories
	};
};
