import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const auth = await locals.auth();
	if (auth?.user) {
		throw redirect(302, auth.user.emailVerified ? '/dashboard' : '/verify-email-pending');
	}
	return {};
};
