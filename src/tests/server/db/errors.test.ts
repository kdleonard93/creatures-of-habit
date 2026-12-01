import { describe, it, expect } from 'vitest';
import { isUniqueConstraintError } from '$lib/server/db/errors';

describe('isUniqueConstraintError', () => {
	it('detects a bare libSQL unique violation', () => {
		expect(isUniqueConstraintError(new Error('SQLITE_CONSTRAINT: UNIQUE constraint failed: user.email'))).toBe(true);
	});

	it('detects a violation wrapped in a cause (drizzle 0.44+ DrizzleQueryError)', () => {
		const driverError = Object.assign(new Error('UNIQUE constraint failed: habit_completion.habit_id'), {
			code: 'SQLITE_CONSTRAINT_UNIQUE'
		});
		const wrapped = new Error('Failed query: insert into "habit_completion" ...', { cause: driverError });
		expect(isUniqueConstraintError(wrapped)).toBe(true);
	});

	it('detects a violation by code alone', () => {
		const wrapped = new Error('Failed query', {
			cause: Object.assign(new Error('constraint'), { code: 'SQLITE_CONSTRAINT_PRIMARYKEY' })
		});
		expect(isUniqueConstraintError(wrapped)).toBe(true);
	});

	it('ignores other errors, including foreign key violations', () => {
		expect(isUniqueConstraintError(new Error('Failed query', { cause: new Error('FOREIGN KEY constraint failed') }))).toBe(false);
		expect(isUniqueConstraintError(new Error('network down'))).toBe(false);
		expect(isUniqueConstraintError(null)).toBe(false);
		expect(isUniqueConstraintError('UNIQUE constraint failed')).toBe(false);
	});
});
