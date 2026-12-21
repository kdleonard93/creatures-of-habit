import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { db } from '$lib/server/db';
import { habit, habitCategory, habitFrequency } from '$lib/server/db/schema';
import { and, eq } from 'drizzle-orm';

export const load: PageServerLoad = async ({ locals, params }) => {
	const session = await locals.auth();

	if (!session?.user) {
		throw redirect(302, '/login');
	}

	const [habitRows, categories] = await Promise.all([
		db
			.select({
				id: habit.id,
				title: habit.title,
				description: habit.description,
				categoryId: habit.categoryId,
				difficulty: habit.difficulty,
				startDate: habit.startDate,
				endDate: habit.endDate,
				frequencyId: habit.frequencyId,
				frequency: habitFrequency.name,
				customFrequency: habitFrequency.days
			})
			.from(habit)
			.leftJoin(habitFrequency, eq(habit.frequencyId, habitFrequency.id))
			.where(and(eq(habit.id, params.id), eq(habit.userId, session.user.id))),
		db
			.select({
				id: habitCategory.id,
				name: habitCategory.name
			})
			.from(habitCategory)
			.where(eq(habitCategory.userId, session.user.id))
	]);

	const habitData = habitRows[0];
	if (!habitData) {
		throw redirect(302, '/habits');
	}

	return {
		habit: habitData,
		categories
	};
};
