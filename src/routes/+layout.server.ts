import { eq } from 'drizzle-orm';
import type { LayoutServerLoad } from './$types';
import { db } from '$lib/server/db';
import { creature, habit, userPreferences } from '$lib/server/db/schema';
import {
	DEFAULT_NOTIFICATION_PREFERENCES,
	resolveNotificationPreferences,
	type NotificationPreferences
} from '$lib/shared/notifications';

export type ReminderPreferences = NotificationPreferences;

export const load: LayoutServerLoad = async ({ locals }) => {
	const auth = await locals.auth();

	if (!auth?.user) {
		return {
			user: null,
			creatureGold: 0,
			reminderPreferences: DEFAULT_NOTIFICATION_PREFERENCES,
			activeHabitIds: [] as string[],
			archivedHabitIds: [] as string[]
		};
	}

	// Unverified users cannot access protected APIs (inbox/habits); skip unnecessary DB reads.
	if (!auth.user.emailVerified) {
		return {
			user: auth.user,
			creatureGold: 0,
			reminderPreferences: DEFAULT_NOTIFICATION_PREFERENCES,
			activeHabitIds: [] as string[],
			archivedHabitIds: [] as string[]
		};
	}

	const [prefsRow, userHabits, creatureRow] = await Promise.all([
		db
			.select({
				reminderNotifications: userPreferences.reminderNotifications,
				emailNotifications: userPreferences.emailNotifications,
				pushNotifications: userPreferences.pushNotifications,
				inAppNotifications: userPreferences.inAppNotifications
			})
			.from(userPreferences)
			.where(eq(userPreferences.userId, auth.user.id))
			.limit(1)
			.then((rows) => rows[0]),
		db
			.select({ id: habit.id, isArchived: habit.isArchived })
			.from(habit)
			.where(eq(habit.userId, auth.user.id)),
		db
			.select({ gold: creature.gold })
			.from(creature)
			.where(eq(creature.userId, auth.user.id))
			.limit(1)
			.then((rows) => rows[0])
	]);

	const reminderPreferences = resolveNotificationPreferences(prefsRow);

	const activeHabitIds: string[] = [];
	const archivedHabitIds: string[] = [];
	for (const row of userHabits) {
		if (row.isArchived) {
			archivedHabitIds.push(row.id);
		} else {
			activeHabitIds.push(row.id);
		}
	}

	return {
		user: auth.user,
		creatureGold: creatureRow?.gold ?? 0,
		reminderPreferences,
		activeHabitIds,
		archivedHabitIds
	};
};
