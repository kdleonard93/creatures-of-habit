import { writable } from 'svelte/store';

export type ThemePalette = 'guildhall' | 'moss' | 'vintage' | 'imperial';
export type ThemeMode = 'dark' | 'light';

export interface PaletteOption {
	id: ThemePalette;
	name: string;
	tagline: string;
	swatches: {
		dark: [string, string, string];
		light: [string, string, string];
	};
}

export const PALETTES: readonly PaletteOption[] = [
	{
		id: 'guildhall',
		name: 'Guildhall',
		tagline: 'Obsidian & forged gold / warm parchment',
		swatches: {
			dark: ['#090b10', '#e5a94c', '#34d399'],
			light: ['#f6f3ec', '#b4690e', '#15803d']
		}
	},
	{
		id: 'moss',
		name: 'Verdant Moss',
		tagline: 'Matte charcoal & forest green / warm stone',
		swatches: {
			dark: ['#141416', '#479761', '#cebc81'],
			light: ['#f4f2ee', '#347a4c', '#b59e54']
		}
	},
	{
		id: 'vintage',
		name: 'Vintage Forge',
		tagline: 'Marine slate & vermillion / sunlit cream',
		swatches: {
			dark: ['#14272f', '#e64833', '#90aead'],
			light: ['#faf2e6', '#d9412d', '#244855']
		}
	},
	{
		id: 'imperial',
		name: 'Imperial Journal',
		tagline: 'Royal navy & ruby / blush linen',
		swatches: {
			dark: ['#0b192c', '#d6547d', '#edc7b7'],
			light: ['#f3ebe6', '#ac3b61', '#123c69']
		}
	}
] as const;

const VALID_PALETTES = new Set<string>(PALETTES.map((p) => p.id));
export const PALETTE_STORAGE_KEY = 'coh_palette';
export const MODE_STORAGE_KEY = 'coh_mode';

export interface ThemeState {
	palette: ThemePalette;
	mode: ThemeMode;
}

const DEFAULT_STATE: ThemeState = {
	palette: 'guildhall',
	mode: 'dark'
};

export const theme = writable<ThemeState>(DEFAULT_STATE);

function applyToDocument(state: ThemeState): void {
	if (typeof document === 'undefined') return;
	const root = document.documentElement;
	root.dataset.palette = state.palette;
	root.classList.toggle('dark', state.mode === 'dark');
}

export function initTheme(): ThemeState {
	if (typeof window === 'undefined') return DEFAULT_STATE;

	let palette: ThemePalette = DEFAULT_STATE.palette;
	let mode: ThemeMode = DEFAULT_STATE.mode;

	try {
		const storedPalette = localStorage.getItem(PALETTE_STORAGE_KEY);
		if (storedPalette && VALID_PALETTES.has(storedPalette)) {
			palette = storedPalette as ThemePalette;
		}
		const storedMode = localStorage.getItem(MODE_STORAGE_KEY);
		if (storedMode === 'light' || storedMode === 'dark') {
			mode = storedMode;
		}
	} catch {
		// Keep defaults if storage is unavailable.
	}

	const next: ThemeState = { palette, mode };
	theme.set(next);
	applyToDocument(next);
	return next;
}

export function setPalette(palette: ThemePalette): void {
	if (!VALID_PALETTES.has(palette)) return;
	theme.update((current) => {
		const next: ThemeState = { ...current, palette };
		applyToDocument(next);
		try {
			localStorage.setItem(PALETTE_STORAGE_KEY, palette);
		} catch {
			// Ignore storage quota / privacy-mode errors.
		}
		return next;
	});
}

export function setMode(mode: ThemeMode): void {
	theme.update((current) => {
		const next: ThemeState = { ...current, mode };
		applyToDocument(next);
		try {
			localStorage.setItem(MODE_STORAGE_KEY, mode);
		} catch {
			// Ignore storage errors.
		}
		return next;
	});
}

export function toggleMode(): void {
	theme.update((current) => {
		const mode: ThemeMode = current.mode === 'dark' ? 'light' : 'dark';
		const next: ThemeState = { ...current, mode };
		applyToDocument(next);
		try {
			localStorage.setItem(MODE_STORAGE_KEY, mode);
		} catch {
			// Ignore storage errors.
		}
		return next;
	});
}
