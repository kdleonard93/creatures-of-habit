# Creatures of Habit

**Creatures of Habit** is a gamified habit tracking application that helps users build consistent routines by turning their daily habits into a fun, RPG-like experience.

## Prerequisites

Before you begin, ensure you have the following installed:
- [Node.js](https://nodejs.org/) 22 or later (CI and production run 22; see `.nvmrc`)
- [pnpm](https://pnpm.io/) 10 (pinned via `packageManager` in `package.json`; `corepack enable` picks it up)
- A modern web browser

## Features

- **Habit Tracking**: Monitor daily habits and visualize progress over time
- **Gamification**: Earn experience points and level up your creature as you complete habits
- **Streaks**: Build and maintain streaks for consistent habit completion
- **Daily Progress**: Track your daily habit completion with visual progress bars
- **Daily Quests**: A short choose-your-path adventure each day that tests your creature's stats and awards XP and stat points
- **User Authentication**: Secure sign-up and login with required email verification
- **Responsive Design**: Accessible on various devices for on-the-go habit management

## Tech Stack

- **Frontend**: Built with [Svelte](https://svelte.dev/) and [SvelteKit](https://kit.svelte.dev/) for a reactive and efficient user interface
- **Styling**: Utilizes [Tailwind CSS](https://tailwindcss.com/) for utility-first CSS styling
- **UI Components**: Enhanced with [shadcn-svelte](https://www.shadcn-svelte.com/) for accessible and customizable components
- **Icons**: Integrated with [Lucide Svelte](https://lucide.dev/) for crisp and customizable icons
- **Notifications**: Implemented using [Svelte Sonner](https://github.com/robbrazier/svelte-sonner) for user feedback
- **Backend**:
  - **Database**: Managed with [Drizzle ORM](https://orm.drizzle.team/) and [Drizzle Kit](https://github.com/drizzle-team/drizzle-kit) for type-safe SQL queries
  - **Client**: Connected via [LibSQL Client](https://github.com/libsql/libsql-client) for database interactions
  - **Authentication**: Session-based auth built on [Oslo](https://oslojs.dev/) (hashed session tokens, bcrypt passwords)
  - **Email**: [Resend](https://resend.com/) for verification, password reset, and reminders
  - **Analytics and errors**: [PostHog](https://posthog.com/) (client and server)
- **Deployment**: `adapter-node` on [Railway](https://railway.app/), database on [Turso](https://turso.tech/)
- **Testing**:
  - **Unit Testing**: Conducted with [Vitest](https://vitest.dev/)
  - **Component Testing**: Performed using [Testing Library for Svelte](https://testing-library.com/docs/svelte-testing-library/intro/)
- **Linting and Formatting**:
  - **Biome**: Used for code quality checks and formatting
  - **TypeScript**: For type checking and improved developer experience

## Getting Started

### 1. Clone the Repository

```bash
git clone https://github.com/kdleonard93/creatures-of-habit.git
cd creatures-of-habit
```

### 2. Install Dependencies

```bash
pnpm install
```

### 3. Set Up Environment Variables

1. Duplicate `.env.example` and rename it to `.env`:
   ```bash
   cp .env.example .env
   ```

2. Open `.env` and fill in what you need. Everything is documented in `.env.example`; the important ones:
   - `LOCAL_DATABASE_URL`: the dev database (defaults to `file:local.db`). `pnpm dev` always uses it.
   - `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN`: production Turso. Only used by the server in production, by scripts run with `--remote`, and by the `db:*:remote` commands.
   - `PUBLIC_POSTHOG_KEY`: PostHog project key. Must be **present** at build time (it can be empty to disable analytics).
   - `RESEND_API_KEY` / `SENDER_EMAIL`: needed to send verification and reset emails.

   **Security Note**: 
   - Never commit your `.env` file to version control
   - Use strong, unique values for secrets
   - Keep your environment variables confidential

### 4. Database Setup

Everything below targets the **local** database unless you opt in to production explicitly.

```bash
# Create local.db and apply the migrations
pnpm db:migrate

# Seed quest templates and a verified dev account
pnpm db:seed:quests
pnpm db:seed:dev-user
```

**Production safety:** `drizzle.config.ts` and every script in `scripts/` default to the local database even when `.env` holds Turso credentials. To touch production you must say so:

```bash
pnpm db:backup --remote        # snapshot prod before any migration
pnpm db:migrate:remote         # apply migrations to prod
pnpm db:studio:remote          # browse prod
```

### 5. Start the Development Server

```bash
pnpm dev
```

Visit `http://localhost:5175` in your browser to see the application.

## Development Workflow

### Database Migrations

When making changes to the database schema:

1. Update the schema definition in `src/lib/server/db/schema.ts`
2. Generate a migration and review the SQL it writes to `migrations/`:
   ```bash
   pnpm db:generate
   pnpm db:check
   ```
3. Apply it locally with `pnpm db:migrate` and run the tests (they replay the full migration chain).
4. In production, take a snapshot (`pnpm db:backup --remote`), then run `pnpm db:migrate:remote`. Deploys do not run migrations.

### Testing

```bash
# Run all tests
pnpm test

# Run tests in watch mode during development
pnpm test:unit

# Run tests with coverage report
pnpm test:coverage
```

### Code Quality

The project uses Biome for code quality checks and TypeScript for type checking:

```bash
# Run Biome checks
pnpm lint

# Run TypeScript type checking
pnpm check

# Format code
pnpm format
```

Husky runs `check`, lint, and tests before each commit and a full build before each push.

### Icons

Game icons are bundled as a small subset (`src/lib/assets/game-icons.json`) instead of the full ~4,000-icon set. To use a new icon, add its name to `scripts/build-icon-subset.ts` and run `pnpm icons:subset`.

## Project Structure

```
creatures-of-habit/
├── src/
│   ├── lib/             # Library code
│   │   ├── components/  # Reusable UI components
│   │   ├── server/      # Server-side code
│   │   │   ├── db/      # Database schema and utilities
│   │   ├── utils/       # Utility functions
│   │   └── types.ts     # TypeScript type definitions
│   ├── routes/          # SvelteKit routes
│   └── tests/           # Test files
├── static/              # Static assets
└── ...configuration files
```

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## License

This project is licensed under the MIT License - see the LICENSE file for details
