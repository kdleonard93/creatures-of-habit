import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { resolveDbTarget } from '../../../scripts/lib/dbTarget';

describe('scripts/lib/dbTarget resolveDbTarget', () => {
	beforeEach(() => {
		vi.stubEnv('DB_TARGET', '');
		vi.stubEnv('LOCAL_DATABASE_URL', 'file:test-local.db');
		vi.stubEnv('TURSO_DATABASE_URL', 'libsql://prod.turso.io');
		vi.stubEnv('TURSO_AUTH_TOKEN', 'prod-token');
		vi.stubEnv('TURSO_STAGING_URL', 'libsql://staging.turso.io');
		vi.stubEnv('TURSO_STAGING_TOKEN', 'staging-token');
	});

	afterEach(() => {
		vi.unstubAllEnvs();
		vi.restoreAllMocks();
	});

	it('defaults to the local database when no target flag or DB_TARGET is set', () => {
		const target = resolveDbTarget(['node', 'script.ts']);
		expect(target).toEqual({
			name: 'local',
			url: 'file:test-local.db',
			remote: false
		});
	});

	it('selects TURSO_STAGING_URL and TURSO_STAGING_TOKEN when --staging is passed', () => {
		const target = resolveDbTarget(['node', 'script.ts', '--staging']);
		expect(target).toEqual({
			name: 'staging',
			url: 'libsql://staging.turso.io',
			authToken: 'staging-token',
			remote: true
		});
	});

	it('honors DB_TARGET=staging when no CLI flag is passed', () => {
		vi.stubEnv('DB_TARGET', 'staging');
		const target = resolveDbTarget(['node', 'script.ts']);
		expect(target).toEqual({
			name: 'staging',
			url: 'libsql://staging.turso.io',
			authToken: 'staging-token',
			remote: true
		});
	});

	it('honors DB_TARGET=remote when no CLI flag is passed', () => {
		vi.stubEnv('DB_TARGET', 'remote');
		const target = resolveDbTarget(['node', 'script.ts']);
		expect(target).toEqual({
			name: 'remote',
			url: 'libsql://prod.turso.io',
			authToken: 'prod-token',
			remote: true
		});
	});

	it('selects TURSO_DATABASE_URL and TURSO_AUTH_TOKEN when --remote is passed', () => {
		const target = resolveDbTarget(['node', 'script.ts', '--remote']);
		expect(target).toEqual({
			name: 'remote',
			url: 'libsql://prod.turso.io',
			authToken: 'prod-token',
			remote: true
		});
	});

	it('exits with code 1 when both --staging and --remote are passed', () => {
		const exitSpy = vi.spyOn(process, 'exit').mockImplementation((code) => {
			throw new Error(`exit:${code}`);
		});

		expect(() => resolveDbTarget(['node', 'script.ts', '--staging', '--remote'])).toThrow('exit:1');
		expect(exitSpy).toHaveBeenCalledWith(1);
	});

	it('exits with code 1 when CLI flag conflicts with DB_TARGET', () => {
		vi.stubEnv('DB_TARGET', 'remote');
		const exitSpy = vi.spyOn(process, 'exit').mockImplementation((code) => {
			throw new Error(`exit:${code}`);
		});

		expect(() => resolveDbTarget(['node', 'script.ts', '--staging'])).toThrow('exit:1');
		expect(exitSpy).toHaveBeenCalledWith(1);
	});

	it('exits with code 1 when DB_TARGET is invalid', () => {
		vi.stubEnv('DB_TARGET', 'production');
		const exitSpy = vi.spyOn(process, 'exit').mockImplementation((code) => {
			throw new Error(`exit:${code}`);
		});

		expect(() => resolveDbTarget(['node', 'script.ts'])).toThrow('exit:1');
		expect(exitSpy).toHaveBeenCalledWith(1);
	});

	it('ignores DB_TARGET when allowEnvTarget is false unless a CLI flag is passed', () => {
		vi.stubEnv('DB_TARGET', 'remote');
		const localTarget = resolveDbTarget(['node', 'promote-admin.ts', 'admin@example.com'], {
			allowEnvTarget: false
		});
		expect(localTarget).toEqual({
			name: 'local',
			url: 'file:test-local.db',
			remote: false
		});

		const remoteTarget = resolveDbTarget(
			['node', 'promote-admin.ts', 'admin@example.com', '--remote'],
			{ allowEnvTarget: false }
		);
		expect(remoteTarget).toEqual({
			name: 'remote',
			url: 'libsql://prod.turso.io',
			authToken: 'prod-token',
			remote: true
		});
	});

	it('exits with code 1 when --staging credentials are missing', () => {
		vi.stubEnv('TURSO_STAGING_URL', '');
		vi.stubEnv('TURSO_STAGING_TOKEN', '');
		const exitSpy = vi.spyOn(process, 'exit').mockImplementation((code) => {
			throw new Error(`exit:${code}`);
		});

		expect(() => resolveDbTarget(['node', 'script.ts', '--staging'])).toThrow('exit:1');
		expect(exitSpy).toHaveBeenCalledWith(1);
	});
});
