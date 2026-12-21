import { json } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import * as schema from '$lib/server/db/schema';
import { eq, sql } from 'drizzle-orm';
import { rateLimit, RateLimitPresets } from '$lib/server/rateLimit';
import { captureServerException } from '$lib/server/observability';
import { logger } from '$lib/utils/logger';

function isValidEmail(email: string): boolean {
	const emailRegex =
		/^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
	return email.length <= 255 && emailRegex.test(email);
}

function isValidUsername(username: string): boolean {
	return /^[a-zA-Z0-9_-]{3,30}$/.test(username);
}

function isValidCreatureName(name: string): boolean {
	return /^[a-zA-Z0-9 '.,-]{2,50}$/.test(name);
}

function sanitizeInput(input: string): string {
	return input.trim().replace(/[<>]/g, '');
}

async function isTaken(type: 'email' | 'username' | 'creature_name', value: string): Promise<boolean> {
	if (type === 'email') {
		const [row] = await db
			.select({ count: sql<number>`count(*)` })
			.from(schema.user)
			.where(eq(schema.user.email, value.toLowerCase()));
		return Number(row?.count ?? 0) > 0;
	}
	if (type === 'username') {
		const [row] = await db
			.select({ count: sql<number>`count(*)` })
			.from(schema.user)
			.where(eq(schema.user.username, value));
		return Number(row?.count ?? 0) > 0;
	}
	const [row] = await db
		.select({ count: sql<number>`count(*)` })
		.from(schema.creature)
		.where(eq(schema.creature.name, value));
	return Number(row?.count ?? 0) > 0;
}

export const GET = async (event: RequestEvent) => {
	await rateLimit(event, RateLimitPresets.VALIDATE);

	try {
		const type = event.url.searchParams.get('type');
		const rawValue = event.url.searchParams.get('value');

		if (!type || !rawValue) {
			return json(
				{
					available: false,
					error: 'Both type and value parameters are required'
				},
				{ status: 400 }
			);
		}

		const value = sanitizeInput(rawValue);

		let isValid = false;
		if (type === 'email') {
			isValid = isValidEmail(value);
		} else if (type === 'username') {
			isValid = isValidUsername(value);
		} else if (type === 'creature_name') {
			isValid = isValidCreatureName(value);
		} else {
			return json(
				{
					available: false,
					error: 'Invalid validation type'
				},
				{ status: 400 }
			);
		}

		if (!isValid) {
			return json(
				{
					available: false,
					error: `Invalid ${type} format`
				},
				{ status: 400 }
			);
		}

		const taken = await isTaken(type, value);
		return json({ available: !taken });
	} catch (error) {
		logger.error('Validation error', {
			error: error instanceof Error ? error.message : String(error)
		});
		captureServerException(error, { operation: 'validate' });

		return json(
			{
				available: false,
				error: 'An unexpected error occurred during validation.'
			},
			{ status: 500 }
		);
	}
};
