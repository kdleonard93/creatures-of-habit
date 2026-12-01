import { defineConfig } from 'drizzle-kit';
import 'dotenv/config';

/**
 * drizzle-kit targets the LOCAL database by default, even when `.env` holds
 * the production Turso credentials. Set DB_TARGET=remote to run against Turso
 * (the `db:*:remote` scripts do this), e.g. `pnpm db:migrate:remote`.
 */
const remote = process.env.DB_TARGET === 'remote';

const url = remote ? process.env.TURSO_DATABASE_URL : process.env.LOCAL_DATABASE_URL || 'file:local.db';
const authToken = remote ? process.env.TURSO_AUTH_TOKEN : undefined;

if (!url) throw new Error('DB_TARGET=remote requires TURSO_DATABASE_URL');
if (remote && !authToken) throw new Error('DB_TARGET=remote requires TURSO_AUTH_TOKEN');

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
