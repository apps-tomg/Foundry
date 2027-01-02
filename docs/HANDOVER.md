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
- **Colours.** `settings.look` is dark (default), light, or auto. Ignore `settings.theme`, which is from the old app.
- **Notes.** The workout screen shows today's note for the exercise, or else the latest one, in two lines at most.
- **Finish screen.** Compares each lift with the last time that workout was done, and marks new bests (`sessionReport()`).
- **Daily summary.** The PIN and the day's plan open by themselves on the first open of each day (`dailySummary()`). Skipped during a workout, or once one is logged that day. Tom asked for this, so it is the one exception to showing no prompts.
- **5-week blocks.** `state.blocks` holds only an id and a start date (a Monday). The table and summary are worked out from saved workouts each time, so moving or deleting a block never changes a workout.
- **Joined lifts.** `state.joined` maps a lift's name to the name it is shown under. Saved workouts keep their original names, so separating is always possible. Use `liftHistory()` and `liftName()`, never `session.lifts[name]`, to look up history.
- **Forgotten sets.** A saved workout can gain a set or an exercise from its edit sheet. Its date still cannot be changed.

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

## Agreed next steps (January 2027)

Tom starts training on 4 January. The finish screen was built before then. The rest follow in this order after a few sessions, fixing his gym notes along the way:

1. **Finish screen:** built, see above.
2. **Automatic iCloud backup:** written, waiting on the Apple set-up below. Backup, not sync. The phone stays the only live copy.
3. **Rest timer on the Lock Screen and Dynamic Island** (Live Activity).
4. **Apple Watch logging.** He wears one at the gym. Still to confirm: whether he would rather log on it than on the phone. One device owns a workout at a time, and the watch must save every set itself before sending it to the phone.

Items 2 to 4 need native Swift parts, added by the workflow because `ios/` is generated. Items 3 and 4 need their own app IDs and provisioning profiles, and item 2 needs the iCloud capability.

### iCloud backup

- **App side:** `autoBackup()` in `backup.js` writes one file a day to Foundry's folder in iCloud Drive, after each workout or cardio entry, when the app goes to the background, and when it opens. Keeps the newest 10, and the first of each month. File names carry `state.backupId`, so a reinstalled app never touches older copies.
- **Native side:** `native/icloud-backup/` is a local Capacitor plugin, listed in `package.json`. It cannot be compiled outside GitHub's Mac.
- **Build side:** `native/setup-icloud.py` adds the entitlements only if the provisioning profile includes `iCloud.com.tomgarrett.foundry`. Otherwise the build still works, and the app hides the feature (`CLOUD_BUILD`).
- **Apple set-up, by Tom:** create that iCloud container, turn on iCloud for the app ID and tick the container, regenerate "Foundry App Store Profile" under the same name, and replace the `IOS_PROVISION_PROFILE_BASE64` secret.

Decided against: a full Swift rewrite, iCloud sync, muscle volume, estimated one-rep max, plateau alerts, extra set types, streaks, photos, measurements, and a custom dashboard. Apple Health waits, apart from anything the watch app needs.
