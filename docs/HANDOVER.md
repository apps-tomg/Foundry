# Handover

Updated 31 December 2026, for the personal rebuild.

## Where things stand

Foundry is now a personal tracker, with a new interface on top of the existing data. The design and its reasons are in `docs/superpowers/specs/2026-12-31-personal-rebuild-design.md`.

Both old "Fix first" items are resolved by the rebuild. Every logged set is saved at once in `state.active`, and a workout only includes exercises in the plan.

## Built on 1 January 2027, not yet checked on the phone

- **Edit and delete history.** Tap a day on the calendar, or a row on a lift or activity page, then Edit. Every change offers Undo.
- **Text size.** `style.css` uses rem, and `fitText()` in `app.js` scales it from the iPhone's text size, from standard up to 130%. It also sets the `short` and `narrow` classes that replaced the size media queries. Use rem for new sizes.
- **Calendar.** A filled day is lifting, and a line under the date is cardio. A day can have both.
- **Build files** are kept for 3 days.
- **Gym PIN.** Set in Settings, stored in `state.settings.gymPin`, and shown from a button on Today and the finished screen. Never put the real PIN in the repo.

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
- Text size: change it in iPhone Settings, then return to Foundry. It should resize without a restart.

## Known dates

- TestFlight builds expire after 90 days. Today shows a reminder for the last 14.
- From April 2027, uploads need Xcode 27, so the build runs on GitHub's `xcode-27` image. Apps built with it only open if they use the scene lifecycle, which needs Capacitor 8.5 or later. Do not downgrade it.

## Loose ends

- The Supabase project `zowownchshnwficvjsgq` is no longer used. It may still hold old account data. Delete it only if Tom asks.
- `privacy.html` describes the old app.
- Photos, bodyweight, and other old records are kept in the data but not shown.
