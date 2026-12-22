import { describe, it, expect } from 'vitest';
import {
	computeNextVersion,
	buildReleasePrTitle,
	buildReleasePrBody
} from '../../../scripts/open-release-pr';

describe('scripts/open-release-pr helpers', () => {
	it('computes next SemVer patch, minor, and major versions', () => {
		expect(computeNextVersion('0.1.2', 'patch')).toBe('0.1.3');
		expect(computeNextVersion('0.1.2', 'minor')).toBe('0.2.0');
		expect(computeNextVersion('0.1.2', 'major')).toBe('1.0.0');
	});

	it('rejects non-SemVer version strings', () => {
		expect(() => computeNextVersion('v0.1', 'patch')).toThrow(/Invalid SemVer/);
	});

	it('builds a generic release PR title with optional target version', () => {
		expect(buildReleasePrTitle()).toBe('Release: promote staging to master');
		expect(buildReleasePrTitle('0.1.0')).toBe('Release: promote staging to master (v0.1.0)');
	});

	it('builds a release PR body with version bump notice, commits, and migration checklist', () => {
		const body = buildReleasePrBody({
			currentVersion: '0.0.1',
			targetVersion: '0.1.0',
			commits: ['- abc1234 Fix email layout', '- def5678 Add staging db target'],
			migrationFiles: ['migrations/0005_rest_mode.sql']
		});

		expect(body).toContain('## Version Bump');
		expect(body).toContain('`0.0.1`');
		expect(body).toContain('`v0.1.0`');
		expect(body).toContain('## Commits Included');
		expect(body).toContain('- abc1234 Fix email layout');
		expect(body).toContain('- def5678 Add staging db target');
		expect(body).toContain('`migrations/0005_rest_mode.sql`');
		const beforeMergeIdx = body.indexOf('Before merging');
		const preflightIdx = body.indexOf('pnpm db:check-drift --remote');
		const backupIdx = body.indexOf('pnpm db:backup --remote');
		const migrateIdx = body.indexOf('pnpm db:migrate:remote');
		const postCheckIdx = body.lastIndexOf('pnpm db:check-drift --remote');
		const mergeIdx = body.indexOf('Create a merge commit');
		expect(beforeMergeIdx).toBeGreaterThan(-1);
		expect(beforeMergeIdx).toBeLessThan(preflightIdx);
		expect(preflightIdx).toBeLessThan(backupIdx);
		expect(backupIdx).toBeLessThan(migrateIdx);
		expect(migrateIdx).toBeLessThan(postCheckIdx);
		expect(postCheckIdx).toBeLessThan(mergeIdx);
		expect(body).not.toContain('Pull the merged release locally');
		expect(body).toContain('only adds schema');
		expect(body).toContain('separate release');
		expect(body).not.toContain('skip the steps above');
		expect(body).toContain('Create a merge commit');
	});

	it('omits remote migration steps when no SQL migration files changed', () => {
		const body = buildReleasePrBody({
			currentVersion: '0.1.0',
			commits: ['- 1112223 Fix habit reminder delivery'],
			migrationFiles: []
		});

		expect(body).toContain('`v0.1.1` (patch)');
		expect(body).toContain('`v0.2.0` (minor)');
		expect(body).toContain('No remote DB migration required');
		expect(body).not.toContain('pnpm db:migrate:remote');
	});
});
