# Handover

Written 31 December 2026 against commit `5f39e50` (14 August 2026). "Confirmed" means seen in the code or live project on that date. "Carried over" means it came from earlier notes and has not been rechecked.

## Where things stand

The app is on TestFlight. It is being simplified under "Concept A": Guided mode is the default way to train, and everything else stays out of the way.

- **Pass 1, done:** the Log screen has day tabs, a tier strip, a read-only preview, and one Start Session button. Prompts moved to Progress. List logging is an opt-in fallback.
- **Pass 2, next:** pause and amend inside Guided mode.
- **Pass 3:** plan builder surfaced above the templates, with the default templates collapsed.

## Fix first

### 1. Guided mode does not save sets until the session ends (confirmed)
`guidedLogSet()` in `app.js` writes to `guided.lifts`, a JS variable. Nothing reaches `state` until `stopGuided(true)`. If iOS kills the app mid-workout, all sets are lost. The draft system only reads the list view's DOM.

`pullStateFromCloud()` in `sync.js` also checks only `dayCardHasUnsavedSets()`, so it can replace state during a guided session.

Do: save guided progress to state after every set, offer resume on relaunch, and defer pulls while a guided session is active. Pass 2 depends on this.

### 2. Removed exercises still appear in Guided mode (confirmed)
`renderDayPreview()` skips exercises where `isExerciseHidden(baseIdx)` is true. `guidedExerciseList()` does not.

### 3. Supabase project is paused (confirmed)
Project `zowownchshnwficvjsgq` reports `INACTIVE`. Sign-in, sync, and account deletion cannot work until it is restored from the dashboard. Free projects pause when idle, so this also needs a plan before App Review and launch.

### 4. Tab bar overlaps the iOS status bar (cause likely, needs a device check)
`.viewtabs-bar` in `style.css` is `position:sticky; top:0` with no `env(safe-area-inset-top)`, while `header` has it. Avoid adding a permanent gap when the bar is not pinned.

## Pass 2 design, already agreed

- One button on the guided screen beside Log Set. It opens a panel listing the session's exercises. Resume returns to the same set.
- Actions: swap, skip, add, and change set count. Reordering is out of scope.
- Proposed, confirm with Tom: pausing stops the session timer but not a running rest timer.
- Every amendment saves to the draft immediately.

## Before App Store submission

- **Apple token revocation.** Earlier notes describe an `apple-token-exchange` edge function for Guideline 5.1.1(v). It is neither in this repo nor deployed, and `delete-account` does not revoke Apple tokens. Check Apple's current requirement and build it if needed.
- **`supabase/functions/delete-account/README.md` is out of date.** It says the function is not deployed. It is active.
- **Database schema is not in the repo.** `sync.js` uses `foundry_state`, `foundry_leaderboard`, `foundry_invite_codes`, `foundry_challenges`, `foundry_challenge_members`, and the RPCs `redeem_invite_code` and `create_challenge`. Notes say `foundry_leaderboard` is missing. Once the project is restored, check which exist, and commit the schema as migrations.
- Privacy policy URL on Netlify needs fixing (carried over).
- Demo account for App Review (carried over). Apple sign-in is the only login, so work out how a reviewer gets in.
- App Store screenshots (carried over).
- Remove the orphaned in-app purchase product in App Store Connect (carried over).

## Later

- Expanded analytics. Earlier notes list insights and body measurements as unbuilt, but both already have code (`renderMeasurements()` in `app.js`, insights styles in `style.css`). Check what exists first.
- Review of the programming by a personal trainer.

## Related

Tiny Tummies is a separate repo that shares the design language. The earlier Foundry PWA prototype is not this codebase and must never overwrite it, because it has no auth or sync.
