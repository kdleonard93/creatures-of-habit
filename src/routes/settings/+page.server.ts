// src/routes/settings/+page.server.ts
import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { db } from '$lib/server/db';
import { user, userPreferences } from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
import { hashPassword, verifyPassword } from '$lib/utils/password';
import { invalidateOtherSessionsAndReissueCookie } from '$lib/server/auth';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';
import { validateNewPassword } from '$lib/shared/validation/password';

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

        if (!currentPassword || !newPassword) {
            return fail(400, { message: 'Missing required fields' });
        }

        const policyError = validateNewPassword(newPassword.toString());
        if (policyError) {
            return fail(400, { message: policyError });
        }

        const foundUser = await db.query.user.findFirst({
            where: eq(user.id, authSession.user.id)
        });

        if (!foundUser) {
            return fail(404, { message: 'User not found' });
        }

        const isValid = await verifyPassword(foundUser.passwordHash, currentPassword.toString());
        if (!isValid) {
            return fail(400, { message: 'Invalid current password' });
        }

        const hashedPassword = await hashPassword(newPassword.toString());
        await db
            .update(user)
            .set({ passwordHash: hashedPassword })
            .where(eq(user.id, authSession.user.id));

        // Changing a password signs out every OTHER session but keeps the caller
        // logged in and re-issues the current cookie. This matches
        // settings/password. See docs/audit-backlog.md A-1.
        await invalidateOtherSessionsAndReissueCookie(
            event,
            authSession.user.id,
            authSession.session
        );

        return { success: true };
    },

    updateNotifications: async ({ request, locals }) => {
        const authSession = await locals.auth();
        if (!authSession?.user) {
            return fail(401, { message: 'Unauthorized' });
        }

        const data = await request.formData();
        const emailNotifications = data.get('emailNotifications') === 'true' ? 1 : 0;
        const pushNotifications = data.get('pushNotifications') === 'true' ? 1 : 0;
        const inAppRaw = data.get('inAppNotifications');
        const hasInAppField = inAppRaw !== null;
        const inAppNotifications = inAppRaw === 'true' ? 1 : 0;
        const reminderNotifications = data.get('reminderNotifications') === 'true' ? 1 : 0;

        await db
            .insert(userPreferences)
            .values({
                userId: authSession.user.id,
                emailNotifications,
                pushNotifications,
                ...(hasInAppField ? { inAppNotifications } : {}),
                reminderNotifications
            })
            .onConflictDoUpdate({
                target: userPreferences.userId,
                set: {
                    emailNotifications,
                    pushNotifications,
                    // Preserve an existing in-app opt-out when an older client tab omits the field.
                    ...(hasInAppField ? { inAppNotifications } : {}),
                    reminderNotifications
                }
            });

        return { success: true };
    }
};