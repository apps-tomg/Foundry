# Foundry personal rebuild: design

Status: approved by Tom on 31 December 2026. Items marked **(my call)** were proposals. Later additions are listed in `docs/HANDOVER.md`.

## Why

Foundry is no longer being prepared for sale. It should be the best personal strength tracker for one person: fast at the gym, never loses a set, and has nothing in it that isn't used.

## What Tom decided

- Remove the features that existed for a public app, and modernise the whole look.
- Look and screens as in the approved mockups. The Log cardio screen was added afterwards and is still to be approved.
- Keep cardio. Leave out bodyweight, Apple Health, the guided warm-up, and the shorter fallback workouts.
- Trains at the gym, using the Gym 2 Day plan.
- Always dark.

## Approaches considered

1. **New interface on the existing data (recommended).** Write new, smaller UI files. Keep the storage key, the saved history, the bundle ID, and the build pipeline. Reuse the parts of `storage.js` that work.
2. **Strip the current app down in place.** Smaller steps, but the 4,700-line `app.js` ties features together, and the removed ones would leave fragments behind.
3. **Native Swift app.** The best possible iOS feel, but Tom's Mac cannot build or preview it, and moving the history across is riskier.

## Goals

- Start a workout in one tap. Log a normal set in one tap.
- Closing the app, a crash, or a dead battery never loses a logged set.
- All existing sessions and cardio records are there on first launch.

## Not included

Accounts, sign-in, cloud sync, friends, challenges, onboarding, tour, quotes, badges, streaks, budgets, phases, program blocks, fallback ladder, recap, passcode, light mode, list logging, and RPE. The live Supabase project is not touched.

## Screens

**Today.** Next workout, this week's days, each exercise with last time's weight, Start, and Log cardio. The next workout is the plan day after the last one logged. A button switches to the other day. If a session is unfinished, Today shows its progress with Resume, Finish and log, and Discard.

**Workout.** One exercise and one set at a time. Weight comes from the previous set today, or last time for the first set. Reps come from the same set last time. Plus and minus adjust, and tapping a number opens a keypad **(my call)**. Saved machine settings, such as seat height, show under the exercise name **(my call)**. The Log button becomes the rest countdown.

**Change.** Swap, skip, add, or change the set count. It affects today only, and logged sets always stay. Swap and add open the exercise library, with the same muscle group first.

**Log cardio.** Activity, minutes, and distance, starting from your last session of that activity. Activities paced by calories (Assault Bike and Stair Climber) ask for calories instead. Shows pace against last time. Activity names are unchanged, so old records keep their trends.

**History.** Month calendar covering lifting and cardio, with previous months. Tap a day for its details. Lifts and cardio activities are listed below, each with a trend.

**One lift.** Weight per session, recent sets, and one plain suggestion for next time.

**Plan.** Edit days and exercises directly: name, order, sets, reps, weight step, and machine setting. Removing an exercise can be undone.

**Settings.** Units, rest length, rest alert, weight step, back up, restore, and build expiry.

Gym 2 Day marks some exercises as pairs, but the current app never acts on it. The rebuild runs exercises in order **(my call)**.

## Data

- `STORE_KEY` stays `ironPlanData_v3`. Every existing field stays in the blob, including fields for removed features.
- Before the first change, the original blob is copied once to Capacitor Preferences under a new key. Migration does not run unless that copy reads back correctly. Settings can restore it.
- Migration runs only after `hydrateFromDurable()` finishes, and running it twice changes nothing.
- New `state.plan = { v, days: [{ id, name, exercises: [{ id, name, muscle, sets, reps, amrap, step }] }] }`.
- The plan starts from Gym 2 Day with Tom's saved order, swaps, removals, additions, and set counts already applied.
- Sessions and cardio records keep their current shape. New sessions also carry an `id`.
- List drafts already saved with entered sets are turned into an unfinished session, not dropped.

### Unfinished session

```js
state.active = {
  v: 1, id, dayId, dayName, startedAt, savedAt, elapsedSec,
  cursor: { exId, setIdx },
  entry: { w, r },               // adjusted but not logged
  exercises: [{ id, name, muscle, target, setCount,
                sets: [{ w, r } | { skipped: true }] }]
}
```

- Saved on every log, skip, change, and adjustment, and when the app goes to the background. The native copy is written immediately, not after 400 ms.
- A failed save shows a clear warning.
- Finishing adds the session and clears `active` in one save. A session `id` that already exists is never added again.
- The timer continues from the last save, so time while the app was closed is not counted.
- Same day, or within 4 hours of the last save: Resume. Older: "Save session", dated the day it was trained, or Discard.
- Discard always asks for confirmation when sets have been logged.

## Backup

Back up opens the iOS share sheet with a JSON file, so it can be saved to iCloud Drive. Restore accepts new and old backup files, shows what the file contains, asks before replacing anything, and refuses while a session is unfinished. This adds the Capacitor Share and Filesystem plugins.

## Look

Dark ground, one ember accent, large rounded numbers (`ui-rounded`), pill controls, no card boxes, and bottom tabs clear of the home indicator. The page content clears the status bar. Touch targets are at least 44 px, and Reduce Motion is respected.

## Build and release

- The workflow selects Xcode 27 when the runner has it. Until April 2027 it falls back with a warning. After that it must fail with a clear message.
- Remove the Apple sign-in and Health plugins, entitlements, and usage text.
- The build stamps its date. Settings shows when the TestFlight build expires, and Today shows a reminder in the last 14 days **(my call)**.
- Bump `CACHE_VERSION`, sync root to `www/`, and update `CLAUDE.md` and `docs/HANDOVER.md` to match the personal direction.
- Work happens on a branch with a PR. Tom decides when to merge, because merging uploads to TestFlight.

## Tests

Headless browser tests, added to the repo:

- Log sets, reload mid-session, resume, finish, and confirm exactly one session with every set.
- Discard, previous-day save, crossing midnight, and tapping Log or Finish twice.
- Swap, skip, add, and set count changes keep logged sets, including after a reload.
- Migration from realistic old data: nothing lost, removed exercises stay removed, and a second run changes nothing.
- Evicted `localStorage` restored from a mocked native store.
- Backup and restore round trip, including an old backup file.
- No requests to any outside host.
- Every screen checked at small and large iPhone sizes.

## Left to the builder

File structure, animation details, icon drawing, and exact copy.

## To check on the phone

History after the update, force-quitting mid-set, the rest alert when locked, haptics, the share sheet, and spacing around the status bar and home indicator.
