import type { PageServerLoad } from './$types';
import { db } from '$lib/server/db';
import { userWaitlist } from '$lib/server/db/schema';
import { count } from 'drizzle-orm'

export const load: PageServerLoad = async ({ url }) => {

    const waitlistCount = await db.select({count: count()}).from(userWaitlist);

    const alreadySignedUp = url.searchParams.get('alreadySignedUp') === 'true';
    const potentialHeroes = {
        usersJoined: waitlistCount[0]?.count ?? 0,
        launchDate: 'Q1 2026',
        treasureChestsFound: 0,
    };

    return {
        potentialHeroes,
        alreadySignedUp,
    };
};
