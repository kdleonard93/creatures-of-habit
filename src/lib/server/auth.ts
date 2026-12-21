import type { RequestEvent } from '@sveltejs/kit';
import { and, eq, lt, ne } from 'drizzle-orm';
import { sha256 } from '@oslojs/crypto/sha2';
import { encodeBase32LowerCase, encodeHexLowerCase } from '@oslojs/encoding';
import { db } from '$lib/server/db';
import * as table from '$lib/server/db/schema';

const DAY_IN_MS = 1000 * 60 * 60 * 24;

export const sessionCookieName = 'auth-session';

export function generateSessionToken() {
	const bytes = crypto.getRandomValues(new Uint8Array(20));
	const token = encodeBase32LowerCase(bytes);
	return token;
}

export async function createSession(token: string, userId: string, dbInstance = db) {
	const sessionId = encodeHexLowerCase(sha256(new TextEncoder().encode(token)));
	const session: table.Session = {
		id: sessionId,
		userId,
		expiresAt: new Date(Date.now() + DAY_IN_MS * 30)
	};
	await dbInstance.insert(table.session).values(session);
	return session;
}

export async function validateSessionToken(token: string, dbInstance = db) {
	const sessionId = encodeHexLowerCase(sha256(new TextEncoder().encode(token)));
	const [result] = await dbInstance
		.select({
			// Adjust user table here to tweak returned data
			user: { 
				id: table.user.id, 
				username: table.user.username,
				email: table.user.email,
				emailVerified: table.user.emailVerified,
				isAdmin: table.user.isAdmin,
				timezone: table.user.timezone
			},
			session: table.session
		})
		.from(table.session)
		.innerJoin(table.user, eq(table.session.userId, table.user.id))
		.where(eq(table.session.id, sessionId));

	if (!result) {
		return { session: null, user: null };
	}
	const { session, user } = result;

	// Check if session is expired
	const sessionExpired = Date.now() >= session.expiresAt.getTime();
	if (sessionExpired) {
		await dbInstance.delete(table.session).where(eq(table.session.id, session.id));
		return { session: null, user: null };
	}
	// Renew session if close to expiration
	const renewSession = Date.now() >= session.expiresAt.getTime() - DAY_IN_MS * 15;
	if (renewSession) {
		session.expiresAt = new Date(Date.now() + DAY_IN_MS * 30);
		await dbInstance
			.update(table.session)
			.set({ expiresAt: session.expiresAt })
			.where(eq(table.session.id, session.id));
	}

	return { session, user };
}

export type SessionValidationResult = Awaited<ReturnType<typeof validateSessionToken>>;

export async function invalidateSession(sessionId: string, dbInstance = db): Promise<void> {
	await dbInstance.delete(table.session).where(eq(table.session.id, sessionId));
}

/**
 * Revoke all other sessions for a user (or all if `currentSession` is omitted) and reissue the current cookie.
 * See Developer Runbook, "Password-change session revocation".
 */
export async function invalidateOtherSessionsAndReissueCookie(
	event: RequestEvent,
	userId: string,
	currentSession: { id: string; expiresAt: Date } | null | undefined,
	dbInstance = db
): Promise<void> {
	if (currentSession?.id) {
		await dbInstance
			.delete(table.session)
			.where(and(eq(table.session.userId, userId), ne(table.session.id, currentSession.id)));
	} else {
		await dbInstance.delete(table.session).where(eq(table.session.userId, userId));
	}

	const token = event.cookies.get(sessionCookieName);
	if (token && currentSession?.expiresAt) {
		setSessionTokenCookie(event, token, currentSession.expiresAt);
	}
}

export function isSecureRequest(event: RequestEvent): boolean {
	if (process.env.TRUST_PROXY === 'true') {
		const xfProto = event.request.headers.get('x-forwarded-proto');
		if (xfProto) {
			const clientProto = xfProto.split(',')[0]?.trim().toLowerCase();
			if (clientProto) return clientProto === 'https';
		}
	}
	return event.url.protocol === 'https:';
}

export function setSessionTokenCookie(event: RequestEvent, token: string, expiresAt: Date): void {
	event.cookies.set(sessionCookieName, token, {
		httpOnly: true,
		sameSite: "lax",
		secure: isSecureRequest(event),
		expires: expiresAt,
		path: '/'
	});
}

export function deleteSessionTokenCookie(event: RequestEvent): void {
	event.cookies.delete(sessionCookieName, {
		httpOnly: true,
		sameSite: "lax",
		secure: isSecureRequest(event),
		maxAge: 0,
		path: '/'
	});
}

// Password Reset Functions
const HOUR_IN_MS = 1000 * 60 * 60;

export async function createPasswordResetToken(userId: string, dbInstance = db) {
	const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
	const token = encodeHexLowerCase(tokenBytes);
	const tokenId = encodeHexLowerCase(sha256(new TextEncoder().encode(token)));
	const expiresAt = new Date(Date.now() + HOUR_IN_MS);

	const write = async (target: typeof db) => {
		await target
			.delete(table.passwordResetToken)
			.where(eq(table.passwordResetToken.userId, userId));
		await target.insert(table.passwordResetToken).values({
			id: tokenId,
			userId,
			expiresAt
		});
	};

	if (dbInstance === db) {
		await db.transaction(async (tx) => write(tx as unknown as typeof db));
	} else {
		await write(dbInstance);
	}

	return token;
}

export async function createEmailVerificationToken(userId: string, email: string, dbInstance = db) {
	const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
	const token = encodeHexLowerCase(tokenBytes);
	const tokenId = encodeHexLowerCase(sha256(new TextEncoder().encode(token)));
	const expiresAt = new Date(Date.now() + DAY_IN_MS);

	const write = async (target: typeof db) => {
		await target
			.delete(table.emailVerificationToken)
			.where(eq(table.emailVerificationToken.userId, userId));
		await target.insert(table.emailVerificationToken).values({
			id: tokenId,
			userId,
			expiresAt,
			email
		});
	};

	if (dbInstance === db) {
		await db.transaction(async (tx) => write(tx as unknown as typeof db));
	} else {
		await write(dbInstance);
	}

	return token;
}

export async function validatePasswordResetToken(token: string, dbInstance = db) {
	const tokenId = encodeHexLowerCase(sha256(new TextEncoder().encode(token)));
	
	const [result] = await dbInstance
		.select({
			user: {
				id: table.user.id,
				email: table.user.email,
				username: table.user.username
			},
			token: table.passwordResetToken
		})
		.from(table.passwordResetToken)
		.innerJoin(table.user, eq(table.passwordResetToken.userId, table.user.id))
		.where(eq(table.passwordResetToken.id, tokenId));
	
	if (!result) {
		return null;
	}
	
	const { user, token: resetToken } = result;
	
	// Check if token is expired
	const tokenExpired = Date.now() >= resetToken.expiresAt.getTime();
	if (tokenExpired) {
		await dbInstance.delete(table.passwordResetToken).where(eq(table.passwordResetToken.id, resetToken.id));
		return null;
	}
	
	return { user, tokenId: resetToken.id };
}

export async function validateEmailVerificationToken(token: string, dbInstance = db) {
	const tokenId = encodeHexLowerCase(sha256(new TextEncoder().encode(token)));

	const [result] = await dbInstance
		.select({
			user: {
				id: table.user.id,
				email: table.user.email,
				username: table.user.username
			},
			token: table.emailVerificationToken
		})
		.from(table.emailVerificationToken)
		.innerJoin(table.user, eq(table.emailVerificationToken.userId, table.user.id))
		.where(eq(table.emailVerificationToken.id, tokenId));
	
	if (!result) {
		return null;
	}

	const { user, token: verificationToken } = result;

	// Check if token is expired or belongs to a previous email address
	const tokenExpired = Date.now() >= verificationToken.expiresAt.getTime();
	const emailMismatch = verificationToken.email.toLowerCase() !== user.email.toLowerCase();
	if (tokenExpired || emailMismatch) {
		await dbInstance
			.delete(table.emailVerificationToken)
			.where(eq(table.emailVerificationToken.id, verificationToken.id));
		return null;
	}

	return { user, tokenId: verificationToken.id };
}

export async function markEmailAsVerified(userId: string, dbInstance = db) {
	await dbInstance.update(table.user)
		.set({ 
			emailVerified: true,
			emailVerifiedAt: new Date().toISOString()
		})
		.where(eq(table.user.id, userId));
}

export async function invalidateEmailVerificationToken(tokenId: string, dbInstance = db) {
	await dbInstance.delete(table.emailVerificationToken).where(eq(table.emailVerificationToken.id, tokenId));
}

export async function invalidatePasswordResetToken(tokenId: string, dbInstance = db) {
	await dbInstance.delete(table.passwordResetToken).where(eq(table.passwordResetToken.id, tokenId));
}

export async function cleanupExpiredSessions(dbInstance = db): Promise<number> {
	const now = new Date();
	const result = await dbInstance
		.delete(table.session)
		.where(lt(table.session.expiresAt, now));
	return result.rowsAffected || 0;
}

export async function cleanupExpiredTokens(dbInstance = db): Promise<number> {
	const now = new Date();
	const result = await dbInstance
		.delete(table.passwordResetToken)
		.where(lt(table.passwordResetToken.expiresAt, now));
	return result.rowsAffected || 0;
}

export async function cleanupExpiredVerificationTokens(dbInstance = db): Promise<number> {
	const now = new Date();
	const result = await dbInstance
		.delete(table.emailVerificationToken)
		.where(lt(table.emailVerificationToken.expiresAt, now));
	return result.rowsAffected || 0;
}
