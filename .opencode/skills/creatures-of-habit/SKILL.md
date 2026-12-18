---
name: creatures-of-habit
description: Use when working anywhere in the Creatures of Habit repository. Explains the gamified habit tracker domain (habits, frequencies, completion, streaks, XP, creature stats, quests, stat checks, waitlist, contact, admin), where code lives, repo conventions (Zod, ownership checks, rate limiting, logging), the confirmed domain rules, open design questions, the docs knowledge base, and testing expectations. Day boundaries for habits use the user's stored timezone; storage stays date-only strings.
---

# Creatures of Habit

## What the app is

A gamified habit tracker. Users create habits, complete them on a schedule, and earn XP that levels up a personal creature. A daily quest mini-game awards XP and stat points (quest boost points plus level points). Built with SvelteKit 2 (Svelte 5 runes), Tailwind plus shadcn-svelte, Drizzle ORM over libSQL/Turso, Lucia-style session auth, Resend email, and PostHog analytics with a same-origin `/ingest` proxy. There is also a Tauri desktop wrapper under `src-tauri` (deferred, not production).

## Domain vocabulary

- Habit: a tracked task with title, description, category, difficulty (`easy`/`medium`/`hard`), `startDate`, optional `endDate`, `isActive`, `isArchived`.
- Frequency: `daily`, `weekly`, or `custom`, stored in `habit_frequency`. Daily habits store `frequencyId = null`. Weekly has no weekday column; the assigned weekday is derived from `startDate`. `custom` keeps a JSON array of weekday numbers (0 = Sunday) in `days`.
- Completion: a row in `habit_completion` with a date string `YYYY-MM-DD` (`completedAt`) computed in the user's timezone, `experienceEarned`, and `value` (route sets 100). Unique on `(habit_id, completed_at)`.
- Streak: consecutive scheduled completions, tracked in `habit_streak` with `currentStreak`, `longestStreak`, `lastCompletedAt` (the user-local day string).
- XP and level: creature progression. Cumulative XP thresholds map to a level.
- Creature: a user's avatar with class and race, `experience`, and `level`. Six stats live in `creature_stats`: strength, dexterity, constitution, intelligence, wisdom, charisma, plus `statBoostPoints` and `levelStatPointsSpent`.
- Quest: a daily RPG-style mini-game with 5 A/B questions. A quest instance has a narrative, status (`available`/`active`/`completed`), progress counters, and reward fields.
- Stat check: a single probability roll per quest question using the relevant creature stat vs `difficultyThreshold`.
- Waitlist: pre-launch email capture in `user_waitlist`; contact submissions in `contacts`. Both have `status` and `flagged` for moderation.
- Admin: `user.isAdmin` boolean gates `/admin` (404 for non-admins).

## Confirmed domain rules

These are stated by the product owner. When the code disagrees, the code is wrong. The authoritative reference is `docs/domain-rules.md`.

Streaks:

- A streak is consecutive successful completion of a habit on its schedule.
- Daily means complete every day.
- Weekly means complete on the same weekday each week (derived from `startDate`).
- Custom means complete on every assigned weekday.
- Missing a scheduled occurrence resets that habit's streak to 0. Completing on a non-scheduled day is rejected and does not advance it.

XP and levels:

- Cumulative curve: `getXpRequiredForLevel(level) = floor(25 * (level - 1) ^ 1.8)`, with `getXpRequiredForLevel(1) = 0`. `getLevelFromXp(xp)` returns the highest level whose threshold is less than or equal to `xp`.
- Habit XP: `calculateHabitXp(difficulty, streak, bonusMultiplier = 1.0)` uses base easy 10, medium 20, hard 40, times a streak multiplier `min(1 + streak * 0.05, 1.5)`, times an optional bonus, floored.
- Implemented once in `src/lib/shared/xp/calculations.ts` and re-exported by `src/lib/server/xp` and `src/lib/client/xp`. Do not duplicate.

Quests:

- One quest per user per day, one attempt, no retry.
- 5 questions, choice A or B, correct choice chosen 50/50 at generation.
- Reward: base 50 XP, plus a 100 XP bonus when 3 or more answers are correct.
- Plus 1 stat boost point when 3 or more are correct, and 1 more when 5 stat checks pass; banked boost points cap at 20.
- A stat check is a probability of success derived from the user's relevant stat, not a deterministic pass or fail. The same model is intended for reuse in future boss battles.

Stats:

- Base stats: floor 8, cap 15, character creation budget 27 points above floor, 1 point per stat.
- Boost points (cap 20) and level points (`floor(level / 5)`, tracked by `levelStatPointsSpent`) can raise a base stat up to 15. `spendStatBoostPoints` handles both in a transaction.
- Effective stats apply race bonuses, class primary-stat modifiers (+1 each), and equipment bonuses at read time; effective values may exceed 15.
- Stat check chance: `clamp(stat / (stat + threshold), 0.1, 0.9)` in `src/lib/shared/stats.ts`.

## Current implementation notes and remaining gaps

- Streaks: `src/lib/shared/streaks/schedule.ts` + transactional completion route. Resets to 1 on the next completion after a missed occurrence; stored streak is not proactively zeroed on a miss. `habitStatus.ts` uses the same schedule engine and is timezone-aware. Old dead streak module removed.
- Habit writes: Zod schemas in `src/lib/server/validation/habit.ts`; category ownership checked on create/update; archive branch accepts only `{ isArchived: boolean }`.
- Completion: transaction inserts completion with `onConflictDoNothing` (unique index), checks `isScheduledOn`, updates streak, creature XP/level, and daily tracker. Duplicate -> 400, non-scheduled -> 400.
- Quests: `answerQuestion` rolls probability using base stats from `creature_stats`, not effective stats. `quest_instances` still lacks a unique `(user, day)` constraint and the answer/progress/complete steps are not one transaction. Daily quest day is UTC (`formatDateOnly`). `calculateSuccessChance` in `questHelpers.ts` is unused legacy; live formula is `calculateStatCheckChance`.
- Timezone: `user.timezone` synced from browser via layout effect + `POST /api/user/timezone`. Scheduling, habitStatus, completion, streak comparison, dashboard/habits, and daily tracker use `getDateOnlyInTimeZone` with fallback UTC. Stored completion/tracker/streak date is the user's local `YYYY-MM-DD` day key. Quest day still UTC.
- Daily progress: `ensureDailyTrackerEntries` creates rows only for active non-archived habits, while `getDailyProgressStats` counts tracker rows joined to all non-archived habits, so inactive habits can lower the percentage. Denominator still open.
- Verification: `src/lib/server/verification.ts` + server hook enforce verification. Unverified sessions get 403 on protected APIs and redirect to `/verify-email-pending` on protected pages. Pending page polls with `createVerificationPoller` (catch, exponential backoff, hidden-tab pause, 20-failure cap).
- Contact and waitlist: hardened (honeypot, Zod validation, length caps, rate limits `CONTACT` 3/hour and `WAITLIST` 5/hour, waitlist time-to-submit check, trusted-proxy `getClientIP`, status/flagged columns, `/admin` review page with 404 gate, `scripts/promote-admin.ts`). Contact uses fixed subject, plain-text body, and validated `replyTo`; it calls Resend directly and ignores a resolved `{ error }`.
- Equipment: `creature_equipment` is read for display/effective bonuses but no route writes it; no unique constraint on `(creature_id, slot)`. Treat as inert.
- `user_key` table is unused legacy; auth uses `user.passwordHash`.
- Email verification: `verify-email` mutates state on GET; verification token stores `email` but validation does not compare it; cleanup token functions are not scheduled.
- Auth: sessions live 30 days, renew at <=15 days, cookie `auth-session` httpOnly/SameSite=Lax/secure based on `x-forwarded-proto` or URL. Both settings password flows invalidate other sessions and preserve current cookie, no token rotation. Password policy shared: min 8 characters, max 72 UTF-8 bytes.
- Observability: client/server capture 5xx only; `logger` is console-only; server client shared/lazy; environment and release tags registered; PostHog `/ingest` proxy handles ingest/assets and strips sensitive headers; `WaitlistLanding.svelte` sends unsalted SHA-256 `email_hash` and captures `waitlist_submission` directly; contact sends only `email_domain`. Sourcemaps only with `POSTHOG_CLI_API_KEY` via `pnpm build:release`.

## Where things live

- Routes and endpoints: `src/routes/**`. Pages use `+page.svelte` plus `+page.server.ts`; JSON APIs use `src/routes/api/**/+server.ts`.
- Components: `src/lib/components/**` (character, dashboard, habits, quests, notifications, ui).
- Server-only code: `src/lib/server/**` (`db`, `auth.ts`, `verification.ts`, `rateLimit.ts`, `securityHeaders.ts`, `observability.ts`, `posthogProxy.ts`, `validation`, `services`, `tasks`, `xp`).
- Database schema: `src/lib/server/db/schema.ts`; connection/targeting: `src/lib/server/db/index.ts`.
- Shared domain math and validation: `src/lib/shared/xp/calculations.ts`, `src/lib/shared/stats.ts`, `src/lib/shared/streaks/schedule.ts`, `src/lib/shared/validation/password.ts`. Server/client `xp` modules re-export shared code.
- Data definitions: `src/lib/data` (classes, races, equipment).
- Utilities: `src/lib/utils/**` (`habitStatus.ts`, `dailyHabitTracker.ts`, `questHelpers.ts`, `date.ts`, `logger.ts`, `password.ts`, `html.ts`, `url.ts`, `timer.ts`, `icons.ts`, `helpers.ts`).
- Client helpers: `src/lib/client/**` (`analytics.ts`, `formToast.ts`, `verificationPoller.ts`, `xp` re-exports), `src/lib/notifications/**`.
- Types: `src/lib/types.ts`.
- Hooks: `src/hooks.server.ts` (PostHog proxy bypass, auth, verification gate, CSP nonce, security headers, 5xx error capture), `src/hooks.client.ts` (analytics init, 5xx error capture).
- Tests: `src/tests/**` with real DB helper `src/tests/db/test-db.ts`, fixtures `src/tests/db/fixtures.ts`, event helpers `src/tests/helpers/`.
- Migrations: `migrations/` single baseline `0000_boring_toxin.sql` plus `migrations/meta/` snapshot and journal. Replayable; `pnpm db:check` passes.
- Scripts: `scripts/**`. `scripts/lib/dbTarget.ts` targets local by default, `--remote` for Turso: `seed-quests.ts`, `backup-db.ts`, `check-schema-drift.ts`, `apply-additive-schema.ts`, `promote-admin.ts`. `seed-dev-user.ts` is local-only.

## Conventions

- Validate input with Zod where practical. Habit writes (`habitWriteSchema`), waitlist, contact, and registration use Zod; some legacy JSON endpoints use manual checks. Return 400 with the first issue message.
- Ownership checks are mandatory. Every user-scoped query filters on `session.user.id` in addition to the row id (for example `and(eq(habit.id, id), eq(habit.userId, session.user.id))`). Verify `categoryId` belongs to the caller on habit create/update.
- Authenticate with `await event.locals.auth()` (or `locals.auth()` in loads). It returns `{ user, session }` or `null`. Redirect unauthenticated page loads to `/login`.
- Unverified sessions: the server hook blocks protected API prefixes with 403 and redirects protected page prefixes to `/verify-email-pending`. Keep new protected prefixes in `src/lib/server/verification.ts`.
- Rate limit endpoints with `await rateLimit(event, preset, perUserKey(scope))`. Presets live in `src/lib/server/rateLimit.ts`: `AUTH` (5 per 15 min), `PASSWORD_RESET` (3 per hour), `API` (100 per 15 min), `CONTACT` (3 per hour), `WAITLIST` (5 per hour), `PASSWORD_CHANGE` (5 per 15 min), `NOTIFICATION` (10 per hour), `QUEST` (60 per 15 min). Check auth before rate limiting with `perUserKey` so the key uses user id rather than IP.
- Log with `logger` from `$lib/utils/logger` (console-only), never `console.log`. Report real failures only with `captureServerException` from `$lib/server/observability`; expected 4xx should not be captured. Never log PII or secrets.
- Use `getDateOnlyInTimeZone` (from `$lib/shared/streaks/schedule`) with `user.timezone ?? 'UTC'` for user day keys. Use `formatDateOnly`/`formatSqliteTimestamp` from `$lib/utils/date.ts` for UTC-style stored dates when appropriate. Quest day currently uses UTC.
- Escape untrusted HTML with `escapeHtml`; sanitize email subjects with `sanitizeEmailSubject`. Use `ResendEmailProvider` where possible; check resolved `{ error }` from Resend.
- Errors: use typed domain errors (see `QuestError`, `DailyTrackerError`) mapped to safe status codes; unexpected errors log, capture with `captureServerException`, and return generic 500.
- Format with Biome (`pnpm format`, `pnpm lint`, `pnpm check`). Husky runs check, lint, and tests pre-commit and build pre-push. Keep server imports inside `src/lib/server`; never import them from a client component.

## Timezone policy

Storage uses date-only strings and UTC-style timestamps with no timezone marker. Habit scheduling, streak comparisons, completion dates, habit status, dashboard/habits loads, and daily tracker use the user's stored IANA timezone (`user.timezone`, synced from the browser via `POST /api/user/timezone`, validated by `Intl.DateTimeFormat`), falling back to UTC when null/invalid. Stored `completed_at`, `last_completed_at`, and tracker `date` are the user's local `YYYY-MM-DD` day key. Quests still use the UTC date for "today". Display is user-local.

## Known open design questions

See `docs/open-questions.md` for the full list:

- XP curve validation and confirmation of no level cap.
- Stats model sign-off: allocation model (already implemented), boost cap 20, level point every 5 levels, stat-check formula, whether quest checks use effective stats, and equipment inertness.
- Stat check model details for future boss battles.
- Daily progress denominator (all non-archived vs scheduled today).
- Weekly weekday: currently derived from `startDate`; confirm or add explicit weekday.
- Whether streak should display 0 immediately on a miss.
- Whether quest day boundaries should use user timezone.
- Contact form should use shared provider / check resolved Resend error.
- Waitlist usage and admin role scope/tooling.
- Staging shape (no staging exists; `deploy-staging.yml` deleted) and PostHog environment separation (tags exist; separate project or shared with tags).
- Docs tracking: `docs/` is currently listed in `.gitignore` and untracked on disk; decide whether to track it.

## Docs knowledge base

- `docs/README.md`: index and status. Start here.
- `docs/domain-rules.md`: intended/current behavior tags (Confirmed, Current, Open). Read first for product behavior.
- `docs/stats-design.md`: implemented shared stats model with decisions still requested.
- `docs/architecture.md`: current request lifecycle, module map, data flows, inert code.
- `docs/data-model.md`: schema, constraints, migrations, lifecycle, integrity gaps.
- `docs/api-reference.md`: endpoints, loads, actions, rate limits.
- `docs/auth-and-email.md`: sessions, tokens, verification gate, email flows, remaining security notes.
- `docs/environments-and-deploy.md`: env vars, DB targeting, scripts, CI, database safety.
- `docs/observability.md`: PostHog client/server, proxy, events, logging, privacy.
- `docs/testing-strategy.md`: current harness, coverage, gaps.
- `docs/audit-backlog.md`: findings with current resolution status (the reports in `docs/reports/` are historical snapshots from 2026-10-09).
- `docs/open-questions.md`: decisions still needed.
- Root guides: `README.md`, `XP-Progression.md`, `TESTING_GUIDE.md`, `MIGRATION_GUIDE.md`, `TDD-Workflow-Guide.md` (updated alongside docs). `ROADMAP.MD` is stale/untracked product planning history.

## Testing expectations

- Vitest with jsdom; tests under `src/tests/**`. Run `pnpm test` (single run, 54 files / 407 tests at last baseline) or `pnpm test:coverage`; `pnpm test:unit` is watch mode.
- Tests must exercise real code. Do not mock `fetch` and assert on the mock, do not copy the implementation into the test, and do not render a component with a mocked `mount`. See the `sveltekit-testing` skill where available.
- Tests are hard-isolated from production: `vite.config.ts` and `src/tests/setup.ts` force throwaway file URLs under `.test-artifacts/` (per worker) and blank `TURSO_AUTH_TOKEN`/`DATABASE_URL`. Never point tests at the live database or `local.db`.
- `createTestDb()` replays the real migration chain into a throwaway file, caches DDL, checks schema version in `_test_meta`, rebuilds when schema changes, sets `PRAGMA foreign_keys = ON`, and exposes `reset()`/`close()`. Use `seedUser`, `seedCreature`, `seedHabit`, and `createRequestEvent`/`createFormRequestEvent` helpers.
- Use `vi.setSystemTime` for date logic; pass explicit IANA zones (`America/Chicago` etc.) for timezone behavior. Process `TZ` is not globally pinned, so avoid relying on server-local time.
- Add or update tests when you change XP math, stats, quest rewards/stat checks, streak logic, timezone handling, validation, rate limits, or any endpoint/action. Mirror XP tests in `src/tests/utils/calculations.test.ts` and stats tests in `src/tests/shared/stats.test.ts`.
- Tests are currently excluded from `pnpm check` (`tsconfig.json` excludes `src/tests/**/*` and `**/*.test.ts`); `tsconfig.test.json` exists but is not wired in. Do not assume test imports are typechecked.
- Coverage thresholds are in `vitest.config.ts` (currently 60 statements / 70 branches / 55 functions / 60 lines). Ratchet upward as gaps close.

## Quick commands

- `pnpm dev` (port 5175), `pnpm build`, `pnpm build:release`, `pnpm start`
- `pnpm check` (svelte-check), `pnpm lint`, `pnpm format`, `pnpm format:check`
- `pnpm test`, `pnpm test:coverage`, `pnpm test:unit`
- `pnpm db:generate`, `pnpm db:check`, `pnpm db:migrate`, `pnpm db:push`, `pnpm db:studio`, `pnpm db:local`
- Remote variants: `pnpm db:migrate:remote`, `pnpm db:check:remote`, `pnpm db:studio:remote`
- Scripts: `pnpm db:backup [--remote]`, `pnpm db:check-drift [--remote]`, `pnpm db:apply-additive [--remote] [--apply]`, `pnpm db:seed:quests [--remote]`, `pnpm db:seed:dev-user`, `pnpm tsx scripts/promote-admin.ts <email> [--demote] [--remote]`
- `pnpm icons:subset`
