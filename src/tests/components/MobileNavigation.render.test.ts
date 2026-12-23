import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { writable } from 'svelte/store';

const mocks = vi.hoisted(() => ({ page: null as unknown }));
vi.mock('$app/stores', () => ({
	get page() {
		return mocks.page;
	}
}));
vi.mock('$app/forms', () => ({ enhance: () => ({ destroy: () => {} }) }));

import Layout from '../../routes/+layout.svelte';
import MobileTabBar from '$lib/components/MobileTabBar.svelte';
import { focusMode } from '$lib/client/focusMode';
import { isActiveLink } from '$lib/utils/navigation';

function renderLayout(emailVerified: boolean | null) {
	const user =
		emailVerified === null ? null : { id: 'u1', username: 'kyle', emailVerified, timezone: 'UTC' };
	mocks.page = writable({ url: new URL('http://localhost/quests'), data: { user, creatureGold: 0 } });
	return render(Layout, { props: { data: { user, creatureGold: 0 } as never } });
}

describe('mobile navigation', () => {
	const originalFetch = globalThis.fetch;
	beforeEach(() => {
		globalThis.fetch = vi.fn(async () => Response.json([])) as unknown as typeof fetch;
		// jsdom has no Web Animations, which the sheet's transition needs.
		Element.prototype.animate = vi.fn(() => ({ cancel: vi.fn(), finished: Promise.resolve() })) as never;
	});
	afterEach(() => {
		globalThis.fetch = originalFetch;
		focusMode.set(false);
		vi.unstubAllEnvs();
	});

	it('marks one tab as current, counting the shop as Character', () => {
		render(MobileTabBar, { props: { path: '/character/shop' } });
		const nav = screen.getByRole('navigation', { name: 'Mobile' });
		expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
		expect(within(nav).getByRole('link', { name: 'Character' })).toHaveAttribute(
			'aria-current',
			'page'
		);
		expect(isActiveLink('/habitsmith', '/habits')).toBe(false);
	});

	it('opens More with the links that left the header and footer, and closes on a choice', async () => {
		render(MobileTabBar, { props: { path: '/dashboard' } });
		await fireEvent.click(screen.getByRole('button', { name: 'More' }));
		const sheet = within(await screen.findByRole('dialog'));
		for (const [name, href] of [
			['Shop', '/character/shop'],
			['Settings', '/settings'],
			['Contact', '/contact'],
			['Terms', '/terms'],
			['Privacy', '/privacy']
		]) {
			expect(sheet.getByRole('link', { name })).toHaveAttribute('href', href);
		}
		expect(sheet.getByRole('button', { name: 'Logout' }).closest('form')).toHaveAttribute(
			'action',
			'/logout'
		);
		const settings = sheet.getByRole('link', { name: 'Settings' });
		settings.addEventListener('click', (event) => event.preventDefault());
		await fireEvent.click(settings);
		await waitFor(() =>
			expect(screen.getByRole('button', { name: 'More' })).toHaveAttribute('aria-expanded', 'false')
		);
	});

	it('gives verified players the tab bar, and hides it during a quest', async () => {
		renderLayout(true);
		expect(screen.getByRole('navigation', { name: 'Mobile' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Toggle menu' }).parentElement).toHaveClass('hidden');
		focusMode.set(true);
		await waitFor(() => expect(screen.queryByRole('navigation', { name: 'Mobile' })).toBeNull());
	});

	it('keeps the developer toolbar off unless VITE_DEV_TOOLBAR is true', async () => {
		vi.stubEnv('VITE_DEV_TOOLBAR', '');
		const { unmount } = renderLayout(true);
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(screen.queryByTestId('dev-debug-toolbar')).toBeNull();
		unmount();

		vi.stubEnv('VITE_DEV_TOOLBAR', 'true');
		renderLayout(true);
		expect(await screen.findByTestId('dev-debug-toolbar')).toBeInTheDocument();
	});

	it.each([null, false])('keeps the hamburger when verified is %s', (verified) => {
		renderLayout(verified);
		expect(screen.queryByRole('navigation', { name: 'Mobile' })).toBeNull();
		expect(screen.getByRole('button', { name: 'Toggle menu' }).parentElement).not.toHaveClass(
			'hidden'
		);
	});
});
