import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getBossOverview } from '$lib/server/services/bossService';

export const load: PageServerLoad = async ({ locals }) => {
	const session = await locals.auth();

	if (!session?.user) {
		throw redirect(302, '/login');
	}

	const timeZone = session.user.timezone ?? 'UTC';
	const boss = await getBossOverview(session.user.id, { timeZone, settle: false });

	return {
		userTimezone: session.user.timezone ?? null,
		boss
	};
};
