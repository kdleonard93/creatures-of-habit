import { describe, it, expect, beforeEach } from 'vitest';
import { get } from 'svelte/store';
import {
	theme,
	initTheme,
	setPalette,
	setMode,
	toggleMode,
	PALETTE_STORAGE_KEY,
	MODE_STORAGE_KEY,
	PALETTES,
	type ThemePalette
} from '$lib/client/theme';

describe('theme store', () => {
	beforeEach(() => {
		localStorage.clear();
		document.documentElement.className = '';
		delete document.documentElement.dataset.palette;
		initTheme();
	});

	it('defaults to guildhall dark when storage is empty', () => {
		expect(get(theme)).toEqual({ palette: 'guildhall', mode: 'dark' });
		expect(document.documentElement.dataset.palette).toBe('guildhall');
		expect(document.documentElement.classList.contains('dark')).toBe(true);
	});

	it('restores valid palette and mode from localStorage on init', () => {
		localStorage.setItem(PALETTE_STORAGE_KEY, 'vintage');
		localStorage.setItem(MODE_STORAGE_KEY, 'light');

		const state = initTheme();

		expect(state).toEqual({ palette: 'vintage', mode: 'light' });
		expect(document.documentElement.dataset.palette).toBe('vintage');
		expect(document.documentElement.classList.contains('dark')).toBe(false);
	});

	it('ignores unknown stored palettes and falls back to default', () => {
		localStorage.setItem(PALETTE_STORAGE_KEY, 'neon-garbage');
		localStorage.setItem(MODE_STORAGE_KEY, 'invalid-mode');

		const state = initTheme();

		expect(state).toEqual({ palette: 'guildhall', mode: 'dark' });
		expect(document.documentElement.dataset.palette).toBe('guildhall');
		expect(document.documentElement.classList.contains('dark')).toBe(true);
	});

	it('switches across all 4 supported palettes and persists to localStorage', () => {
		expect(PALETTES.map((p) => p.id)).toEqual(['guildhall', 'moss', 'vintage', 'imperial']);

		for (const option of PALETTES) {
			setPalette(option.id);
			expect(get(theme).palette).toBe(option.id);
			expect(document.documentElement.dataset.palette).toBe(option.id);
			expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBe(option.id);
		}
	});

	it('ignores invalid palette values passed to setPalette', () => {
		setPalette('moss');
		setPalette('not-a-palette' as ThemePalette);

		expect(get(theme).palette).toBe('moss');
		expect(document.documentElement.dataset.palette).toBe('moss');
	});

	it('toggles between dark and light mode and updates html.dark class', () => {
		setMode('dark');
		expect(document.documentElement.classList.contains('dark')).toBe(true);

		toggleMode();
		expect(get(theme).mode).toBe('light');
		expect(document.documentElement.classList.contains('dark')).toBe(false);
		expect(localStorage.getItem(MODE_STORAGE_KEY)).toBe('light');

		toggleMode();
		expect(get(theme).mode).toBe('dark');
		expect(document.documentElement.classList.contains('dark')).toBe(true);
		expect(localStorage.getItem(MODE_STORAGE_KEY)).toBe('dark');
	});
});
