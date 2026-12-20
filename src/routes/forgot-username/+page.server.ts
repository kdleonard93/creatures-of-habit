import { fail } from '@sveltejs/kit';
import type { Actions } from './$types';
import { db } from '$lib/server/db';
import * as table from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
import { ResendEmailProvider } from '$lib/server/services/email/ResendEmailProvider';
import { rateLimit, RateLimitPresets } from '$lib/server/rateLimit';
import { escapeHtml } from '$lib/utils/html';
import { captureServerException } from '$lib/server/observability';

const SENDER_EMAIL = process.env.SENDER_EMAIL || 'onboarding@resend.dev';
const APP_NAME = 'Creatures of Habit';
const emailProvider = new ResendEmailProvider(process.env.RESEND_API_KEY);

export const actions = {
  default: async (event) => {
    // Apply rate limiting for username recovery requests
    await rateLimit(event, RateLimitPresets.PASSWORD_RESET);

    const formData = await event.request.formData();
    const email = formData.get('email') as string | null;

    if (!email) {
      return fail(400, { message: 'Email is required' });
    }
    // Sanitize email
    const sanitizedEmail = email.trim().toLowerCase();
    if (!sanitizedEmail) {
      return fail(400, { message: 'Email is required' });
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(sanitizedEmail)) {
      return fail(400, { message: 'Please enter a valid email address' });
    }

    // Check email service configuration before looking up the user so an
    // unconfigured service returns the same 500 for existing and unknown emails
    // (no account enumeration signal). See docs/audit-backlog.md S-5.
    if (!emailProvider.isConfigured()) {
      console.info('Email sending skipped - Resend API key not configured');
      captureServerException(new Error('RESEND_API_KEY is not configured'), {
        operation: 'auth.forgot_username_email'
      });
      return fail(500, { message: 'Email service not configured. Please contact support.' });
    }

    // Find user by email. Registration stores lowercased emails, so the
    // lookup must use the normalized value, not the raw submitted one.
    // See docs/audit-backlog.md S-5.
    const [user] = await db
      .select()
      .from(table.user)
      .where(eq(table.user.email, sanitizedEmail))
      .limit(1);

    if (!user) {
      // Don't reveal if email doesn't exist
      return { success: true };
    }

    // Send email with username. On provider failure, log and report the error
    // but still return generic success (matching forgot-password) so a Resend
    // outage cannot be used as an account enumeration oracle.
    const safeUsername = escapeHtml(user.username);
    const result = await emailProvider.sendEmail({
      from: `${APP_NAME} <${SENDER_EMAIL}>`,
      to: sanitizedEmail,
      subject: `Your Username - ${APP_NAME}`,
      html: `
        <h2>Your Username</h2>
        <p>Hello,</p>
        <p>Your username for Creatures of Habit is: <strong>${safeUsername}</strong></p>
        <p><strong>Security Notice:</strong> If you did not request this information, someone may be trying to access your account. Please secure your account immediately.</p>
        <p>If you didn't request this information, you can safely ignore this email.</p>
        <p>Thank you for using Creatures of Habit!</p>
      `
    });

    if (!result.success) {
      console.error('Failed to send username email:', result.error);
      captureServerException(new Error(`Resend send failed: ${result.error ?? 'Unknown error'}`), {
        operation: 'auth.forgot_username_email'
      });
    }

    return { success: true };
  }
} satisfies Actions;
