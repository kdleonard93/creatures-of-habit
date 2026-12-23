import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createTestDb, type TestDb } from '../../db/test-db';
import { seedUser } from '../../db/fixtures';
import { emailVerificationToken, passwordResetToken, session } from '$lib/server/db/schema';
import { runAuthCleanup } from '$lib/server/tasks/authCleanup';

describe('runAuthCleanup (real DB)', () => {
	let testDb: TestDb;

	beforeEach(async () => {
		testDb = await createTestDb();
		await testDb.reset();
	});

	afterEach(() => {
		testDb.close();
	});

	it('deletes expired sessions, password reset tokens, and email verification tokens while preserving active ones', async () => {
		const user = await seedUser(testDb.db);
		const past = new Date(Date.now() - 60 * 60 * 1000);
		const future = new Date(Date.now() + 60 * 60 * 1000);

		await testDb.db.insert(session).values([
			{ id: 'sess-expired-1', userId: user.id, expiresAt: past },
			{ id: 'sess-expired-2', userId: user.id, expiresAt: past },
			{ id: 'sess-active', userId: user.id, expiresAt: future }
		]);

		await testDb.db.insert(passwordResetToken).values([
			{ id: 'reset-expired', userId: user.id, expiresAt: past },
			{ id: 'reset-active', userId: user.id, expiresAt: future }
		]);

		await testDb.db.insert(emailVerificationToken).values([
			{ id: 'verify-expired', userId: user.id, email: user.email, expiresAt: past },
			{ id: 'verify-active', userId: user.id, email: user.email, expiresAt: future }
		]);

		const summary = await runAuthCleanup();
		expect(summary).toEqual({
			expiredSessions: 2,
			expiredPasswordResetTokens: 1,
			expiredEmailVerificationTokens: 1
		});

		const remainingSessions = await testDb.db.select().from(session);
		const remainingResets = await testDb.db.select().from(passwordResetToken);
		const remainingVerifications = await testDb.db.select().from(emailVerificationToken);

		expect(remainingSessions.map((row) => row.id)).toEqual(['sess-active']);
		expect(remainingResets.map((row) => row.id)).toEqual(['reset-active']);
		expect(remainingVerifications.map((row) => row.id)).toEqual(['verify-active']);
	});

	it('returns zeros when no expired auth records exist', async () => {
		const summary = await runAuthCleanup();
		expect(summary).toEqual({
			expiredSessions: 0,
			expiredPasswordResetTokens: 0,
			expiredEmailVerificationTokens: 0
		});
	});
});

describe('initializeScheduler ENABLE_SCHEDULER opt-out', () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it('keeps a single scheduler and task list across module reloads', async () => {
		vi.resetModules();
		const first = await import('$lib/server/tasks/scheduler');
		vi.resetModules();
		const second = await import('$lib/server/tasks/scheduler');
		try {
			expect(second.taskScheduler).toBe(first.taskScheduler);
			const tasks = (second.taskScheduler as unknown as { tasks: Array<{ name: string }> }).tasks;
			expect(tasks.map((task) => task.name)).toEqual([
				'auth-cleanup',
				'habit-nudges',
				'habit-reminders'
			]);
		} finally {
			second.taskScheduler.stop();
		}
	});

	it('does not start when ENABLE_SCHEDULER is false even under NODE_ENV=production', async () => {
		vi.stubEnv('VITEST', '');
		vi.stubEnv('NODE_ENV', 'production');
		vi.stubEnv('ENABLE_SCHEDULER', 'false');

		vi.resetModules();
		const { initializeScheduler, taskScheduler } = await import('$lib/server/tasks/scheduler');
		const startSpy = vi.spyOn(taskScheduler, 'start');

		try {
			initializeScheduler();
			expect(startSpy).not.toHaveBeenCalled();
		} finally {
			taskScheduler.stop();
			startSpy.mockRestore();
		}
	});
});
