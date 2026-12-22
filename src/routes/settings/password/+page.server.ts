import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

/**
 * Legacy route consolidated into `/settings#password`. Preserves bookmarks
 * without maintaining a duplicate password-change UI or server action.
 */
export const load: PageServerLoad = async ({ locals }) => {
	const authSession = await locals.auth();
	if (!authSession?.user) {
		throw redirect(302, '/login');
	}
	throw redirect(302, '/settings#password');
};
