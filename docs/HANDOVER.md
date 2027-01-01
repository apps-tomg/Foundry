# Handover

Updated 31 December 2026, for the personal rebuild.

## Where things stand

Foundry is now a personal tracker, with a new interface on top of the existing data. The design and its reasons are in `docs/superpowers/specs/2026-12-31-personal-rebuild-design.md`.

Both old "Fix first" items are resolved by the rebuild. Every logged set is saved at once in `state.active`, and a workout only includes exercises in the plan.

## Next, agreed with Tom on 1 January 2027

Start after Tom has used the app for a real session, in a new chat. Ship as one build, and add nothing else until then. Ask before merging.

1. Edit and delete saved workouts and cardio entries from History, with Undo.
2. Support the iPhone's text size. `style.css` ignores it today. Check every screen at 320 points wide with large text.
3. Make cardio days on the calendar easier to see (2.1 to 1 against the background now), and tell them apart from lifting days by more than colour.
4. Keep the IPA artifact for 3 days instead of 90. The repo is public, so others can download it.

## Added since the design

- Rep ranges, such as 8 to 12. The app suggests more weight once every set reaches the top of the range.
- "Next plate" weight steps for cable stacks made of 10 lb plates and labelled in kg (27, 32, 36, 41).
- A note for each exercise in a session, shown again next time.
- Plan files. Load a `foundry-plan` JSON file from Settings to replace the plan without touching history. The format is in `backup.js`.
- Exercises are removed with a button in the editor. The mockups had a swipe.

## Check on the phone

The tests run in a headless browser with mocked native plugins. These need a real iPhone:

- Old history is there after updating.
- Force-quit mid-workout, reopen, and resume.
- Rest alert with the phone locked, and haptics.
- Backup through the share sheet, and loading a file.
- Spacing around the status bar and home indicator.

## Known dates

- TestFlight builds expire after 90 days. Today shows a reminder for the last 14.
- From April 2027, uploads need Xcode 27, so the build runs on GitHub's `xcode-27` image. Apps built with it only open if they use the scene lifecycle, which needs Capacitor 8.5 or later. Do not downgrade it.

## Loose ends

- The Supabase project `zowownchshnwficvjsgq` is no longer used. It may still hold old account data. Delete it only if Tom asks.
- `privacy.html` describes the old app.
- Photos, bodyweight, and other old records are kept in the data but not shown.
