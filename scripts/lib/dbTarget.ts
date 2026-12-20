// Scripts use the local database unless --staging or --remote is passed.
import 'dotenv/config';
import { createClient, type Client } from '@libsql/client';

export type DbTargetName = 'local' | 'staging' | 'remote';

export interface DbTarget {
	name: DbTargetName;
	url: string;
	authToken?: string;
	remote: boolean;
}

export function resolveDbTarget(argv: string[] = process.argv): DbTarget {
	const remote = argv.includes('--remote');
	const staging = argv.includes('--staging');

	if (remote && staging) {
		console.error('Pass either --staging or --remote, not both.');
		process.exit(1);
	}

	if (staging) {
		const url = process.env.TURSO_STAGING_URL;
		const authToken = process.env.TURSO_STAGING_TOKEN;
		if (!url || !authToken) {
			console.error('--staging requires TURSO_STAGING_URL and TURSO_STAGING_TOKEN.');
			process.exit(1);
		}
		return { name: 'staging', url, authToken, remote: true };
	}

	if (remote) {
		const url = process.env.TURSO_DATABASE_URL;
		const authToken = process.env.TURSO_AUTH_TOKEN;
		if (!url || !authToken) {
			console.error('--remote requires TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.');
			process.exit(1);
		}
		return { name: 'remote', url, authToken, remote: true };
	}

	return { name: 'local', url: process.env.LOCAL_DATABASE_URL || 'file:local.db', remote: false };
}

export function createScriptClient(argv: string[] = process.argv): { client: Client; target: DbTarget } {
	const target = resolveDbTarget(argv);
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
