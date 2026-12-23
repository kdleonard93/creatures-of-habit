/** Whether a nav link should show as current. Every character page counts as Character. */
export function isActiveLink(path: string, href: string): boolean {
	if (href === '/') return path === '/';
	const base = href === '/character/details' ? '/character' : href;
	return path === base || path.startsWith(`${base}/`);
}
