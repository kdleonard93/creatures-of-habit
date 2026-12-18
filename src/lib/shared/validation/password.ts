import { z } from 'zod';

// bcrypt ignores input past 72 bytes, so the cap is in UTF-8 bytes, not characters.
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_BYTES = 72;

const encoder = new TextEncoder();

export function passwordByteLength(password: string): number {
	return encoder.encode(password).length;
}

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
