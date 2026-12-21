import { and, eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { habit, userPreferences, type Session, type User } from '$lib/server/db/schema';

type AuthResult = {
	user: User;
	session: Session;
} | null;

type Locals = {
	auth: () => Promise<AuthResult>;
};

export interface ReminderPreferences {
	reminderNotifications: boolean;
	emailNotifications: boolean;
	pushNotifications: boolean;
	inAppNotifications: boolean;
}

const DEFAULT_REMINDER_PREFERENCES: ReminderPreferences = {
	reminderNotifications: true,
	emailNotifications: false,
	pushNotifications: false,
	inAppNotifications: true
};

export const load = async ({ locals }: { locals: Locals }) => {
	const auth = await locals.auth();

	if (!auth?.user) {
		return {
			user: null,
			session: null,
			reminderPreferences: DEFAULT_REMINDER_PREFERENCES,
			activeHabitIds: [] as string[]
		};
	}

	const [prefsRow, activeHabits] = await Promise.all([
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
			.select({ id: habit.id })
			.from(habit)
			.where(and(eq(habit.userId, auth.user.id), eq(habit.isArchived, false)))
	]);

	const reminderPreferences: ReminderPreferences = prefsRow
		? {
				reminderNotifications: prefsRow.reminderNotifications === 1,
				emailNotifications: prefsRow.emailNotifications === 1,
				pushNotifications: prefsRow.pushNotifications === 1,
				inAppNotifications: prefsRow.inAppNotifications === 1
			}
		: DEFAULT_REMINDER_PREFERENCES;

	return {
		user: auth.user,
		session: auth.session,
		reminderPreferences,
		activeHabitIds: activeHabits.map((row) => row.id)
	};
};
