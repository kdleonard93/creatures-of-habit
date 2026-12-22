#!/usr/bin/env tsx
/**
 * Uploads client source maps to PostHog, then deletes them (`pnpm build:release`).
 * Needs POSTHOG_CLI_API_KEY and POSTHOG_CLI_PROJECT_ID; skips without the key.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const CLI_VERSION = '0.20.2';
const CLIENT_DIR = 'build/client';

function removeSourceMaps(dir: string): number {
	if (!existsSync(dir)) return 0;
	let removed = 0;
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const fullPath = join(dir, entry.name);
		if (entry.isDirectory()) {
			removed += removeSourceMaps(fullPath);
		} else if (entry.name.endsWith('.map')) {
			rmSync(fullPath, { force: true });
			removed += 1;
		}
	}
	return removed;
}

if (!process.env.POSTHOG_CLI_API_KEY) {
	console.log('Source map upload skipped: POSTHOG_CLI_API_KEY is not set.');
	process.exit(0);
}

if (!process.env.POSTHOG_CLI_PROJECT_ID) {
	// Ensure hidden source maps emitted by vite build are never left publicly served.
	const removed = removeSourceMaps(CLIENT_DIR);
	if (removed > 0) {
		console.log(`Removed ${removed} source map file(s) from ${CLIENT_DIR}.`);
	}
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
let result: ReturnType<typeof spawnSync>;
try {
	result = spawnSync('pnpm', args, { stdio: 'inherit' });
} finally {
	// Guarantee no .map files remain publicly served even if upload fails.
	const leftover = removeSourceMaps(CLIENT_DIR);
	if (leftover > 0) {
		console.log(`Cleaned up ${leftover} leftover source map file(s) from ${CLIENT_DIR}.`);
	}
}

if (result.status !== 0) {
	// Don't block the deploy; errors still arrive, just minified.
	console.error('Source map upload failed; continuing the build without symbolicated stack traces.');
}
