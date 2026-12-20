import { defineConfig } from 'drizzle-kit';
import 'dotenv/config';

// Local database by default. DB_TARGET=staging or DB_TARGET=remote targets Turso.
const target = process.env.DB_TARGET || 'local';

if (target !== 'local' && target !== 'staging' && target !== 'remote') {
	throw new Error(`Invalid DB_TARGET "${target}". Expected "local", "staging", or "remote".`);
}

let url: string | undefined;
let authToken: string | undefined;

if (target === 'staging') {
	url = process.env.TURSO_STAGING_URL;
	authToken = process.env.TURSO_STAGING_TOKEN;
	if (!url || !authToken) {
		throw new Error('DB_TARGET=staging requires TURSO_STAGING_URL and TURSO_STAGING_TOKEN');
	}
} else if (target === 'remote') {
	url = process.env.TURSO_DATABASE_URL;
	authToken = process.env.TURSO_AUTH_TOKEN;
	if (!url || !authToken) {
		throw new Error('DB_TARGET=remote requires TURSO_DATABASE_URL and TURSO_AUTH_TOKEN');
	}
} else {
	url = process.env.LOCAL_DATABASE_URL || 'file:local.db';
}

export default defineConfig({
	schema: './src/lib/server/db/schema.ts',
	dbCredentials: {
		url,
		...(authToken ? { authToken } : {})
	},
	verbose: true,
	strict: true,
	out: './migrations',
	dialect: 'turso'
});
