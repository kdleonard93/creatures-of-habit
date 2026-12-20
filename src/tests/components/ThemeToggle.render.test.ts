import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import ThemeToggle from '$lib/components/ThemeToggle.svelte';
import { initTheme } from '$lib/client/theme';

describe('ThemeToggle (rendered)', () => {
	beforeEach(() => {
		localStorage.clear();
		initTheme();
	});

	it('restores focus to the palette trigger when closed with Escape or selecting a palette', async () => {
		render(ThemeToggle);
		const trigger = screen.getByRole('button', { name: 'Choose color theme' });

		// Open menu and close via Escape
		await fireEvent.click(trigger);
		expect(screen.getByRole('menu', { name: 'Color palettes' })).toBeInTheDocument();

		const mossItem = screen.getByRole('menuitemradio', { name: /Verdant Moss/ });
		mossItem.focus();
		expect(document.activeElement).toBe(mossItem);

		await fireEvent.keyDown(window, { key: 'Escape' });
		await waitFor(() => {
			expect(screen.queryByRole('menu')).not.toBeInTheDocument();
			expect(document.activeElement).toBe(trigger);
		});

		// Re-open menu and select a palette
		await fireEvent.click(trigger);
		const vintageItem = screen.getByRole('menuitemradio', { name: /Vintage Forge/ });
		vintageItem.focus();
		await fireEvent.click(vintageItem);

		await waitFor(() => {
			expect(screen.queryByRole('menu')).not.toBeInTheDocument();
			expect(document.activeElement).toBe(trigger);
		});
	});

	it('preserves outside click focus instead of forcing focus back to the trigger', async () => {
		const outside = document.createElement('button');
		outside.textContent = 'Outside Control';
		document.body.appendChild(outside);

		render(ThemeToggle);
		const trigger = screen.getByRole('button', { name: 'Choose color theme' });

		await fireEvent.click(trigger);
		expect(screen.getByRole('menu')).toBeInTheDocument();

		outside.focus();
		await fireEvent.click(outside);

		await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
		expect(document.activeElement).toBe(outside);
		outside.remove();
	});
});
