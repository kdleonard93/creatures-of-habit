import { buildEmailVerificationUrl, getCanonicalBaseUrl } from '$lib/utils/url';
import { escapeHtml } from '$lib/utils/html';
import { z } from 'zod';
import type { EmailProvider } from '$lib/types';
import { ResendEmailProvider } from './email/ResendEmailProvider';
import { EMAIL_COLORS, renderEmailLayout } from './email/emailLayout';

// Default configuration
const SENDER_EMAIL = process.env.SENDER_EMAIL || 'onboarding@resend.dev';
const APP_NAME = 'Creatures of Habit';

// Initialize default provider
const defaultEmailProvider = new ResendEmailProvider(process.env.RESEND_API_KEY);

// Validation schemas
const emailSchema = z.string().email('Invalid email format').max(255);
const usernameSchema = z.string().min(3).max(30).regex(/^[a-zA-Z0-9_-]+$/, 'Username can only contain letters, numbers, underscores, and hyphens');
const tokenSchema = z.string().min(1, 'Token is required');
const habitTitleSchema = z.string().min(1, 'Habit title is required').max(200, 'Habit title must be 200 characters or less');

export function sanitizeEmailSubject(subject: string): string {
    return subject
        .split('')
        .filter(char => {
            const code = char.charCodeAt(0);
            return code >= 0x20 && code !== 0x7F;
        })
        .join('')
        .trim();
}

/**
 * Creates the HTML template for verification email
 */
export function createVerificationEmailTemplate(username: string, verificationLink: string): string {
    const safeUsername = escapeHtml(username);

    return renderEmailLayout({
        title: `Verify Your Email - ${APP_NAME}`,
        preheader: `Confirm your email address to activate your ${APP_NAME} account.`,
        eyebrow: 'Email Verification',
        heading: `Welcome, ${username}`,
        bodyHtml: `
            <p style="margin: 0 0 14px 0; color: ${EMAIL_COLORS.body}; font-size: 15px; line-height: 1.65;">
                Thanks for joining ${APP_NAME}, ${safeUsername}. Your creature is ready to start building streaks and earning XP.
            </p>
            <p style="margin: 0; color: ${EMAIL_COLORS.body}; font-size: 15px; line-height: 1.65;">
                Confirm your email address below to unlock your dashboard and daily quests.
            </p>
        `,
        cta: {
            label: 'Verify Email Address',
            url: verificationLink,
            showFallbackLink: true
        },
        footnoteHtml: `
            <p style="margin: 0 0 8px 0;">
                <strong style="color: ${EMAIL_COLORS.text};">This link expires in 24 hours</strong> for your security.
            </p>
            <p style="margin: 0;">
                If you did not create an account with ${APP_NAME}, you can safely ignore this email.
            </p>
        `
    });
}

/**
 * Creates the HTML template for welcome email (sent after verification)
 */
export function createWelcomeEmailTemplate(username: string): string {
    const safeUsername = escapeHtml(username);
    const dashboardUrl = `${getCanonicalBaseUrl()}/dashboard`;

    return renderEmailLayout({
        title: `Welcome to ${APP_NAME}`,
        preheader: 'Your account is verified. Open your dashboard to start your first habit.',
        eyebrow: 'Account Activated',
        heading: `You're all set, ${username}`,
        bodyHtml: `
            <p style="margin: 0 0 18px 0; color: ${EMAIL_COLORS.body}; font-size: 15px; line-height: 1.65;">
                Your email is verified and your ${APP_NAME} account is ready, ${safeUsername}.
            </p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 0 0 18px 0;">
                <tr>
                    <td style="background-color: ${EMAIL_COLORS.surfaceBg}; border: 1px solid ${EMAIL_COLORS.border}; border-left: 3px solid ${EMAIL_COLORS.primary}; border-radius: 10px; padding: 18px 20px;">
                        <p style="margin: 0 0 10px 0; color: ${EMAIL_COLORS.text}; font-size: 14px; font-weight: 700;">
                            Quick Start Guide
                        </p>
                        <ul style="margin: 0; padding-left: 18px; color: ${EMAIL_COLORS.body}; font-size: 14px; line-height: 1.75;">
                            <li>Create your first habit to start tracking</li>
                            <li>Complete daily quests to earn XP and level up your creature</li>
                            <li>Spend stat points to strengthen your character</li>
                            <li>Keep your streaks alive across daily, weekly, or custom schedules</li>
                        </ul>
                    </td>
                </tr>
            </table>
            <p style="margin: 0; color: ${EMAIL_COLORS.body}; font-size: 15px; line-height: 1.65;">
                Small, consistent actions compound quickly. Good luck on your adventure.
            </p>
        `,
        cta: {
            label: 'Open Your Dashboard',
            url: dashboardUrl,
            showFallbackLink: false
        }
    });
}

/**
 * Creates the HTML template for habit reminder email
 */
export function createHabitReminderEmailTemplate(username: string, habitTitle: string, dashboardLink: string): string {
    const safeUsername = escapeHtml(username);
    const safeHabitTitle = escapeHtml(habitTitle);

    return renderEmailLayout({
        title: `Habit Reminder - ${APP_NAME}`,
        preheader: `Friendly reminder to complete "${habitTitle}".`,
        eyebrow: 'Habit Reminder',
        heading: `Hey ${username}`,
        bodyHtml: `
            <p style="margin: 0 0 16px 0; color: ${EMAIL_COLORS.body}; font-size: 15px; line-height: 1.65;">
                Just a quick check-in for ${safeUsername}. Your habit is waiting for today:
            </p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 0 0 16px 0;">
                <tr>
                    <td style="background-color: ${EMAIL_COLORS.surfaceBg}; border: 1px solid ${EMAIL_COLORS.border}; border-left: 3px solid ${EMAIL_COLORS.primary}; border-radius: 10px; padding: 14px 18px;">
                        <p style="margin: 0; color: ${EMAIL_COLORS.text}; font-size: 16px; font-weight: 700;">
                            ${safeHabitTitle}
                        </p>
                    </td>
                </tr>
            </table>
            <p style="margin: 0; color: ${EMAIL_COLORS.body}; font-size: 15px; line-height: 1.65;">
                Check it off on your dashboard to keep your streak alive and earn XP.
            </p>
        `,
        cta: {
            label: 'View Dashboard',
            url: dashboardLink,
            showFallbackLink: true
        },
        footnoteHtml: `
            <p style="margin: 0;">
                Manage your email and reminder preferences anytime in Account Settings.
            </p>
        `
    });
}

/**
 * Service class for handling email verification
 */
export class EmailVerificationService {
    constructor(private emailProvider: EmailProvider) {}

    async sendVerificationEmail(
        email: string,
        username: string,
        token: string
    ): Promise<{ success: boolean; error?: string }> {

        const emailValidation = emailSchema.safeParse(email);
        if (!emailValidation.success) {
            return { success: false, error: emailValidation.error.issues[0].message };
        }
        
        const usernameValidation = usernameSchema.safeParse(username);
        if (!usernameValidation.success) {
            return { success: false, error: usernameValidation.error.issues[0].message };
        }
        
        const tokenValidation = tokenSchema.safeParse(token);
        if (!tokenValidation.success) {
            return { success: false, error: tokenValidation.error.issues[0].message };
        }
        
        try {
            const verificationUrl = buildEmailVerificationUrl(token);
            const htmlContent = createVerificationEmailTemplate(username, verificationUrl);
            
            return await this.emailProvider.sendEmail({
                from: `${APP_NAME} <${SENDER_EMAIL}>`,
                to: email,
                subject: `Verify Your Email - ${APP_NAME}`,
                html: htmlContent
            });
        } catch (error) {
            console.error('Failed to send verification email:', error);
            return { success: false, error: 'Failed to send email' };
        }
    }

    async sendWelcomeEmail(
        email: string,
        username: string
    ): Promise<{ success: boolean; error?: string }> {

        const emailValidation = emailSchema.safeParse(email);
        if (!emailValidation.success) {
            return { success: false, error: emailValidation.error.issues[0].message };
        }
        
        const usernameValidation = usernameSchema.safeParse(username);
        if (!usernameValidation.success) {
            return { success: false, error: usernameValidation.error.issues[0].message };
        }
        
        try {
            const htmlContent = createWelcomeEmailTemplate(username);
            
            return await this.emailProvider.sendEmail({
                from: `${APP_NAME} <${SENDER_EMAIL}>`,
                to: email,
                subject: `🎉 Welcome to ${APP_NAME}!`,
                html: htmlContent
            });
        } catch (error) {
            console.error('Failed to send welcome email:', error);
            return { success: false, error: 'Failed to send email' };
        }
    }

    async sendHabitReminderEmail(
        email: string,
        username: string,
        habitTitle: string,
        idempotencyKey?: string
    ): Promise<{ success: boolean; error?: string }> {

        const emailValidation = emailSchema.safeParse(email);
        if (!emailValidation.success) {
            return { success: false, error: emailValidation.error.issues[0].message };
        }
        
        const usernameValidation = usernameSchema.safeParse(username);
        if (!usernameValidation.success) {
            return { success: false, error: usernameValidation.error.issues[0].message };
        }
        
        const habitTitleValidation = habitTitleSchema.safeParse(habitTitle);
        if (!habitTitleValidation.success) {
            return { success: false, error: habitTitleValidation.error.issues[0].message };
        }
        
        try {
            const baseUrl = getCanonicalBaseUrl();
            const dashboardLink = `${baseUrl}/dashboard`;
            const htmlContent = createHabitReminderEmailTemplate(username, habitTitle, dashboardLink);
            
            const sanitizedHabitTitle = sanitizeEmailSubject(habitTitle);
            
            return await this.emailProvider.sendEmail({
                from: `${APP_NAME} <${SENDER_EMAIL}>`,
                to: email,
                subject: `Reminder: ${sanitizedHabitTitle} - ${APP_NAME}`,
                html: htmlContent,
                idempotencyKey
            });
        } catch (error) {
            console.error('Failed to send habit reminder email:', error);
            return { success: false, error: 'Failed to send email' };
        }
    }
}

// Export singleton for backward compatibility
const emailService = new EmailVerificationService(defaultEmailProvider);

export const sendVerificationEmail = emailService.sendVerificationEmail.bind(emailService);
export const sendWelcomeEmail = emailService.sendWelcomeEmail.bind(emailService);
export const sendHabitReminderEmail = emailService.sendHabitReminderEmail.bind(emailService);