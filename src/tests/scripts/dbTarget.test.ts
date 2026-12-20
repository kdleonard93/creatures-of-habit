import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { resolveDbTarget } from '../../../scripts/lib/dbTarget';

describe('scripts/lib/dbTarget resolveDbTarget', () => {
	beforeEach(() => {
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

	it('defaults to the local database when no target flag is passed', () => {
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
