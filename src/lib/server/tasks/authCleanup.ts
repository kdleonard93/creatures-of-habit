import {
	cleanupExpiredSessions,
	cleanupExpiredTokens,
	cleanupExpiredVerificationTokens
} from '$lib/server/auth';
import { logger } from '$lib/utils/logger';

export interface AuthCleanupSummary {
	expiredSessions: number;
	expiredPasswordResetTokens: number;
	expiredEmailVerificationTokens: number;
}

/**
 * Deletes expired sessions, password reset tokens, and email verification
 * tokens. Errors propagate so TaskScheduler logs and captures them.
 */
export async function runAuthCleanup(): Promise<AuthCleanupSummary> {
	const [expiredSessions, expiredPasswordResetTokens, expiredEmailVerificationTokens] =
		await Promise.all([
			cleanupExpiredSessions(),
			cleanupExpiredTokens(),
			cleanupExpiredVerificationTokens()
		]);

	const summary: AuthCleanupSummary = {
		expiredSessions,
		expiredPasswordResetTokens,
		expiredEmailVerificationTokens
	};

	logger.info('Auth cleanup task finished', { ...summary });
	return summary;
}
