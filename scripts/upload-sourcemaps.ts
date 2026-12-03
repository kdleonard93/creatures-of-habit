#!/usr/bin/env tsx
/**
 * Uploads client source maps to PostHog, then deletes them (`pnpm build:release`).
 * Needs POSTHOG_CLI_API_KEY and POSTHOG_CLI_PROJECT_ID; skips without the key.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const CLI_VERSION = '0.20.2';
const CLIENT_DIR = 'build/client';

if (!process.env.POSTHOG_CLI_API_KEY) {
	console.log('Source map upload skipped: POSTHOG_CLI_API_KEY is not set.');
	process.exit(0);
}

if (!process.env.POSTHOG_CLI_PROJECT_ID) {
	console.error('POSTHOG_CLI_PROJECT_ID is required to upload source maps.');
	process.exit(1);
}

if (!existsSync(CLIENT_DIR)) {
	console.error(`${CLIENT_DIR} not found. Run \`vite build\` first.`);
	process.exit(1);
}

const release = process.env.VITE_APP_RELEASE || process.env.RAILWAY_GIT_COMMIT_SHA;
const host = process.env.POSTHOG_CLI_HOST || 'https://us.posthog.com';

const args = [
	'dlx',
	`@posthog/cli@${CLI_VERSION}`,
	'--host',
	host,
	'sourcemap',
	'process',
	'--directory',
	CLIENT_DIR,
	'--release-name',
	'creatures-of-habit',
	...(release ? ['--release-version', release] : []),
	'--delete-after'
];

console.log(`Uploading source maps from ${CLIENT_DIR}${release ? ` for release ${release}` : ''}...`);
const result = spawnSync('pnpm', args, { stdio: 'inherit' });

if (result.status !== 0) {
	// Don't block the deploy; errors still arrive, just minified.
	console.error('Source map upload failed; continuing the build without symbolicated stack traces.');
}
