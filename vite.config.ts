import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import { sveltekit } from '@sveltejs/kit/vite';

export default defineConfig(({ mode }) => {
	const env = loadEnv(mode, process.cwd(), '');
	const release = process.env.VITE_APP_RELEASE || process.env.RAILWAY_GIT_COMMIT_SHA || '';
	const appEnv = process.env.VITE_APP_ENV || env.VITE_APP_ENV || process.env.APP_ENV || env.APP_ENV || '';

	// Source maps only when uploading to PostHog; the upload deletes them.
	const uploadSourceMaps = Boolean(process.env.POSTHOG_CLI_API_KEY);

	return {
		plugins: [sveltekit()],
		define: {
			'import.meta.env.VITE_APP_RELEASE': JSON.stringify(release),
			'import.meta.env.VITE_APP_ENV': JSON.stringify(appEnv)
		},
		build: {
			sourcemap: uploadSourceMaps ? 'hidden' : false
		},
		server: {
			port: 5175,
			strictPort: true
		},
		test: {
			globals: true,
			environment: 'jsdom',
			include: ['src/**/*.{test,spec}.{js,ts}'],
			setupFiles: ['./src/tests/setup.ts'],
			env: {
				RESEND_API_KEY: 'test-api-key',
				// Block live Turso credentials during tests (dotenv will not override defined keys).
				// See Developer Runbook, "Why tests can never touch production".
				TURSO_DATABASE_URL: 'file:./local-test.db',
				TURSO_AUTH_TOKEN: '',
				DATABASE_URL: '',
				LOCAL_DATABASE_URL: 'file:./local-test.db',
				TRUST_PROXY: 'false',
				OPENROUTER_API_KEY: '',
				AI_MODEL: '',
				AI_BASE_URL: '',
				AI_REASONING_EFFORT: ''
			},
			server: {
				deps: {
					inline: [/bits-ui/, /@lucide\/svelte/]
				}
			}
		}
	};
});
