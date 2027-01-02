# Foundry Fitness

Tom's personal iOS strength and cardio tracker. It is not for sale. A plain HTML/CSS/JS web app wrapped with Capacitor 8. No framework or bundler. Bundle ID `com.tomgarrett.foundry`.

Backlog and design decisions: read `docs/HANDOVER.md` before starting feature work.

## Rules that prevent real damage

1. **Every push or merge to `main` builds and uploads to TestFlight** (`.github/workflows/ios-build.yml`). Work on a branch and open a PR. Do not push or merge to `main` unless Tom asks. For docs-only commits to `main`, put `[skip ci]` in the message.
2. **Root files are the source; `www/` is what ships.** After any web file change, bump `CACHE_VERSION` in `sw.js`, copy the changed files, and verify (commands below). A new JS file also needs a `<script>` tag in `index.html`, and an entry in `APP_SHELL` in `sw.js`.
3. **Never lose a set.** Set loss has happened twice. In-progress workout data must be saved to `state` as it is entered, never held only in the DOM or a JS variable. Finishing a session and clearing `state.active` must happen in the same save.
4. **localStorage alone is not durable.** iOS evicts it. `storage.js` writes the whole state to localStorage and Capacitor Preferences on every save, and loads the newest. Keep everything in that one `state` object.
5. **`xcodebuild` uses `-project App.xcodeproj`, never `-workspace`.** The project uses SPM, and this has regressed before.
6. **`ios/` is generated in CI and is not in the repo.** Native changes (entitlements, Info.plist, resources) go in the workflow.
7. **Do not recreate the repo or rename the workflow file casually.** `github.run_number` is the App Store build number and must keep rising.
8. **The repo is public.** No secrets, personal data, or `service_role` key. Tom's own training plan and notes stay out of it too.

## Commands

```bash
# Sync root to www (bump CACHE_VERSION in sw.js first)
cp *.js index.html style.css manifest.json www/

# Verify: syntax, then no root/www drift (no output means clean)
for f in *.js; do node --check "$f" || echo "BAD $f"; done
for f in *.js index.html style.css manifest.json; do cmp "$f" "www/$f"; done

# Test www/ in a headless browser (needs Playwright; add words to filter by name)
node tests/run.js

# Preview in a browser (native plugins are absent)
python3 -m http.server 8000
```

Local iOS builds are not possible. Tom's Mac runs Big Sur. GitHub Actions does all building, signing, and uploading, and Tom checks results on his phone through TestFlight.

## File map

| File | Purpose |
|---|---|
| `app.js` | Screens, taps, rest countdown, service worker registration |
| `session.js` | Workout logic: start, log, skip, swap, add, set counts, finish. No DOM |
| `storage.js` | State shape, load, save, migration, history lookups, cardio pace |
| `backup.js` | Backup, restore, automatic iCloud backup, and plan files |
| `plans.js`, `exercise-info.js` | Exercise library, old plan templates (needed by the migration), instructions |
| `build-info.js` | Build date, written by the workflow |
| `notify-bridge.js` | Local notifications |
| `sw-cleanup.js` | Removes stale service workers on native builds |
| `native/` | Our own iCloud plugin, and the script that turns it on in the build |
| `tests/run.js` | Headless browser tests |
| `supabase/` | Old account deletion function. The app no longer uses it |

Scripts are plain globals loaded in the order at the bottom of `index.html`. `STORE_KEY` is `ironPlanData_v3` from an old app name. Do not rename it; that would orphan saved data.

## Product constraints

- Keep it small. Ask before adding a feature.
- No accounts, sync, analytics, or outside requests.
- Write exercise instructions from scratch. Do not copy published text.
- The user is tired and at the gym. Avoid adding decisions or prompts to the training flow.
- Design: SF Pro Rounded (`ui-rounded`), pill controls, flat surfaces, ember orange accent. Dark by default, with light as an option. Use `--ember-ink` for orange text and thin lines, `--ember` for fills.

## Working with Tom

- Be direct. No em dashes in replies or app copy. Use Oxford commas.
- When Tom needs to do something in GitHub, App Store Connect, or the Apple Developer site, link to the exact page.
- Read the current code before editing. Do not assume a function exists; grep for it. A previous session shipped a call to an invented function.
- Permission covers one thing, once. Each merge, build, or database change needs its own yes.
- Edit in place, keep each change small, and show the verification output.
- What Tom sees on the device beats theory. If he says it is broken, investigate.
- Do not call something fixed when only a browser or syntax check has run. Say what still needs checking on the phone.
