import '@testing-library/jest-dom';
import { vi } from 'vitest';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

// Isolate each Vitest worker onto its own throwaway SQLite file and blank live Turso keys.
// See Developer Runbook, "Why tests can never touch production".
const workerId = process.env.VITEST_WORKER_ID || String(process.pid);
const artifactDir = join(process.cwd(), '.test-artifacts');
mkdirSync(artifactDir, { recursive: true });
const testDbUrl = `file:${join(artifactDir, `db-${workerId}.db`)}`;

process.env.TURSO_DATABASE_URL = testDbUrl;
process.env.TURSO_AUTH_TOKEN = '';
process.env.DATABASE_URL = '';
process.env.LOCAL_DATABASE_URL = testDbUrl;
process.env.OPENROUTER_API_KEY = '';
process.env.AI_MODEL = '';
process.env.AI_BASE_URL = '';
process.env.AI_REASONING_EFFORT = '';

// Silence the expected log noise from handlers under test (validation errors,
// 429s, duplicate completions). Tests assert behavior, not console output. Set
// DEBUG_TESTS=1 to see the logs while debugging.
if (!process.env.DEBUG_TESTS) {
	vi.spyOn(console, 'error').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	vi.spyOn(console, 'info').mockImplementation(() => {});
	vi.spyOn(console, 'debug').mockImplementation(() => {});
	vi.spyOn(console, 'log').mockImplementation(() => {});
}

process.env.RESEND_API_KEY = 'test-api-key';

// Configure Svelte for testing
// This is needed for Svelte 5 compatibility
declare global {
  interface Window {
    svelte: { enabled: boolean };
  }
}

// Set svelte enabled flag for testing
window.svelte = { enabled: true };

// Mock browser environment for Svelte 5
global.window = window;
global.document = window.document;

// Mock requestAnimationFrame
global.requestAnimationFrame = vi.fn().mockImplementation((callback) => {
  setTimeout(callback, 0);
  return 0;
});

// Mock window.matchMedia
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation(query => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

// Mock localStorage for tests
const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    get length() {
      return Object.keys(store).length;
    },
    key: vi.fn((index: number) => Object.keys(store)[index] ?? null),
    getItem: vi.fn((key: string) => store[key] || null),
    setItem: vi.fn((key: string, value: string) => {
      store[key] = value.toString();
    }),
    removeItem: vi.fn((key: string) => {
      delete store[key];
    }),
    clear: vi.fn(() => {
      store = {};
    })
  };
})();

Object.defineProperty(window, 'localStorage', {
  value: localStorageMock
});
