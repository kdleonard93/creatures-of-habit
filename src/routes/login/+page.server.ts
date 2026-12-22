import { redirect, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { db } from '$lib/server/db';
import * as table from '$lib/server/db/schema';
import { verifyPassword } from '$lib/utils/password';
import { eq } from 'drizzle-orm';
import * as auth from '$lib/server/auth';
import { rateLimit, RateLimitPresets } from '$lib/server/rateLimit';

// Precomputed cost-10 bcrypt hash used when a username does not exist, so
// unknown-user requests take comparable time to wrong-password checks (A-7).
const DUMMY_PASSWORD_HASH =
    '$2b$10$CwTycUXWue0Thq9StjUM0uJ8l4pQ6J3V8kX9pM1vF3kN8dR2cW6eW';

export const load: PageServerLoad = async (event) => {
    if (event.locals.user) {
        return redirect(302, '/dashboard');
    }
    return {};
};

export const actions = {
    default: async (event) => {
        await rateLimit(event, RateLimitPresets.AUTH);

        const formData = await event.request.formData();
        const username = formData.get('username');
        const password = formData.get('password');

        // An uploaded file in a text field arrives as a File, not a string.
        if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
            return fail(400, { message: 'All fields are required' });
        }

        const existingUser = await db
            .select()
            .from(table.user)
            .where(eq(table.user.username, username))
            .limit(1)
            .then(rows => rows[0]);

        if (!existingUser) {
            await verifyPassword(DUMMY_PASSWORD_HASH, password);
            return fail(400, { message: 'Incorrect username or password' });
        }

        const validPassword = await verifyPassword(existingUser.passwordHash, password);
        
        if (!validPassword) {
            return fail(400, { message: 'Incorrect username or password' });
        }

        const sessionToken = auth.generateSessionToken();
        const session = await auth.createSession(sessionToken, existingUser.id);
        auth.setSessionTokenCookie(event, sessionToken, session.expiresAt);

        return redirect(302, '/dashboard');
    }
} satisfies Actions;