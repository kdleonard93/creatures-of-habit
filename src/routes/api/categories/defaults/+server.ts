import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { and, eq, inArray, or } from 'drizzle-orm';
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

const DEFAULT_CATEGORY_NAMES = DEFAULT_CATEGORIES.map((category) => category.name);

const categoryColumns = {
  id: schema.habitCategory.id,
  name: schema.habitCategory.name,
  description: schema.habitCategory.description
};

// Idempotent: inserts only the defaults the user does not already have by name.
export const POST: RequestHandler = async (event) => {
  const session = await event.locals.auth();

  if (!session?.user) {
    return json({ error: 'Unauthorized' }, { status: 401 });
  }

  await rateLimit(event, RateLimitPresets.API, perUserKey('categories'));

  const userId = session.user.id;
  const existing = await db
    .select({ name: schema.habitCategory.name })
    .from(schema.habitCategory)
    .where(eq(schema.habitCategory.userId, userId));

  const existingNames = new Set(existing.map((category) => category.name));
  const missing = DEFAULT_CATEGORIES.filter((category) => !existingNames.has(category.name));

  if (missing.length > 0) {
    await db
      .insert(schema.habitCategory)
      .values(
        missing.map((category) => ({
          userId,
          name: category.name,
          description: category.description,
          isDefault: true
        }))
      )
      // Untargeted ON CONFLICT DO NOTHING works both before and after migration 0004
      // (SQLite rejects a targeted ON CONFLICT clause when the unique index does not exist yet).
      .onConflictDoNothing();
  }

  const categories = await db
    .select(categoryColumns)
    .from(schema.habitCategory)
    .where(
      and(
        eq(schema.habitCategory.userId, userId),
        or(
          eq(schema.habitCategory.isDefault, true),
          inArray(schema.habitCategory.name, DEFAULT_CATEGORY_NAMES)
        )
      )
    );
  return json({ categories });
};
