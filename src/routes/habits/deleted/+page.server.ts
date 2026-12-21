import type { PageServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { habit } from '$lib/server/db/schema';
import { and, desc, eq } from 'drizzle-orm';

export const load: PageServerLoad = async ({ locals }) => {
	const session = await locals.auth();

	if (!session?.user) {
		throw redirect(302, '/login');
	}

	const deletedHabits = await db
		.select({
			id: habit.id,
			title: habit.title,
			description: habit.description,
			updatedAt: habit.updatedAt
		})
		.from(habit)
		.where(and(eq(habit.userId, session.user.id), eq(habit.isArchived, true)))
		.orderBy(desc(habit.updatedAt));

	return {
		deletedHabits
	};
};
