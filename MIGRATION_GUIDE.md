# Database Migration Guide

Current workflow for schema changes on Creatures of Habit. The old one-time "un-archive habits with completion history" migration and its `db:migrate:unarchive*` scripts have been removed. The migration chain was later squashed into a single verified baseline.

## Safety rules

- `drizzle.config.ts` and every script in `scripts/` target the **local** database by default, even when `.env` contains Turso credentials. Production requires an explicit remote flag or `DB_TARGET=remote`.
- Never run `drizzle-kit push` against production. Use forward migrations and review the SQL.
- Never edit an applied migration file. Add a new one.
- Back up before applying a migration to production.
- Deploys do not run migrations. Apply migrations manually after a backup.

## Local workflow

1. Update `src/lib/server/db/schema.ts`.
2. Generate and check a migration:

```bash
pnpm db:generate
pnpm db:check
```

3. Review the generated SQL in `migrations/` and the snapshot in `migrations/meta/`.
4. Apply locally:

```bash
pnpm db:migrate
```

5. Run the test suite. Tests replay the real migration chain into throwaway databases via `src/tests/db/test-db.ts`, so a broken migration fails there.

Current baseline: one migration, `migrations/0000_boring_toxin.sql`, with matching snapshot and journal. `pnpm db:check` reports no drift.

## Preview / production workflow

1. Write a logical backup to `.test-artifacts/backups/` (read-only against source):

```bash
pnpm db:backup --remote
```

2. Check schema state and drift (read-only):

```bash
pnpm db:check-drift --remote
```

3. If applying the audit additive changes to an existing database (columns and one unique index, no drops), preview first and then apply:

```bash
pnpm db:apply-additive --remote          # dry run
pnpm db:apply-additive --remote --apply  # execute
```

4. Apply queued Drizzle migrations to Turso:

```bash
pnpm db:migrate:remote
```

5. Browse production only if needed:

```bash
pnpm db:studio:remote
```

## Rollback

- Prefer additive, backward-compatible changes so rolling application code back is enough.
- Otherwise write and rehearse a manual reverse SQL migration on a copy before applying.
- Worst case restore the logical dump into a fresh database and repoint `TURSO_DATABASE_URL`. Record the snapshot time because data written after it is lost.

## Related commands

- `pnpm db:seed:quests [--remote]`: seed quest templates.
- `pnpm db:seed:dev-user`: create/reset a verified local dev account.
- `pnpm db:local`: run a local Turso dev server against `local.db`.
- `pnpm tsx scripts/promote-admin.ts <email> [--demote] [--remote]`: grant or revoke admin.

See `docs/environments-and-deploy.md` for environment variable details and database targeting.
