// src/routes/settings/password/+page.server.ts
import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { db } from '$lib/server/db';
import * as table from '$lib/server/db/schema';
import { verifyPassword, hashPassword } from '$lib/utils/password';
import { eq } from 'drizzle-orm';
import { invalidateOtherSessionsAndReissueCookie } from '$lib/server/auth';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';
import { validateNewPassword } from '$lib/shared/validation/password';
import { captureServerException } from '$lib/server/observability';

export const load: PageServerLoad = async ({ locals }) => {
    if (!locals.session) {
        throw redirect(302, '/login');
    }
    return {};
};

export const actions = {
    default: async (event) => {
        const { request, locals } = event;
        if (!locals.session) {
            throw redirect(302, '/login');
        }

        await rateLimit(event, RateLimitPresets.PASSWORD_CHANGE, perUserKey('password-change'));

        const formData = await request.formData();
        const currentPassword = formData.get('currentPassword');
        const newPassword = formData.get('newPassword');
        const confirmPassword = formData.get('confirmPassword');

        if (!currentPassword || !newPassword || !confirmPassword) {
            return fail(400, {
                message: 'All fields are required'
            });
        }

        if (newPassword !== confirmPassword) {
            return fail(400, {
                message: 'New passwords do not match'
            });
        }

        const policyError = validateNewPassword(newPassword.toString());
        if (policyError) {
            return fail(400, { message: policyError });
        }

        try {
            const [user] = await db
                .select({
                    id: table.user.id,
                    passwordHash: table.user.passwordHash
                })
                .from(table.user)
                .where(eq(table.user.id, locals.session.userId));

            if (!user) {
                return fail(404, {
                    message: 'User not found'
                });
            }

            const validPassword = await verifyPassword(user.passwordHash, currentPassword.toString());
            if (!validPassword) {
                return fail(400, {
                    message: 'Current password is incorrect'
                });
            }

            const newHashedPassword = await hashPassword(newPassword.toString());

            await db
                .update(table.user)
                .set({ passwordHash: newHashedPassword })
                .where(eq(table.user.id, user.id));

            // Sign out every OTHER session but keep this one signed in, matching
            // the settings page. See docs/audit-backlog.md A-1.
            await invalidateOtherSessionsAndReissueCookie(event, locals.session.userId, locals.session);

            return {
                success: true,
                message: 'Password updated successfully'
            };
        } catch (error) {
            console.error('Password update error:', error);
            captureServerException(error, { operation: 'settings.password_change' });
            return fail(500, {
                message: 'An error occurred while updating your password'
            });
        }
    }
} satisfies Actions;
