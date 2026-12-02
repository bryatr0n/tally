# Tally — project notes for Claude

A daily goal + points + rewards tracker for the owner and his girlfriend. PWA used on iPhones (home-screen app) and laptops.
Built the same way as Shelf (`../Reading Tracker`): vanilla HTML/CSS/JS, no build step, no npm, free to run.

## Workflow

- **Every user-facing change gets an entry at the top of `changelog.js`** (shown in ⋯ → Update log). Bump the version: minor for features, patch for fixes. Write it in plain words for Carleigh as well as the owner.
- Deploy = push to `main`; GitHub Pages serves the repo root (planned: `bryatr0n/tally` → https://bryatr0n.github.io/tally/).
  On Windows, `gh` is at `C:\Program Files\GitHub CLI\gh.exe` and not on the Bash PATH.
- Local preview: `python -m http.server 5180`. `.claude/launch.json` (gitignored) has `tally` and `tally-mock-db` configs.
- Shelf and Tally share the `bryatr0n.github.io` origin, so localStorage is shared: every key here starts with `tally.`, and `sw.js` only deletes caches named `tally-*`.

## Files

- `index.html`: markup and dialogs (menu, goals editor, reward editor)
- `app.js`: Today / Rewards / History tabs, points math, editors
- `sync.js`: `window.Store`, a local-first store plus Supabase sync through plain `fetch` (Auth + REST)
- `race.js` / `race.css`: characters and the weekly race. They load after app.js and use its globals.
  - Characters are stored in `profile.data.avatar`, as `{ kind: 'char', color, ears, face, hat }` or `{ kind: 'photo', src }` (a 256px JPEG data URL).
  - The race uses this week's regular pts, Mon–Sun. The finish is 7 × the most goals either person has.
  - The course is seeded from the week's Monday, so both phones see the same map. The season comes from the week's Thursday.
  - "Last seen" positions for the move and lead-change animations are kept per device in `tally.race.strip` / `tally.race.map`.
  - **Profile writes must merge** (`{ ...prev, ... }`): goals and the avatar share the item.
- `changelog.js`: `window.TALLY_CHANGELOG`, newest first. The first entry's version is the app version. `tally.seenVersion` in localStorage drives the "new" dot on ⋯.
- `config.js`: Supabase URL + publishable key (same project as Shelf; public by design, RLS protects data)
- `supabase/setup.sql`: `tally_members` (the allowlist), `tally_items`, RLS, and the last-write-wins trigger
- `dev/mock_server.py`: in-memory fake Supabase for testing. The API key `service` acts as the service role.
- `supabase/functions/tally-push/index.ts`: the push Edge Function. It has no dependencies; Web Push encryption and VAPID signing use WebCrypto.
  - Actions: `remind` (hourly from pg_cron, needs `x-cron-secret`), `bump` (once an hour per person) and `test`.
  - The owner pastes it into the Supabase dashboard editor, so keep it a single file. "Enforce JWT verification" is off; the function checks sign-ins itself.
- `supabase/push.sql`: the `tally_push_subs` and `tally_push_log` tables plus the cron job. The filled-in copy with the secret is in `.secrets/` (gitignored).
- `dev/push_dev_server.mjs` (launch config `tally-push-dev`, port 5175): runs the real function against the mock, with fake phones that verify and decrypt each notification. `dev/push_crypto_test.mjs` checks against the RFC 8291 example.
  - Testing push in the browser also needs `localStorage['tally.devFn'] = 'http://localhost:5175'`. The in-app browser blocks notification permission, so register fake devices through `/_dev/device`.
- `sw.js`: offline cache. **Bump `CACHE` and update `SHELL` when adding or renaming app files.**

## Data model

Everything is a row in `tally_items` `{ id, kind, owner, data, deleted, updated_at, modified_at }`. `owner` null = shared.

- `profile:<uid>`: `{ v: 2, goals: [...] }`. If it's missing, `DEFAULT_GOALS` applies. Profiles without `v: 2` are upgraded on read by `upgradeGoals()`, which fills in the new fields.
  - Every goal: `{ id, icon, name, type: 'check'|'number'|'food', minor }`. `minor` marks an "extra": it earns points, never costs any, and isn't part of a perfect day.
  - `number`: `target, unit, dir: 'min'|'max', quick, stretch (▲ at), floor (−1 at or past)`, or `floorPct` instead (−1 under that % of the target; Water defaults to 75). `floor` wins if both are set.
  - Profiles are now `v: 5`. Older ones are upgraded on read: `upgradeGoals()` fills in only fields that are missing.
    - v4 switches Food's `streak` penalty to `unlogged`.
    - v5 adds `food.groupsNeeded: 4`.
  - Food's penalty `unlogged` is −1 when nothing at all is logged for it (no macro number, no group) on this day and the previous logged day. Missing targets never costs a point.
  - `check`: `penalty: 'none'|'skip'|'streak', rest` (rest days per Mon–Sun week)
  - `food`: `food: { subs: [{ id, name, unit, dir, target }], groups: [names], groupsNeeded }, penalty`.
    - It is met when `groupsNeeded` groups are checked (default 4 of 5). Macros are optional: all set targets met earns ▲.
    - Saved goals without `groupsNeeded` (days before v5) use the old rule, where it's met when every macro target is met.
    - The push function's `doneOrRested` mirrors this, so keep the two in sync and remind the owner to redeploy it.
- `entry:<uid>:<YYYY-MM-DD>`: `{ date, values, goals: <snapshot>, note }`.
  - Values: `true` / `'rest'` for check goals, a number, or `{ subId: number, groups: { name: true } }` for food (`true` = legacy done).
  - Today's entry follows the current goals; past entries keep their snapshot.
- `reward:<id>`: `{ title, type: 'reward'|'milestone', cost: { pts, perfect, exceed } }`. The owner is the creator, or null for shared. Legacy rewards have `points` instead of `cost`; see `costOf()`.
- `void:<YYYY-MM-DD>:<uid>`: one person's vote to void that day, owned by the voter. When every member has a vote (not deleted), the day is void for everyone.
  - `dayPoints()` returns zeros with `voided: true`, and `missedOn` / `unloggedOn` treat it as blank.
  - Voting only works on the current day (`setVoidVote`). The push function skips reminders on voided days and has a `void` action that tells the other person.
- `claim:<id>`: `{ rewardId, title, costs, shared, at }`, owned by the claimer. A shared claim charges **each** person the full `costs`. Legacy claims have a number `cost`; a legacy shared one charged each person `cost/2`.

Points (`dayPoints()`), in three kinds:
- **pts:** +1 per goal or extra met.
- **★ perfect:** 1 per perfect day. Every main goal must be met or rested; a rest day earns no pts.
- **▲ exceed:** 1 per stretch target reached.
- **Penalties (−1 pts, main goals only):**
  - A number at or past its `floor`.
  - A `skip` goal not done (and not rested).
  - A `streak` goal missed when it was also missed on the previous logged day.

Penalties only count once the day is over; today shows them as `pending`. Days with no entry score nothing.
Balance = earned − claims, for each kind. Milestones compare lifetime earned totals (both people combined for shared ones) and never spend anything.
RLS: members read everything. They write only rows they own or shared rows. `is_tally_member()` checks `tally_members`.

## Testing — never against real data

The preview may be signed in to a real account. Use the mock instead:
1. Start `tally-mock-db` (port 5174).
2. On localhost, set `localStorage['tally.devApi'] = 'http://localhost:5174'` and reload. The menu then shows a "test server" badge.
3. Test accounts: `a@`/`b@`/`c@test.local`, password `test1234`. `c` is not a member.
4. Afterwards, sign out and remove `tally.devApi`.

Verify at 375px width and on desktop, in both light and dark.

## iOS / PWA gotchas carried over from Shelf

- Sheets drop from the top on phones, because the iOS keyboard covers fixed bottom elements.
- Tapping the backdrop while typing only dismisses the keyboard.
- `[hidden]` needs `display: none !important`.
- Use `height: fit-content` on dialogs.
- Use `form.elements.title`, not `form.title`. `form.title` is the form's own title attribute.
