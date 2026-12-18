# Habit Frequency Testing Guide

Manual and automated checks for habit scheduling, status, completion, and streaks. The current model is schedule-based, not a cooldown.

## Domain rules being tested

- Daily habits are due every day.
- Weekly habits are due on the weekday of their `startDate` each week. There is no stored weekly weekday; it is derived from `startDate`.
- Custom habits are due on their selected weekdays (0 = Sunday).
- Completing a habit on a day it is not scheduled is rejected with 400 and does not advance the streak.
- A completed habit shows as completed for today and becomes active again on its next scheduled day.
- A streak advances only when the previous completion was on the previous scheduled occurrence; a missed scheduled occurrence resets it to 1 on the next completion.
- Day keys are computed in the user's stored IANA timezone (`user.timezone`), falling back to UTC. Storage stays `YYYY-MM-DD` with no timezone marker.

## Automated tests

Run the focused suites:

```bash
pnpm exec vitest run src/tests/habitStatus.test.ts src/tests/server/streaks/schedule.test.ts src/tests/api/habits-complete-timezone.handler.test.ts src/tests/utils/dailyHabitTracker.test.ts
```

What they cover:

- `habitStatus.test.ts`: daily/weekly/custom active-today logic, completed-today handling, next active date, availability messages, timezone-aware days.
- `server/streaks/schedule.test.ts`: `isScheduledOn`, previous/next scheduled date, `computeStreakUpdate` advancement and reset, timezone date conversion.
- `api/habits-complete-timezone.handler.test.ts`: completion uses the user's timezone near a UTC midnight boundary, rejects non-scheduled days, and falls back to UTC when timezone is missing.
- `utils/dailyHabitTracker.test.ts`: tracker entries and cleanup use the user's timezone.

Run the full suite with `pnpm test` and coverage with `pnpm test:coverage`.

## Manual testing

Start the dev server with a verified local account (`pnpm dev`, `pnpm db:migrate`, `pnpm db:seed:quests`, `pnpm db:seed:dev-user`). Make sure the browser timezone is synced by loading the app once while signed in; `user.timezone` should be populated.

### Test 1: Daily habit

1. Create a daily habit starting today.
2. It appears active today. Complete it.
3. It shows completed/disabled for today with a countdown to the next day in the user's timezone.
4. Refresh: still completed today (completion row `completed_at` is today's user-local date).
5. Simulate the next day by changing the completion date in `pnpm db:studio` (or use the timezone test) and refresh: the habit is active again.
6. Posting `/api/habits/:id/complete` twice for the same day: second call returns 400 `Habit already completed today` and does not add XP.

### Test 2: Weekly habit

1. Create a weekly habit with `startDate` on a chosen weekday (for example a Friday).
2. On that weekday it is active (if not completed).
3. Complete it; it shows completed today and its next active date is the same weekday next week.
4. On other weekdays it shows unavailable with the next scheduled date and cannot be completed through the API (400 `Habit is not scheduled for today`).
5. Change `startDate` in the database if you want to test a different assigned weekday.

### Test 3: Custom habit

1. Create a custom habit with selected days (for example Mon, Fri, Sat). Custom creation requires at least one day.
2. On a selected day, before completion: active, no countdown.
3. After completion on a selected day: shows completed and next active date/countdown.
4. On a non-selected day: unavailable, shows availability message with selected days and next active date.
5. On the next selected day: active again.

### Test 4: Streaks

1. Create a habit and complete it on consecutive scheduled occurrences. The streak increases by one each time and XP uses the pre-completion streak multiplier.
2. Skip a scheduled occurrence, then complete on the next scheduled occurrence. The streak returns to 1 and `longest_streak` keeps the previous maximum.
3. Completing on a non-scheduled day is rejected and leaves streak/completion untouched.

## Quick database inspection

Column names are snake_case in SQLite. Example with `pnpm db:studio` or the SQLite CLI:

```sql
SELECT id, user_id, timezone FROM user;

SELECT id, title, start_date, difficulty FROM habit;
SELECT * FROM habit_frequency;
SELECT * FROM habit_completion ORDER BY completed_at DESC;
SELECT * FROM habit_streak;
SELECT * FROM daily_habit_tracker ORDER BY date DESC;
```

Useful manual simulation: delete a completion or update `completed_at`, `last_completed_at`, and daily tracker `date` together so the stored status remains consistent.

## Verification checklist

- [ ] Daily habits are due every day and unavailable after completing today.
- [ ] Weekly habits are due only on the `startDate` weekday.
- [ ] Custom habits are due only on selected weekdays and require at least one day.
- [ ] Completed habits show completed state for the user's local day and next scheduled date after that.
- [ ] Non-scheduled completion returns 400 and awards no XP.
- [ ] Double completion returns 400 and awards no XP.
- [ ] Streak increments on the previous scheduled occurrence and resets after a miss.
- [ ] XP uses the streak multiplier from before the completion.
- [ ] Day keys switch at the user's local midnight, not server or UTC midnight (quests are still UTC).
- [ ] Dashboard progress includes the completion and updates after `invalidateAll()`.

## Troubleshooting

- If dates look off, check `user.timezone` and whether the browser synced it through `POST /api/user/timezone`.
- Tests use throwaway files under `.test-artifacts/` and never touch `local.db` or Turso; use `pnpm db:studio` for the local dev database only.
- For verbose output, run `pnpm exec vitest run src/tests/habitStatus.test.ts --reporter=verbose`.
