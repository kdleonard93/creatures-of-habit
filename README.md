# Creatures of Habit

**Creatures of Habit** is a gamified habit tracker that turns daily routines into an RPG loop. Build habits on a schedule, maintain streaks, earn XP and Gold to level up and equip your personal creature, play a 5-question daily quest, and spend stat points to strengthen your build.

## Core Features

- **Habit Tracking & Schedules:** Daily, weekly (derived from start date), and custom-weekday habits across Easy, Medium, and Hard difficulties, with archive/restore and permanent delete.
- **Timezone-Aware Streaks & Daily Progress:** Automatic browser IANA timezone sync so schedules, streaks, completions, and the daily progress bar roll over at your local midnight.
- **XP, Levels & Character Stats:** Cumulative XP progression (`floor(25 * (level - 1)^1.8)`), 4 races, 8 classes, base stat allocation, quest boost points (capped at 20 banked), and level points earned every 5 levels.
- **Daily Quests:** One 5-question adventure per day with probability-based stat checks, XP and Gold rewards, and stat boost points.
- **Gold & Equipment Shop:** Habits and quests pay Gold, which buys weapons, armor, and accessories that raise effective stats. New creatures start with class gear equipped.
- **Account Security:** Session-based auth (SHA-256 hashed tokens, sliding 30-day expiry, bcrypt passwords with 8-char / 72-byte policy), mandatory email verification gate, rate limiting, and CSP nonces.
- **Admin Moderation:** Guarded `/admin` review page for contact and waitlist submissions (protected by honeypots, rate limits, and trusted-proxy IP derivation).

## Tech Stack

| Layer | Technology |
| --- | --- |
| Framework & UI | SvelteKit 2, Svelte 5 (runes), Tailwind CSS, shadcn-svelte, bits-ui, Lucide icons, svelte-sonner |
| Database | Drizzle ORM over `@libsql/client` (SQLite locally, Turso in production) |
| Auth | Session tokens via `@oslojs/crypto` + `@oslojs/encoding`, `bcrypt` password hashing |
| Email | Resend (verification, welcome, password reset, username recovery, contact, reminders) |
| Observability | PostHog (`posthog-js` + `posthog-node`) with same-origin `/ingest` proxy and release source maps |
| Hosting | `@sveltejs/adapter-node` on Railway |
| Testing & Quality | Vitest, Testing Library for Svelte, V8 coverage, Biome, `svelte-check`, Lefthook, GitHub Actions |

## Prerequisites

- **Node.js 22** (pinned in `.nvmrc` and `package.json`)
- **pnpm 10** (pinned via `packageManager`; run `corepack enable` if needed)

## Quick Start

```bash
# 1. Clone and install (also installs Lefthook Git hooks)
git clone https://github.com/kdleonard93/creatures-of-habit.git
cd creatures-of-habit
pnpm install

# 2. Configure local environment
cp .env.example .env

# 3. Create local.db, apply migrations, and seed quest templates + dev account
pnpm db:migrate
pnpm db:seed:quests
pnpm db:seed:dev-user

# 4. Start the dev server (http://localhost:5175)
pnpm dev
```

Sign in locally at `http://localhost:5175/login` with username `devuser` and password `password123` (created pre-verified by `db:seed:dev-user`).

### Environment Variables

See `.env.example` for every variable. The key ones:

- `LOCAL_DATABASE_URL`: local dev SQLite file (default `file:local.db`). `pnpm dev` always uses it unless `USE_PROD_DB_IN_DEV=true`.
- `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN`: production Turso database. Only used in production builds, by scripts invoked with `--remote`, and by `db:*:remote` commands.
- `PUBLIC_POSTHOG_KEY`: must exist in `.env` at build time (leave empty to disable analytics locally).
- `RESEND_API_KEY` / `SENDER_EMAIL`: transactional email (optional locally; skipped cleanly when unset).
- `CANONICAL_BASE_URL`: trusted origin used for verification and password-reset links.
- `TRUST_PROXY`: set `true` behind Railway's reverse proxy so rate limiting and waitlist IP checks use the real visitor IP.

Never commit `.env` or put secrets in source files.

## Daily Commands

```bash
# Development & build
pnpm dev                 # Dev server on http://localhost:5175
pnpm build               # Production adapter-node build (outputs to build/)
pnpm build:release       # Build + upload PostHog source maps + delete .map files
pnpm start               # Run compiled production server (node build)

# Quality & typechecking
pnpm check               # Typecheck both app code (tsconfig.json) and tests (tsconfig.test.json)
pnpm check:tests         # Typecheck tests only
pnpm lint                # Biome lint
pnpm format              # Biome format --write
pnpm format:check        # Biome check (used in CI)

# Testing (hard-isolated to throwaway SQLite files in .test-artifacts/)
pnpm test                # Run full test suite once
pnpm test:unit           # Vitest watch mode
pnpm test:coverage       # Run tests with V8 coverage thresholds

# Icons
pnpm icons:subset        # Rebuild bundled 18-icon subset from scripts/build-icon-subset.ts
```

## Database Workflow & Production Safety

`drizzle.config.ts` and every script under `scripts/` target the **local** database by default, even when `.env` holds Turso credentials.

### Making a schema change

1. Edit `src/lib/server/db/schema.ts`.
2. Generate and validate a forward migration:
   ```bash
   pnpm db:generate
   pnpm db:check
   ```
3. Review the SQL written to `migrations/`, apply locally, and run the test suite (tests replay the full migration chain from scratch):
   ```bash
   pnpm db:migrate
   pnpm test
   ```
4. For production (deploys do **not** run migrations automatically), pull the merged `master` commit locally first so `migrations/` has the release SQL, run the preflight drift check, snapshot, migrate, and confirm no drift:
   ```bash
   git checkout master && git pull --ff-only origin master
   pnpm db:check-drift --remote
   pnpm db:backup --remote
   pnpm db:migrate:remote
   pnpm db:check-drift --remote
   ```

Useful admin & DB scripts:

```bash
pnpm db:studio                                              # Browse local DB
pnpm db:studio:remote                                       # Browse production Turso
pnpm db:seed:quests --remote                                # Seed quest templates to prod
pnpm tsx scripts/promote-admin.ts <email> [--demote] [--remote]
```

## Project Structure

```
creatures-of-habit/
├── .github/workflows/    # CI (Test + Build), CodeQL, merged-branch cleanup
├── migrations/           # Forward SQL migrations and Drizzle snapshots
├── scripts/              # Local-first DB backup, drift check, seeds, admin, sourcemaps
├── static/               # Public static assets (logo, favicons)
├── src-tauri/            # Deferred Tauri 2 desktop wrapper (not in production)
└── src/
    ├── hooks.server.ts   # PostHog proxy, CSP nonce, headers, session auth, verification gate, 5xx capture
    ├── hooks.client.ts   # PostHog client init and 5xx capture
    ├── lib/
    │   ├── assets/       # App logo and bundled game-icons subset
    │   ├── client/       # Browser-only helpers (analytics, toasts, verification poller)
    │   ├── components/   # Svelte 5 components (ui, habits, quests, character, dashboard, notifications)
    │   ├── data/         # Static race, class, and equipment definitions
    │   ├── server/       # Server-only DB, auth, rate limits, validation, services, scheduler
    │   ├── shared/       # Shared pure logic (XP, stats, streak schedules, password policy)
    │   └── utils/        # Utilities (habitStatus, habitSorting, date, html, logger, url)
    ├── routes/           # SvelteKit pages and JSON API endpoints (/api/**)
    └── tests/            # Vitest unit, component, route, and real-DB integration tests
```

## Testing & CI

- **Local Git hooks (Lefthook, `lefthook.yml`):** `pre-commit` runs `pnpm check`, `pnpm lint`, and `pnpm test`; `pre-push` runs `pnpm build`. `pnpm install` sets them up.
- **GitHub Actions (`.github/workflows/ci.yml`):** Runs `Test` (`check`, `format:check`, `test`) and `Build` (`vite build`) on every pull request and push to `master`.
- **Test isolation:** Tests override database env vars to per-worker files in `.test-artifacts/` and never touch `local.db` or Turso.

## License

MIT License. See `LICENSE` for details.
