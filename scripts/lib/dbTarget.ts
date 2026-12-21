// Scripts use the local database unless --staging/--remote or DB_TARGET is set.
import 'dotenv/config';
import { createClient, type Client } from '@libsql/client';

export type DbTargetName = 'local' | 'staging' | 'remote';

export interface DbTarget {
	name: DbTargetName;
	url: string;
	authToken?: string;
	remote: boolean;
}

function parseEnvTarget(): DbTargetName | null {
	const raw = process.env.DB_TARGET?.trim();
	if (!raw) return null;
	if (raw === 'local' || raw === 'staging' || raw === 'remote') {
		return raw;
	}
	console.error(`Invalid DB_TARGET "${raw}". Expected "local", "staging", or "remote".`);
	process.exit(1);
}

export interface ResolveDbTargetOptions {
	/** When false, ignores DB_TARGET env var and requires an explicit CLI flag for remote/staging. */
	allowEnvTarget?: boolean;
}

export function resolveDbTarget(
	argv: string[] = process.argv,
	options: ResolveDbTargetOptions = {}
): DbTarget {
	const { allowEnvTarget = true } = options;
	const hasRemoteFlag = argv.includes('--remote');
	const hasStagingFlag = argv.includes('--staging');

	if (hasRemoteFlag && hasStagingFlag) {
		console.error('Pass either --staging or --remote, not both.');
		process.exit(1);
	}

	const cliTarget: DbTargetName | null = hasStagingFlag
		? 'staging'
		: hasRemoteFlag
			? 'remote'
			: null;
	const envTarget = allowEnvTarget ? parseEnvTarget() : null;

	if (cliTarget && envTarget && cliTarget !== envTarget) {
		console.error(
			`Conflicting database target: CLI flag "--${cliTarget}" disagrees with DB_TARGET="${envTarget}".`
		);
		process.exit(1);
	}

	const selected: DbTargetName = cliTarget ?? envTarget ?? 'local';

	if (selected === 'staging') {
		const url = process.env.TURSO_STAGING_URL;
		const authToken = process.env.TURSO_STAGING_TOKEN;
		if (!url || !authToken) {
			console.error('--staging / DB_TARGET=staging requires TURSO_STAGING_URL and TURSO_STAGING_TOKEN.');
			process.exit(1);
		}
		return { name: 'staging', url, authToken, remote: true };
	}

	if (selected === 'remote') {
		const url = process.env.TURSO_DATABASE_URL;
		const authToken = process.env.TURSO_AUTH_TOKEN;
		if (!url || !authToken) {
			console.error('--remote / DB_TARGET=remote requires TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.');
			process.exit(1);
		}
		return { name: 'remote', url, authToken, remote: true };
	}

	return { name: 'local', url: process.env.LOCAL_DATABASE_URL || 'file:local.db', remote: false };
}

export function createScriptClient(
	argv: string[] = process.argv,
	options: ResolveDbTargetOptions = {}
): { client: Client; target: DbTarget } {
	const target = resolveDbTarget(argv, options);
	const label =
		target.name === 'staging'
			? `STAGING (${new URL(target.url).host})`
			: target.name === 'remote'
				? `REMOTE (${new URL(target.url).host})`
				: target.url;
	console.log(`Target database: ${label}`);
	const client = createClient({ url: target.url, ...(target.authToken ? { authToken: target.authToken } : {}) });
	return { client, target };
}
