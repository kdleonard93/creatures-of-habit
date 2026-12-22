import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '$lib/server/db';
import * as schema from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
import { rateLimit, RateLimitPresets, getClientIP } from '$lib/server/rateLimit';
import { isUniqueConstraintError } from '$lib/server/db/errors';
import { z } from 'zod';
import { captureServerException } from '$lib/server/observability';
import { logger } from '$lib/utils/logger';

/**
 * Server-side validation for waitlist submissions. `website` is the honeypot and
 * `renderedAt` is the optional client timestamp for a time-to-submit check.
 * See docs/reports/06-abuse.md P-2, P-4, P-6.
 */
const waitlistSchema = z.object({
    email: z
        .string()
        .trim()
        .toLowerCase()
        .email('Please enter a valid email address')
        .max(254, 'Email is too long'),
    referralSource: z.string().trim().max(200, 'Referral source is too long').optional(),
    website: z.string().optional(),
    // Optional and tolerant: a missing or malformed timestamp is ignored rather
    // than rejected, because an unsigned client timestamp is advisory only.
    renderedAt: z.coerce.number().int().optional().catch(undefined),
});

/** Submissions faster than this are treated as automated and silently dropped. */
const MIN_SUBMIT_MS = 2000;

export const POST: RequestHandler = async (event) => {
    // Shared preset: 5 submissions per hour per client IP plus path.
    await rateLimit(event, RateLimitPresets.WAITLIST);

    try {
        const data = await event.request.json();
        const validatedData = waitlistSchema.parse(data);
        const email = validatedData.email;

        // A negative elapsed time means the visitor's clock runs fast, not that they are a bot.
        const elapsedMs =
            validatedData.renderedAt === undefined ? null : Date.now() - validatedData.renderedAt;
        const submittedTooFast = elapsedMs !== null && elapsedMs >= 0 && elapsedMs < MIN_SUBMIT_MS;

        // Bots fill the hidden honeypot field or post instantly. Pretend success, store nothing.
        if (validatedData.website || submittedTooFast) {
            return json({
                success: true,
                message: 'Thanks for joining the waitlist! We\'ll notify you when we launch.',
                redirectTo: '/waitlist/thank-you'
            });
        }

        // Check if email already exists
        const existingEntry = await db.select()
            .from(schema.userWaitlist)
            .where(eq(schema.userWaitlist.email, email))
            .limit(1);
        if (existingEntry.length > 0) {
            // Email already exists - redirect to thank you page with already signed up flag
            return json({
                success: true,
                message: 'You\'re already on our waitlist! We\'ll notify you when we launch.',
                alreadySignedUp: true,
                redirectTo: '/waitlist/thank-you'
            });
        }

        // Derive the client IP with the trusted-proxy logic rather than storing
        // the attacker-controlled x-forwarded-for value directly.
        const ipAddress = getClientIP(event);
        const userAgent = (event.request.headers.get('user-agent') ?? 'unknown').slice(0, 300);
        const referralSource = (
            validatedData.referralSource ??
            event.request.headers.get('referer') ??
            'direct'
        ).slice(0, 200);

        // Add to waitlist
        const [waitlistEntry] = await db.insert(schema.userWaitlist).values({
            email,
            ipAddress,
            userAgent,
            referralSource,
            status: 'new',
        }).returning();

        return json({
            success: true,
            message: 'Thanks for joining the waitlist! We\'ll notify you when we launch.',
            entryId: waitlistEntry.id,
            redirectTo: '/waitlist/thank-you'
        });

    } catch (error) {
        if (error instanceof SyntaxError) {
            return json({
                success: false,
                error: 'Invalid request payload'
            }, { status: 400 });
        }

        if (error && typeof error === 'object' && 'issues' in error) {
            // Zod validation error
            const zodError = error as z.ZodError;
            return json({
                success: false,
                error: zodError.issues[0]?.message || 'Invalid email address'
            }, { status: 400 });
        }

        // Handle database unique constraint violations
        if (isUniqueConstraintError(error)) {
            return json({
                success: true,
                message: 'You\'re already on our waitlist! We\'ll notify you when we launch.',
                alreadySignedUp: true,
                redirectTo: '/waitlist/thank-you'
            });
        }

        logger.error('Waitlist submission error', {
            error: error instanceof Error ? error.message : String(error)
        });
        captureServerException(error, { operation: 'waitlist.submit' });
        return json({
            success: false,
            error: 'An unexpected error occurred. Please try again.'
        }, { status: 500 });
    }
};
