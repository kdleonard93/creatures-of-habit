import { describe, it, expect } from 'vitest';
import {
	validateNewPassword,
	passwordSchema,
	passwordByteLength,
	PASSWORD_MAX_BYTES
} from '$lib/shared/validation/password';

describe('password policy', () => {
	it('rejects passwords shorter than 8 characters', () => {
		expect(validateNewPassword('short')).toMatch(/at least 8/);
	});

	it('accepts a normal password', () => {
		expect(validateNewPassword('correct horse battery')).toBeNull();
	});

	it('accepts exactly 72 ASCII bytes and rejects 73', () => {
		expect(validateNewPassword('a'.repeat(PASSWORD_MAX_BYTES))).toBeNull();
		expect(validateNewPassword('a'.repeat(PASSWORD_MAX_BYTES + 1))).toMatch(/at most 72 bytes/);
	});

	it('measures the cap in UTF-8 bytes, not characters', () => {
		const emoji = '🔥'.repeat(19); // 19 chars, 76 bytes
		expect(emoji.length).toBeLessThan(72);
		expect(passwordByteLength(emoji)).toBe(76);
		expect(validateNewPassword(emoji)).toMatch(/at most 72 bytes/);
	});

	it('exposes the same rules as a zod schema', () => {
		expect(passwordSchema.safeParse('validpassword').success).toBe(true);
		const result = passwordSchema.safeParse('short');
		expect(result.success).toBe(false);
	});
});
