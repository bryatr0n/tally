# Tally — project notes for Claude

A daily goal + points + rewards tracker for the owner and his girlfriend. PWA used on iPhones (home-screen app) and laptops.
Built the same way as Shelf (`../Reading Tracker`): vanilla HTML/CSS/JS, no build step, no npm, free to run.

## Workflow

- Deploy = push to `main`; GitHub Pages serves the repo root (planned: `bryatr0n/tally` → https://bryatr0n.github.io/tally/).
  On Windows, `gh` is at `C:\Program Files\GitHub CLI\gh.exe` and not on the Bash PATH.
- Local preview: `python -m http.server 5180`. `.claude/launch.json` (gitignored) has `tally` and `tally-mock-db` configs.
- Shelf and Tally share the `bryatr0n.github.io` origin, so localStorage is shared: every key here starts with `tally.`, and `sw.js` only deletes caches named `tally-*`.

## Files

- `index.html`: markup and dialogs (menu, goals editor, reward editor)
- `app.js`: Today / Rewards / History tabs, points math, editors
- `sync.js`: `window.Store`, a local-first store plus Supabase sync through plain `fetch` (Auth + REST)
- `config.js`: Supabase URL + publishable key (same project as Shelf; public by design, RLS protects data)
- `supabase/setup.sql`: `tally_members` (the allowlist), `tally_items`, RLS, and the last-write-wins trigger
- `dev/mock_server.py`: in-memory fake Supabase for testing
- `sw.js`: offline cache. **Bump `CACHE` and update `SHELL` when adding or renaming app files.**

## Data model

Everything is a row in `tally_items` `{ id, kind, owner, data, deleted, updated_at, modified_at }`. `owner` null = shared.

- `profile:<uid>`: `{ goals: [{ id, icon, name, type: 'check'|'number', target, unit, dir: 'min'|'max', quick }] }`. If it's missing, `DEFAULT_GOALS` applies.
- `entry:<uid>:<YYYY-MM-DD>`: `{ date, values: { goalId: true|number }, goals: <snapshot>, note }`. Today's entry follows the current goals; past entries keep their snapshot.
- `reward:<id>`: `{ title, type: 'reward'|'milestone', points }`. Its owner is the creator, or null for shared.
- `claim:<id>`: `{ rewardId, title, cost, shared, at }`, owned by the claimer. A shared claim costs each person `cost/2`.

Points: 1 per goal met, plus 1 bonus if all are met. Balance = earned − claims. Milestones use lifetime earned points and never spend them.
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
