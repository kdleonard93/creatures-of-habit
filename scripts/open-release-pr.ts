/**
 * Opens a `staging` -> `master` promotion PR with a generic release title,
 * version-bump notice, and auto-loaded commit list via GitHub CLI (`gh`).
 * Usage: `pnpm release:pr [-- --dry-run] [-- --bump patch|minor|major]`
 */
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export type BumpKind = 'patch' | 'minor' | 'major';

export function computeNextVersion(currentVersion: string, bump: BumpKind): string {
	const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(currentVersion.trim());
	if (!match) {
		throw new Error(`Invalid SemVer version "${currentVersion}". Expected X.Y.Z.`);
	}
	const major = Number(match[1]);
	const minor = Number(match[2]);
	const patch = Number(match[3]);

	if (bump === 'major') return `${major + 1}.0.0`;
	if (bump === 'minor') return `${major}.${minor + 1}.0`;
	return `${major}.${minor}.${patch + 1}`;
}

export function buildReleasePrTitle(targetVersion?: string): string {
	return targetVersion
		? `Release: promote staging to master (v${targetVersion})`
		: 'Release: promote staging to master';
}

export function buildReleasePrBody(params: {
	currentVersion: string;
	targetVersion?: string;
	commits: string[];
	migrationFiles: string[];
}): string {
	const { currentVersion, targetVersion, commits, migrationFiles } = params;
	const suggestedPatch = computeNextVersion(currentVersion, 'patch');
	const suggestedMinor = computeNextVersion(currentVersion, 'minor');

	const versionLines = targetVersion
		? [
				`- Current \`package.json\` version: \`${currentVersion}\``,
				`- Target release version: \`v${targetVersion}\` (bump \`package.json\` on \`staging\` before merging, then tag \`v${targetVersion}\` on \`master\` after merge)`
			]
		: [
				`- Current \`package.json\` version: \`${currentVersion}\``,
				`- Suggested next version: \`v${suggestedPatch}\` (patch) or \`v${suggestedMinor}\` (minor)`,
				'- Bump `"version"` in `package.json` on `staging` before merging, then tag the release on `master` after merge.'
			];

	const commitSection =
		commits.length > 0 ? commits.join('\n') : '- (No non-merge commits found between master and staging)';

	const migrationSection =
		migrationFiles.length > 0
			? migrationFiles.map((file) => `- \`${file}\``).join('\n')
			: '- None';

	const migrationChecklist =
		migrationFiles.length > 0
			? [
					'- [ ] Confirm this release only adds schema (no `DROP` or `RENAME`). If it removes or renames anything, split that cleanup into a separate release to run after the deploy.',
					'- [ ] Before merging, on an up-to-date local `staging` (same `migrations/` as this PR), run:',
					'  - [ ] `pnpm db:check-drift --remote` (preflight duplicate/schema check before writes)',
					'  - [ ] `pnpm db:backup --remote`',
					'  - [ ] `pnpm db:migrate:remote`',
					'  - [ ] `pnpm db:check-drift --remote` (confirm `No drift`)'
				]
			: ['- [ ] No remote DB migration required for this release'];

	return [
		'## Version Bump',
		'',
		...versionLines,
		'',
		'## Commits Included',
		'',
		commitSection,
		'',
		'## Migrations Included',
		'',
		migrationSection,
		'',
		'## Release Checklist',
		'',
		'- [ ] Verified on Railway `staging` (desktop + mobile)',
		'- [ ] CI checks green (`Check & Lint`, `Test`, `Build`)',
		...migrationChecklist,
		'- [ ] Merge using **Create a merge commit** (do not squash `staging` -> `master`)',
		'- [ ] Create matching GitHub Release tag on `master`'
	].join('\n');
}

function parseBumpArg(argv: string[]): BumpKind | undefined {
	const idx = argv.indexOf('--bump');
	if (idx === -1) return undefined;
	const value = argv[idx + 1];
	if (value === 'patch' || value === 'minor' || value === 'major') {
		return value;
	}
	throw new Error(`Invalid --bump value "${value ?? ''}". Expected patch, minor, or major.`);
}

function runGit(args: string[]): string {
	return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function main(): void {
	const argv = process.argv.slice(2);
	const dryRun = argv.includes('--dry-run');
	const bump = parseBumpArg(argv);

	// Explicit refspecs ensure both remote-tracking refs update even under narrow fetch configs.
	runGit([
		'fetch',
		'origin',
		'+refs/heads/master:refs/remotes/origin/master',
		'+refs/heads/staging:refs/remotes/origin/staging'
	]);

	// Read version from fetched origin/staging so target tag, commits, and migrations stay aligned.
	const pkg = JSON.parse(runGit(['show', 'origin/staging:package.json'])) as {
		version: string;
	};
	const currentVersion = pkg.version;
	const targetVersion = bump ? computeNextVersion(currentVersion, bump) : undefined;

	const rawCommits = runGit([
		'log',
		'origin/master..origin/staging',
		'--no-merges',
		'--pretty=format:- %h %s'
	]);
	const fallbackCommits = rawCommits
		? rawCommits
		: runGit(['log', 'origin/master..origin/staging', '--pretty=format:- %h %s']);

	const commits = fallbackCommits
		.split('\n')
		.map((line) => line.trim())
		.filter(Boolean);

	if (commits.length === 0) {
		console.log('No commits on origin/staging ahead of origin/master. Nothing to release.');
		return;
	}

	const rawMigrations = runGit([
		'diff',
		'--name-only',
		'origin/master..origin/staging',
		'--',
		'migrations/'
	]);
	const migrationFiles = rawMigrations
		.split('\n')
		.map((line) => line.trim())
		.filter((file) => file.endsWith('.sql'));

	const title = buildReleasePrTitle(targetVersion);
	const body = buildReleasePrBody({
		currentVersion,
		targetVersion,
		commits,
		migrationFiles
	});

	if (dryRun) {
		console.log(`Title: ${title}\n`);
		console.log(body);
		return;
	}

	const existingJson = execFileSync(
		'gh',
		['pr', 'list', '--base', 'master', '--head', 'staging', '--state', 'open', '--json', 'number,url'],
		{ encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
	).trim();
	const existing = JSON.parse(existingJson || '[]') as Array<{ number: number; url: string }>;
	if (existing.length > 0) {
		execFileSync(
			'gh',
			['pr', 'edit', String(existing[0].number), '--title', title, '--body', body],
			{ encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }
		);
		console.log(`Updated existing release PR: ${existing[0].url}`);
		return;
	}

	const prUrl = execFileSync(
		'gh',
		['pr', 'create', '--base', 'master', '--head', 'staging', '--title', title, '--body', body],
		{ encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }
	).trim();

	console.log(`Opened release PR: ${prUrl}`);
}

const isEntrypoint =
	Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
	try {
		main();
	} catch (error) {
		console.error(error instanceof Error ? error.message : String(error));
		process.exit(1);
	}
}
