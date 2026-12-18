# Test Driven Development (TDD) Workflow Guide

This guide outlines the TDD workflow for Creatures of Habit using the current Vitest setup, Svelte 5 runes, and real test database helpers.

## The TDD cycle

1. **Write a test**: define the behavior, ideally through the real handler, load/action, service, utility, or rendered component.
2. **Run the test (it should fail)**: confirm it fails for the expected reason.
3. **Write the minimum code**: implement just enough to pass.
4. **Run the test (it should pass)**.
5. **Refactor**: clean up while keeping the suite green.
6. **Repeat** for edge cases.

## Choose the right test layer

- **Utility/shared test**: pure functions such as XP, stats, schedule, password policy.
- **Service or handler test**: call the real exported function or `+server.ts` handler with `createRequestEvent` and `createTestDb()`.
- **Load/action test**: call `load` or `actions.*` from `+page.server.ts` with helper events.
- **Component test**: render the real component with `@testing-library/svelte` and assert on the DOM.

Avoid mocking `fetch` and asserting on the mock, copying implementation code into tests, or rendering with a mocked `mount`. See `docs/testing-strategy.md`.

## Example: utility TDD

Start with a test in `src/tests/shared/stats.test.ts` or `src/tests/utils/calculations.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { calculateStatCheckChance } from '$lib/shared/stats';

describe('calculateStatCheckChance', () => {
  it('gives 50 percent when stat equals threshold', () => {
    expect(calculateStatCheckChance(12, 12)).toBeCloseTo(0.5);
  });

  it('clamps to the 10-90 percent range', () => {
    expect(calculateStatCheckChance(1, 100)).toBe(0.1);
    expect(calculateStatCheckChance(100, 1)).toBe(0.9);
  });
});
```

## Example: handler test with the real database

```typescript
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { POST } from '../../routes/api/habits/+server';
import { createTestDb, type TestDb } from '../db/test-db';
import { seedUser } from '../db/fixtures';
import { createRequestEvent } from '../helpers/requestEvent';

describe('POST /api/habits', () => {
  let testDb: TestDb;

  beforeEach(async () => {
    testDb = await createTestDb();
    await testDb.reset();
  });

  afterEach(() => testDb.close());

  it('rejects invalid input with 400', async () => {
    const user = await seedUser(testDb.db);
    const event = createRequestEvent({
      method: 'POST',
      url: '/api/habits',
      user,
      body: { title: '' }
    });
    const response = await POST(event as never);
    expect(response.status).toBe(400);
  });
});
```

`createTestDb()` replays the real migrations, enables foreign keys, and isolates each Vitest worker to a throwaway file under `.test-artifacts/`.

## Example: component test (Svelte 5 runes)

Components use `$props`/`$state`/`$derived`, not `export let`. Render the real component:

```typescript
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/svelte';
import StatBoostPanel from '$lib/components/quests/StatBoostPanel.svelte';

describe('StatBoostPanel', () => {
  it('renders the stat boost pool', () => {
    const { getByText } = render(StatBoostPanel, {
      props: {
        stats: {
          statBoostPoints: 2,
          availableLevelPoints: 0,
          strength: 11,
          dexterity: 11,
          constitution: 11,
          intelligence: 11,
          wisdom: 11,
          charisma: 11,
          baseStats: {
            strength: 10,
            dexterity: 10,
            constitution: 10,
            intelligence: 10,
            wisdom: 10,
            charisma: 10
          }
        }
      }
    });
    expect(getByText(/2/)).toBeInTheDocument();
  });
});
```

For components with async behavior or timers, use fake timers (`vi.useFakeTimers()`, `vi.setSystemTime(...)`) and `await` the DOM changes. For date logic, pass an explicit timezone or set system time; do not rely on the machine's local zone.

## Tips

1. Start with the simplest failing case.
2. Make small changes and run focused tests often (`pnpm exec vitest run <path>`).
3. Test observable behavior, not implementation details.
4. Use descriptive test names.
5. Keep tests independent and isolated; reset the test database in `beforeEach`.
6. When changing XP, stats, quest rewards, streaks, timezone handling, or validation, add/update tests in the matching suite.
7. Run `pnpm test`, `pnpm check`, and `pnpm lint` before committing.

## Additional resources

- [Vitest Documentation](https://vitest.dev/guide/)
- [Testing Library for Svelte](https://testing-library.com/docs/svelte-testing-library/intro)
- `docs/testing-strategy.md` in this repository
