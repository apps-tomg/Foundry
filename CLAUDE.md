# Foundry Fitness

Paid iOS strength-training app. One-time purchase, no subscriptions, ever. A plain HTML/CSS/JS web app wrapped with Capacitor 8. No framework, bundler, or test suite. Bundle ID `com.tomgarrett.foundry`.

Backlog and design decisions: read `docs/HANDOVER.md` before starting feature work.

## Rules that prevent real damage

1. **Every push or merge to `main` builds and uploads to TestFlight** (`.github/workflows/ios-build.yml`). Work on a branch and open a PR. Do not push or merge to `main` unless Tom asks. For docs-only commits to `main`, put `[skip ci]` in the message.
2. **Root files are the source; `www/` is what ships.** After any web file change, bump `CACHE_VERSION` in `sw.js`, copy the changed files, and verify (commands below). A new JS file also needs a `<script>` tag in `index.html`, and an entry in `APP_SHELL` in `sw.js`.
3. **Never lose a set.** Set loss has happened twice. In-progress workout data must be saved to `state` as it is entered, never held only in the DOM or a JS variable. A cloud pull must never replace state mid-workout.
4. **localStorage alone is not durable.** iOS evicts it. `storage.js` mirrors keys in `DURABLE_KEYS` to Capacitor Preferences. Add any new persistent key to that list.
5. **`xcodebuild` uses `-project App.xcodeproj`, never `-workspace`.** The project uses SPM, and this has regressed before.
6. **`ios/` is generated in CI and is not in the repo.** Native changes (entitlements, Info.plist, resources) go in the workflow.
7. **Do not recreate the repo or rename the workflow file casually.** `github.run_number` is the App Store build number and must keep rising.
8. **The repo is public.** No secrets, personal data, or `service_role` key. The Supabase anon key in `config.js` is meant to be public; row level security protects the data.

## Commands

```bash
# Sync root to www (bump CACHE_VERSION in sw.js first)
cp *.js index.html style.css manifest.json www/

# Verify: syntax, then no root/www drift (no output means clean)
for f in *.js; do node --check "$f" || echo "BAD $f"; done
for f in *.js index.html style.css manifest.json; do cmp "$f" "www/$f"; done

# Preview in a browser (native plugins are absent; Apple sign-in will not work)
python3 -m http.server 8000
```

Local iOS builds are not possible. Tom's Mac runs Big Sur. GitHub Actions does all building, signing, and uploading, and Tom checks results on his phone through TestFlight.

## File map

| File | Purpose |
|---|---|
| `app.js` | UI, all views, drafts, guided mode, onboarding, Apple sign-in |
| `storage.js` | State shape, load/save, migrations, durable mirror, training calculations |
| `sync.js` | Supabase REST sync, friends, challenges, account deletion |
| `plans.js`, `exercise-info.js` | Training plans, exercise instructions |
| `charts.js` | Charts |
| `health-bridge.js`, `notify-bridge.js` | Apple Health (read-only), local notifications |
| `sw-cleanup.js` | Removes stale service workers on native builds |
| `supabase/functions/` | Edge functions, deployed by a manual workflow |

Scripts are plain globals loaded in the order at the bottom of `index.html`. `STORE_KEY` is `ironPlanData_v3` from an old app name. Do not rename it; that would orphan saved data.

## Product constraints

- No subscriptions, and no financial forfeits.
- Nutrition and health features record only. NHS references are gentle reminders, not advice.
- Apple Health is read-only.
- Alcohol calories are shown for information, never added to totals automatically.
- Write exercise instructions from scratch. Do not copy published text.
- The user is tired and at the gym. Avoid adding decisions or prompts to the training flow.
- Design: SF Pro Rounded (`ui-rounded`), pill controls, flat surfaces, shadows in light mode only, ember orange accent.

## Working with Tom

- Be direct. No em dashes in replies or app copy. Use Oxford commas.
- Read the current code before editing. Do not assume a function exists; grep for it. A previous session shipped a call to an invented function.
- Edit in place, keep each change small, and show the verification output.
- What Tom sees on the device beats theory. If he says it is broken, investigate.
- Do not call something fixed when only a browser or syntax check has run. Say what still needs checking on the phone.
