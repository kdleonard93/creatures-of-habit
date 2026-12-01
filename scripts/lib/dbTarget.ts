/**
 * Shared database target for maintenance scripts.
 *
 * Scripts target the LOCAL database by default, even when `.env` holds the
 * production Turso credentials. Production is only touched when the caller
 * passes `--remote` explicitly, so a stray `pnpm db:...` can never write to
 * prod by accident.
 *
 *   pnpm db:backup            -> local.db
 *   pnpm db:backup --remote   -> Turso (TURSO_DATABASE_URL + TURSO_AUTH_TOKEN)
 */
import 'dotenv/config';
import { createClient, type Client } from '@libsql/client';

export interface DbTarget {
	url: string;
	authToken?: string;
	remote: boolean;
}

export function resolveDbTarget(argv: string[] = process.argv): DbTarget {
	const remote = argv.includes('--remote');

	if (remote) {
		const url = process.env.TURSO_DATABASE_URL;
		const authToken = process.env.TURSO_AUTH_TOKEN;
		if (!url || !authToken) {
			console.error('--remote requires TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.');
			process.exit(1);
		}
		return { url, authToken, remote };
	}

	return { url: process.env.LOCAL_DATABASE_URL || 'file:local.db', remote };
}

/** Create a libSQL client for the resolved target and log where it points. */
export function createScriptClient(argv: string[] = process.argv): { client: Client; target: DbTarget } {
	const target = resolveDbTarget(argv);
	const label = target.remote ? `REMOTE (${new URL(target.url).host})` : target.url;
	console.log(`Target database: ${label}`);
	const client = createClient({ url: target.url, ...(target.authToken ? { authToken: target.authToken } : {}) });
	return { client, target };
}
