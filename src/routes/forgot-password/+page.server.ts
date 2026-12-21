import { fail } from '@sveltejs/kit';
import type { Actions } from './$types';
import { db } from '$lib/server/db';
import * as table from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
import * as auth from '$lib/server/auth';
import { rateLimit, RateLimitPresets } from '$lib/server/rateLimit';
import { buildPasswordResetUrl } from '$lib/utils/url';
import { escapeHtml } from '$lib/utils/html';
import { captureServerException } from '$lib/server/observability';
import { EMAIL_COLORS, renderEmailLayout } from '$lib/server/services/email/emailLayout';
import { ResendEmailProvider } from '$lib/server/services/email/ResendEmailProvider';
import { logger } from '$lib/utils/logger';

const SENDER_EMAIL = process.env.SENDER_EMAIL || 'onboarding@resend.dev';
const APP_NAME = 'Creatures of Habit';
const emailProvider = new ResendEmailProvider(process.env.RESEND_API_KEY);

export const actions = {
	default: async (event) => {
		await rateLimit(event, RateLimitPresets.PASSWORD_RESET);

		const formData = await event.request.formData();
		const rawUsername = formData.get('username');
		const username = typeof rawUsername === 'string' ? rawUsername.trim() : '';

		if (!username) {
			return fail(400, { message: 'Username is required' });
		}

		const [user] = await db
			.select()
			.from(table.user)
			.where(eq(table.user.username, username))
			.limit(1);

		if (!user) {
			return { success: true };
		}

		const token = await auth.createPasswordResetToken(user.id);
		const resetLink = buildPasswordResetUrl(token);

		if (emailProvider.isConfigured()) {
			const safeUsername = escapeHtml(user.username);
			const result = await emailProvider.sendEmail({
				from: `${APP_NAME} <${SENDER_EMAIL}>`,
				to: user.email,
				subject: `Password Reset - ${APP_NAME}`,
				html: renderEmailLayout({
					title: `Password Reset - ${APP_NAME}`,
					preheader: `Reset your ${APP_NAME} password. This link expires in 1 hour.`,
					eyebrow: 'Account Recovery',
					heading: 'Reset your password',
					bodyHtml: `
						<p style="margin: 0 0 14px 0; color: ${EMAIL_COLORS.body}; font-size: 15px; line-height: 1.65;">
							Hello ${safeUsername}, we received a request to reset the password for your ${APP_NAME} account.
						</p>
						<p style="margin: 0; color: ${EMAIL_COLORS.body}; font-size: 15px; line-height: 1.65;">
							Use the button below to choose a new password.
						</p>
					`,
					cta: {
						label: 'Reset Password',
						url: resetLink,
						showFallbackLink: true
					},
					footnoteHtml: `
						<p style="margin: 0 0 8px 0;">
							<strong style="color: ${EMAIL_COLORS.text};">This link expires in 1 hour</strong> for your security.
						</p>
						<p style="margin: 0;">
							If you did not request a password reset, you can safely ignore this email.
						</p>
					`
				})
			});

			if (!result.success) {
				logger.error('Failed to send password reset email', { error: result.error });
				captureServerException(new Error(`Resend send failed: ${result.error ?? 'Unknown error'}`), {
					operation: 'auth.forgot_password_email'
				});
			}
		} else {
			logger.warn('Password reset email skipped: Resend API key not configured');
		}

		return { success: true };
	}
} satisfies Actions;
