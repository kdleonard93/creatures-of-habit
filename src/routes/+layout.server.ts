import { eq } from 'drizzle-orm';
import type { LayoutServerLoad } from './$types';
import { db } from '$lib/server/db';
import { creature } from '$lib/server/db/schema';

export const load: LayoutServerLoad = async ({ locals }) => {
	const auth = await locals.auth();

	if (!auth?.user) {
		return { user: null, creatureGold: 0 };
	}

	// Unverified users cannot reach the pages that show gold; skip the DB read.
	if (!auth.user.emailVerified) {
		return { user: auth.user, creatureGold: 0 };
	}

	const [creatureRow] = await db
		.select({ gold: creature.gold })
		.from(creature)
		.where(eq(creature.userId, auth.user.id))
		.limit(1);

	return { user: auth.user, creatureGold: creatureRow?.gold ?? 0 };
};
