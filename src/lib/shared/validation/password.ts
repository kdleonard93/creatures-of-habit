import { z } from 'zod';

/**
 * Password policy shared by registration, password reset, and both
 * settings password-change flows.
 *
 * bcrypt silently ignores everything past 72 bytes, so the cap is measured in
 * UTF-8 bytes, not characters: a 40-character password of emoji is already
 * over the limit.
 */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_BYTES = 72;

const encoder = new TextEncoder();

export function passwordByteLength(password: string): number {
	return encoder.encode(password).length;
}

/** Returns a user-facing error message, or null when the password is acceptable. */
export function validateNewPassword(password: string): string | null {
	if (password.length < PASSWORD_MIN_LENGTH) {
		return `Password must be at least ${PASSWORD_MIN_LENGTH} characters long`;
	}
	if (passwordByteLength(password) > PASSWORD_MAX_BYTES) {
		return `Password must be at most ${PASSWORD_MAX_BYTES} bytes (shorter if it uses emoji or accented characters)`;
	}
	return null;
}

export const passwordSchema = z.string().superRefine((value, ctx) => {
	const message = validateNewPassword(value);
	if (message) {
		ctx.addIssue({ code: z.ZodIssueCode.custom, message });
	}
});
