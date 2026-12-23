import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { db } from '$lib/server/db';
import { passwordResetToken, user, userPreferences } from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
import { hashPassword, verifyPassword } from '$lib/utils/password';
import { invalidateOtherSessionsAndReissueCookie } from '$lib/server/auth';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';
import { validateNewPassword } from '$lib/shared/validation/password';
import { formatSqliteTimestamp } from '$lib/utils/date';

export const load: PageServerLoad = async ({ locals }) => {
	const authSession = await locals.auth();
	if (!authSession?.user) {
		throw redirect(302, '/login');
	}

	const preferences = await db.query.userPreferences.findFirst({
		where: eq(userPreferences.userId, authSession.user.id)
	});

	return {
		preferences
	};
};

export const actions: Actions = {
	updatePassword: async (event) => {
		const { request, locals } = event;
		const authSession = await locals.auth();
		if (!authSession?.user) {
			return fail(401, { message: 'Unauthorized' });
		}

		await rateLimit(event, RateLimitPresets.PASSWORD_CHANGE, perUserKey('password-change'));

		const data = await request.formData();
		const currentPassword = data.get('currentPassword');
		const newPassword = data.get('newPassword');
		const confirmPassword = data.get('confirmPassword');

		if (
			typeof currentPassword !== 'string' ||
			!currentPassword ||
			typeof newPassword !== 'string' ||
			!newPassword ||
			typeof confirmPassword !== 'string' ||
			!confirmPassword
		) {
			return fail(400, { message: 'Missing required fields' });
		}

		if (newPassword !== confirmPassword) {
			return fail(400, { message: 'Passwords do not match' });
		}

		const policyError = validateNewPassword(newPassword);
		if (policyError) {
			return fail(400, { message: policyError });
		}

		const foundUser = await db.query.user.findFirst({
			where: eq(user.id, authSession.user.id)
		});

		if (!foundUser) {
			return fail(404, { message: 'User not found' });
		}

		const isValid = await verifyPassword(foundUser.passwordHash, currentPassword);
		if (!isValid) {
			return fail(400, { message: 'Invalid current password' });
		}

		const userId = authSession.user.id;
		const currentSession = authSession.session;
		const hashedPassword = await hashPassword(newPassword);
		await db.transaction(async (tx) => {
			await tx.update(user).set({ passwordHash: hashedPassword }).where(eq(user.id, userId));

			// Reset links already issued must stop working too.
			await tx.delete(passwordResetToken).where(eq(passwordResetToken.userId, userId));

			// Sign out every OTHER session atomically while keeping the caller signed in.
			await invalidateOtherSessionsAndReissueCookie(
				event,
				userId,
				currentSession,
				tx as unknown as typeof db
			);
		});

		return { success: true };
	},

	updateNotifications: async (event) => {
		const { request, locals } = event;
		const authSession = await locals.auth();
		if (!authSession?.user) {
			return fail(401, { message: 'Unauthorized' });
		}

		await rateLimit(event, RateLimitPresets.API, perUserKey('settings-notifications'));

		const data = await request.formData();
		const emailNotifications = data.get('emailNotifications') === 'true' ? 1 : 0;
		const pushRaw = data.get('pushNotifications');
		const pushNotifications = pushRaw === 'true' ? 1 : 0;
		const inAppRaw = data.get('inAppNotifications');
		const hasInAppField = inAppRaw !== null;
		const inAppNotifications = inAppRaw === 'true' ? 1 : 0;
		const reminderNotifications = data.get('reminderNotifications') === 'true' ? 1 : 0;
		const updatedAt = formatSqliteTimestamp();

		await db
			.insert(userPreferences)
			.values({
				userId: authSession.user.id,
				emailNotifications,
				pushNotifications,
				...(hasInAppField ? { inAppNotifications } : {}),
				reminderNotifications,
				updatedAt
			})
			.onConflictDoUpdate({
				target: userPreferences.userId,
				set: {
					emailNotifications,
					// The form no longer sends push, and older client tabs omit in-app; keep saved choices.
					...(pushRaw !== null ? { pushNotifications } : {}),
					...(hasInAppField ? { inAppNotifications } : {}),
					reminderNotifications,
					updatedAt
				}
			});

		return { success: true };
	}
};
