import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig } from 'vitest/config';
import baseConfig from './vite.config';

// Alias bare `svelte` to the client entry so jsdom `mount()` works without leaking into Node deps.
// See Developer Runbook, "Vitest bare svelte alias".
const svelteClientEntry = fileURLToPath(
	new URL('./node_modules/svelte/src/index-client.js', import.meta.url)
);

export default defineConfig((env) =>
	mergeConfig(
		typeof baseConfig === 'function' ? baseConfig(env) : baseConfig,
		defineConfig({
			resolve: {
				alias: [{ find: /^svelte$/, replacement: svelteClientEntry }]
			},
			test: {
				coverage: {
					provider: 'v8',
					reporter: ['text', 'html'],
					reportsDirectory: './.test-artifacts/coverage',
					include: ['src/lib/**/*.{ts,svelte}', 'src/routes/**/*.server.ts', 'src/routes/api/**/*.ts'],
					exclude: [
						'src/**/*.test.ts',
						'src/**/*.spec.ts',
						'src/tests/**',
						'src/lib/data/components/ui/**',
						'src/routes/**/+page.svelte',
						'src/routes/**/+layout.svelte'
					],
					// Baseline recorded 2026-12-20: 81.14 stmts / 78.37 branch /
					// 81.33 funcs / 81.14 lines. Floors are ratcheted upward so coverage
					// cannot regress while leaving modest headroom for new code.
					thresholds: {
						statements: 75,
						branches: 74,
						functions: 75,
						lines: 75
					}
				}
			}
		})
	)
);
