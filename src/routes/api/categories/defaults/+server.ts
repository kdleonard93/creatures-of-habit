import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { and, eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import * as schema from '$lib/server/db/schema';
import { rateLimit, RateLimitPresets, perUserKey } from '$lib/server/rateLimit';

const DEFAULT_CATEGORIES = [
  { name: 'Health', description: 'Physical and mental well-being habits' },
  { name: 'Productivity', description: 'Work and task management habits' },
  { name: 'Learning', description: 'Educational and skill development habits' },
  { name: 'Social', description: 'Relationships and communication habits' },
  { name: 'Creativity', description: 'Artistic and creative habits' },
  { name: 'Personal Growth', description: 'Self-improvement and development habits' }
] as const;

const categoryColumns = {
  id: schema.habitCategory.id,
  name: schema.habitCategory.name,
  description: schema.habitCategory.description
};

/**
 * Ensure the user has the default category set and return it.
 *
 * Idempotent: only defaults the user does not already have are inserted, so
 * repeated calls no longer create duplicate rows. See docs/audit-backlog.md S-4.
 */
export const POST: RequestHandler = async (event) => {
  const session = await event.locals.auth();

  if (!session?.user) {
    return json({ error: 'Unauthorized' }, { status: 401 });
  }

  await rateLimit(event, RateLimitPresets.API, perUserKey('categories'));

  const userId = session.user.id;
  const defaultsFor = and(
    eq(schema.habitCategory.userId, userId),
    eq(schema.habitCategory.isDefault, true)
  );

  const existing = await db.select(categoryColumns).from(schema.habitCategory).where(defaultsFor);
  const existingNames = new Set(existing.map((category) => category.name));
  const missing = DEFAULT_CATEGORIES.filter((category) => !existingNames.has(category.name));

  if (missing.length > 0) {
    await db.insert(schema.habitCategory).values(
      missing.map((category) => ({
        userId,
        name: category.name,
        description: category.description,
        isDefault: true
      }))
    );
  }

  const categories = await db.select(categoryColumns).from(schema.habitCategory).where(defaultsFor);
  return json({ categories });
};
