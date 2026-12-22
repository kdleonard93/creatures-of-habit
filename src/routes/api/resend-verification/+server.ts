import { json, type RequestEvent } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import * as schema from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
import { createEmailVerificationToken } from '$lib/server/auth';
import { sendVerificationEmail } from '$lib/server/services/emailVerificationService';
import { rateLimit } from '$lib/server/rateLimit';
import { captureServerException } from '$lib/server/observability';
import { logger } from '$lib/utils/logger';

export const POST = async (event: RequestEvent) => {
	await rateLimit(event, {
		maxRequests: 3,
		windowMs: 60 * 60 * 1000
	});
	
	let email: unknown;
	try {
		({ email } = (await event.request.json()) ?? {});
	} catch {
		return json({ success: false, error: 'Invalid JSON body' }, { status: 400 });
	}

	if (!email || typeof email !== 'string') {
		return json({ success: false, error: 'Email is required' }, { status: 400 });
	}
	
	const [user] = await db
		.select()
		.from(schema.user)
		.where(eq(schema.user.email, email.toLowerCase()))
		.limit(1);
	

	if (!user) {
		return json({ success: true, message: 'If an account exists, verification email has been sent.' });
	}
	
	if (user.emailVerified) {
		return json({ success: true, message: 'Email already verified.' });
	}
	
	try {
		const token = await createEmailVerificationToken(user.id, user.email);
		const emailResult = await sendVerificationEmail(user.email, user.username, token);
		if (!emailResult.success) {
			logger.error('Failed to resend verification email', { error: emailResult.error });
			captureServerException(
				new Error(`Resend verification email failed: ${emailResult.error ?? 'Unknown error'}`),
				{ operation: 'auth.resend_verification_email' }
			);
		}
	} catch (error) {
		logger.error('Failed to resend verification email', {
			error: error instanceof Error ? error.message : String(error)
		});
		captureServerException(error, { operation: 'auth.resend_verification_email' });
	}
	
	return json({ 
		success: true, 
		message: 'If an account exists, verification email has been sent.' 
	});
};