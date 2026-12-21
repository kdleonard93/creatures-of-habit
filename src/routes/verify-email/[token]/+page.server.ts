import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { db } from '$lib/server/db';
import * as table from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
import { validateEmailVerificationToken } from '$lib/server/auth';
import { sendWelcomeEmail } from '$lib/server/services/emailVerificationService';
import { captureServerException } from '$lib/server/observability';
import { logger } from '$lib/utils/logger';

export const load: PageServerLoad = async ({ params }) => {
	const token = params.token;

	let result: Awaited<ReturnType<typeof validateEmailVerificationToken>>;
	try {
		result = await validateEmailVerificationToken(token);
	} catch (err) {
		logger.error('Error validating email verification token', {
			error: err instanceof Error ? err.message : String(err)
		});
		captureServerException(err, { operation: 'auth.verify_email.validate' });
		throw error(500, {
			message: 'An error occurred while verifying your email. Please try again.'
		});
	}

	if (!result) {
		throw error(400, {
			message: 'Invalid or expired verification link. Please request a new verification email.'
		});
	}

	const { user, tokenId } = result;

	let verified = false;
	try {
		verified = await db.transaction(async (tx) => {
			const deleted = await tx
				.delete(table.emailVerificationToken)
				.where(eq(table.emailVerificationToken.id, tokenId))
				.returning({ id: table.emailVerificationToken.id });
			if (deleted.length === 0) {
				return false;
			}
			await tx
				.update(table.user)
				.set({
					emailVerified: true,
					emailVerifiedAt: new Date().toISOString()
				})
				.where(eq(table.user.id, user.id));
			return true;
		});
	} catch (err) {
		logger.error('Error marking email as verified', {
			userId: user.id,
			error: err instanceof Error ? err.message : String(err)
		});
		captureServerException(err, { operation: 'auth.verify_email.commit' });
		throw error(500, {
			message: 'An error occurred while verifying your email. Please try again.'
		});
	}

	if (!verified) {
		throw error(400, {
			message: 'Invalid or expired verification link. Please request a new verification email.'
		});
	}

	// Send welcome email in the background and report resolved Resend errors.
	void sendWelcomeEmail(user.email, user.username).then((emailRes) => {
		if (!emailRes.success) {
			logger.warn('Failed to send welcome email', {
				userId: user.id,
				error: emailRes.error
			});
			captureServerException(new Error(emailRes.error || 'Failed to send welcome email'), {
				operation: 'auth.welcome_email'
			});
		}
	});

	return {
		success: true,
		username: user.username,
		email: user.email
	};
};
