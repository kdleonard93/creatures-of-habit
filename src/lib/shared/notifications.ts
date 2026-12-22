export interface NotificationPreferences {
	reminderNotifications: boolean;
	emailNotifications: boolean;
	pushNotifications: boolean;
	inAppNotifications: boolean;
}

/**
 * Canonical notification preference defaults shared by SSR layout, Settings UI,
 * NotificationService, and the habit nudge scheduler.
 *
 * In-app notifications and habit reminders default on; email and browser push
 * notifications are opt-in.
 */
export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
	reminderNotifications: true,
	emailNotifications: false,
	pushNotifications: false,
	inAppNotifications: true
};

export interface NotificationPreferenceRow {
	reminderNotifications?: number | null;
	emailNotifications?: number | null;
	pushNotifications?: number | null;
	inAppNotifications?: number | null;
}

export function resolveNotificationPreferences(
	row: NotificationPreferenceRow | null | undefined
): NotificationPreferences {
	return {
		reminderNotifications:
			row?.reminderNotifications !== undefined && row?.reminderNotifications !== null
				? row.reminderNotifications === 1
				: DEFAULT_NOTIFICATION_PREFERENCES.reminderNotifications,
		emailNotifications:
			row?.emailNotifications !== undefined && row?.emailNotifications !== null
				? row.emailNotifications === 1
				: DEFAULT_NOTIFICATION_PREFERENCES.emailNotifications,
		pushNotifications:
			row?.pushNotifications !== undefined && row?.pushNotifications !== null
				? row.pushNotifications === 1
				: DEFAULT_NOTIFICATION_PREFERENCES.pushNotifications,
		inAppNotifications:
			row?.inAppNotifications !== undefined && row?.inAppNotifications !== null
				? row.inAppNotifications === 1
				: DEFAULT_NOTIFICATION_PREFERENCES.inAppNotifications
	};
}
