# Database Migration Guide

Current workflow for schema changes on Creatures of Habit. The old one-time "un-archive habits with completion history" migration and its `db:migrate:unarchive*` scripts have been removed. The migration chain was later squashed into a single verified baseline.

## Safety rules

- `drizzle.config.ts` and every script in `scripts/` target the **local** database by default, even when `.env` contains Turso credentials. Staging requires `--staging` / `DB_TARGET=staging` (`TURSO_STAGING_URL` + `TURSO_STAGING_TOKEN`), and production requires `--remote` / `DB_TARGET=remote` (`TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN`).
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

Current migrations: `migrations/0000_boring_toxin.sql` (baseline), `migrations/0001_overjoyed_scrambler.sql` (nullable `quest_instances.quest_date`, `unique_user_quest_date`, and nullable quest choice outcome columns), `migrations/0002_loving_brother_voodoo.sql` (`notification` inbox table and indexes), `migrations/0003_notification_dedupe_key.sql` (adds `notification.dedupe_key` plus its unique index on top of `0002`), and `migrations/0004_db_constraint_hardening.sql` (drops redundant tracker/question indexes, reconciles duplicate `habit_category` rows, and adds unique constraints for `creature`, `creature_equipment` where `equipped = 1`, `habit_category`, `habit_streak`, and `quest_questions`). `pnpm db:check` validates migration-folder consistency (journal and snapshots); use `pnpm db:check-drift` to compare expected columns, indexes, and duplicate-row invariants against a live database.

Earlier commits of the habit-nudges branch temporarily shipped a single pre-release migration, `0002_sleepy_blazing_skull`, which created `notification` with `dedupe_key` already included. Databases that recorded that legacy migration must reconcile migration history before running the canonical migration chain. Dry-run is the default; pass `--apply` to execute, and add `--remote` for Turso:

```bash
pnpm db:reconcile:notification-migration          # local dry run
pnpm db:reconcile:notification-migration --apply  # local execute
pnpm db:reconcile:notification-migration --remote         # Turso dry run
pnpm db:reconcile:notification-migration --remote --apply # Turso execute
```

The reconcile script verifies that the live `notification` columns, nullability, primary key, and non-partial indexes match `0003`, then atomically replaces the legacy history row with the canonical `0002_loving_brother_voodoo` and `0003_notification_dedupe_key` records so `pnpm db:migrate[:remote]` resumes after `0003` without touching notification rows or re-running DDL.

## Staging / production workflow

For **staging**, replace `--remote` with `--staging` and `:remote` with `:staging` (uses `TURSO_STAGING_URL` and `TURSO_STAGING_TOKEN`):

```bash
pnpm db:backup --staging
pnpm db:check-drift --staging
pnpm db:migrate:staging
pnpm db:seed:quests --staging
```

For **production**:

1. Write a logical backup to `.test-artifacts/backups/` (read-only against source):

```bash
pnpm db:backup --remote
```

2. Check schema state, drift, and duplicate-row invariants (read-only):

```bash
pnpm db:check-drift --remote
```

Before applying `0004_db_constraint_hardening.sql`, confirm the duplicate-row checks for `creature(user_id)`, equipped `creature_equipment(creature_id, slot)`, `habit_streak(habit_id)`, and `quest_questions(quest_instance_id, question_number)` all report `0`. `0004` reconciles `habit_category(user_id, name)` duplicates automatically by repointing `habit.category_id` to the canonical keeper, but intentionally does not auto-delete duplicate creatures, streaks, or quest questions because deleting those rows cascades into stats, streak history, or quest answers. If any of those four checks reports duplicates on a target database, reconcile them manually from a backup before running `pnpm db:migrate:remote`.

3. **Only if repairing a legacy pre-`0000` database** missing the baseline audit columns (`user.is_admin`, `user.timezone`, `creature_stats.level_stat_points_spent`, moderation columns, `unique_habit_completion_day`), preview and apply the baseline repair:

```bash
pnpm db:apply-additive --remote          # dry run
pnpm db:apply-additive --remote --apply  # execute
```

`db:apply-additive` only covers baseline `0000` audit columns and never creates columns owned by queued Drizzle migrations (`0001`+).

4. If the target database applied the pre-release `0002_sleepy_blazing_skull` migration, reconcile migration history first (dry run, then apply):

```bash
pnpm db:reconcile:notification-migration --remote          # dry run
pnpm db:reconcile:notification-migration --remote --apply  # execute
```

5. Apply queued Drizzle migrations to Turso:

```bash
pnpm db:migrate:remote
```

6. Backfill `quest_instances.quest_date` using each user's stored IANA timezone (dry run first, then apply):

```bash
pnpm db:backfill:quest-dates -- --remote         # dry run
pnpm db:backfill:quest-dates -- --remote --apply # execute
```

7. After the release containing `0009_cool_dreadnoughts.sql` is live and the old version has stopped, count active days completed between the migration and the deploy (dry run first, then apply). Run it once, as soon as the deploy finishes. It never lowers a total, but running it later can add a day the app skipped on purpose after westward travel, and it can miss a day for anyone who permanently deleted habit history in between:

```bash
pnpm db:reconcile:active-days --remote         # dry run
pnpm db:reconcile:active-days --remote --apply # execute
```

8. Browse production only if needed:

```bash
pnpm db:studio:remote
```

## Rollback

- Prefer additive, backward-compatible changes so rolling application code back is enough. For example, `quest_instances.quest_date` is nullable so legacy code that omits `quest_date` inserts `NULL` without violating `unique_user_quest_date`.
- Otherwise write and rehearse a manual reverse SQL migration on a copy before applying.
- Worst case restore the logical dump into a fresh database and repoint `TURSO_DATABASE_URL`. Record the snapshot time because data written after it is lost.

## Related commands

- `pnpm db:seed:quests [--remote]`: seed quest templates.
- `pnpm db:seed:dev-user`: create/reset a verified local dev account.
- `pnpm db:local`: run a local Turso dev server against `local.db`.
- `pnpm tsx scripts/promote-admin.ts <email> [--demote] [--remote]`: grant or revoke admin.

See `docs/environments-and-deploy.md` for environment variable details and database targeting.
