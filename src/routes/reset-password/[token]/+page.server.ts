import { fail, redirect, error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import * as auth from '$lib/server/auth';
import { hashPassword } from '$lib/utils/password';
import { db } from '$lib/server/db';
import * as table from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';
import { validateNewPassword } from '$lib/shared/validation/password';
import { captureServerException } from '$lib/server/observability';
import { logger } from '$lib/utils/logger';

export const load: PageServerLoad = async ({ params }) => {
	const token = params.token;
	if (!token) {
		throw error(400, 'Reset token is required');
	}
	const result = await auth.validatePasswordResetToken(token);

	if (!result) {
		throw error(400, 'Invalid or expired token. Please request a new password reset link.');
	}

	return {
		tokenValid: true
	};
};

export const actions = {
	default: async (event) => {
		const { request, params } = event;
		// Keyed per client, not per path, since the path contains the token.
		await rateLimit(event, RateLimitPresets.AUTH, perUserKey('reset-password'));

		const formData = await request.formData();
		const password = formData.get('password');
		const confirmPassword = formData.get('confirmPassword');

		if (
			typeof password !== 'string' ||
			!password ||
			typeof confirmPassword !== 'string' ||
			!confirmPassword
		) {
			return fail(400, { message: 'All fields are required' });
		}

		const policyError = validateNewPassword(password);
		if (policyError) {
			return fail(400, { message: policyError });
		}

		if (password !== confirmPassword) {
			return fail(400, { message: "Passwords don't match" });
		}

		const token = params.token;
		if (!token) {
			return fail(400, { message: 'Reset token is required' });
		}

		const tokenValidation = await auth.validatePasswordResetToken(token);
		if (!tokenValidation) {
			return fail(400, { message: 'Invalid or expired token' });
		}

		const { user, tokenId } = tokenValidation;

		try {
			const passwordHash = await hashPassword(password);

			const consumed = await db.transaction(async (tx) => {
				const deleted = await tx
					.delete(table.passwordResetToken)
					.where(eq(table.passwordResetToken.id, tokenId))
					.returning({ id: table.passwordResetToken.id });
				if (deleted.length === 0) {
					return false;
				}
				await tx
					.update(table.user)
					.set({ passwordHash })
					.where(eq(table.user.id, user.id));
				await tx.delete(table.session).where(eq(table.session.userId, user.id));
				return true;
			});

			if (!consumed) {
				return fail(400, { message: 'Invalid or expired token' });
			}

			if (event.cookies.get(auth.sessionCookieName)) {
				auth.deleteSessionTokenCookie(event);
			}
		} catch (err) {
			logger.error('Password reset error', {
				error: err instanceof Error ? err.message : String(err)
			});
			captureServerException(err, { operation: 'auth.reset_password' });
			return fail(500, { message: 'An error occurred. Please try again.' });
		}

		throw redirect(302, '/login');
	}
} satisfies Actions;
