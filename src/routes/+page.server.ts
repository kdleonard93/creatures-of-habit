import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { captureServerEvent } from '$lib/server/observability';

export const load: PageServerLoad = async ({ locals }) => {
    const session = await locals.auth();

    if (session?.user) {
        throw redirect(302, '/dashboard');
    }

    captureServerEvent('home_page_view', { authenticated: false });

    return {
        redirectTo: '/waitlist'
    };
};
