import { fail } from '@sveltejs/kit';
import type { Actions } from './$types';
import { db } from '$lib/server/db';
import * as table from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
import { Resend } from "resend";
import * as auth from '$lib/server/auth';
import { rateLimit, RateLimitPresets } from '$lib/server/rateLimit';
import { buildPasswordResetUrl } from '$lib/utils/url';
import { escapeHtml } from '$lib/utils/html';
import { captureServerException } from '$lib/server/observability';

const resendToken = process.env.RESEND_API_KEY;
const SENDER_EMAIL = process.env.SENDER_EMAIL || 'onboarding@resend.dev';
const APP_NAME = 'Creatures of Habit';
let resend: Resend | null = null;
if (resendToken) {
  resend = new Resend(resendToken);
}

export const actions = {
  default: async (event) => {
    await rateLimit(event, RateLimitPresets.PASSWORD_RESET);

    const formData = await event.request.formData();
    const username = formData.get('username') as string | null;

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
    if (resend) {
      try {
        const safeUsername = escapeHtml(user.username);
        const safeResetLink = escapeHtml(resetLink);
        const { error } = await resend.emails.send({
          from: `${APP_NAME} <${SENDER_EMAIL}>`,
          to: user.email,
          subject: `Password Reset - ${APP_NAME}`,
          html: `
            <h2>Password Reset</h2>
            <p>Hello ${safeUsername},</p>
            <p>You requested a password reset for your Creatures of Habit account.</p>
            <p><strong>Security Notice:</strong> If you did not request this password reset, please ignore this email and consider changing your password immediately.</p>
            <p>Click the link below to reset your password:</p>
            <p><a href="${safeResetLink}" style="background-color: #007bff; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px; display: inline-block;">Reset Password</a></p>
            <p>If you didn't request this, you can safely ignore this email.</p>
            <p><strong>Important:</strong> This link will expire in 1 hour for your security.</p>
            <p>Link: ${safeResetLink}</p>
          `
        });
        if (error) {
          // Resend resolves with an error object instead of throwing. Log and report it,
          // but still return success to avoid revealing which usernames exist.
          console.error('Failed to send password reset email:', error);
          captureServerException(new Error(`Resend send failed: ${error.message}`), {
            operation: 'auth.forgot_password_email',
            resend_error: error.name
          });
        }
      } catch (error) {
        console.error('Failed to send password reset email:', error);
        captureServerException(error, { operation: 'auth.forgot_password_email' });
        return {success: true}
      }
    } else {
      console.info('Email sending skipped - Resend API key not configured');
      return {success: true}
    }

    return { success: true };
  }
} satisfies Actions;
