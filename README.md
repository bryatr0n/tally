# Tally — daily goals and rewards for two

An installable web app (PWA) for two people to log six daily goals, earn points, and spend them on rewards.
Plain HTML/CSS/JS, no build step. Data syncs through the same Supabase project as Shelf.

## How points work

- 1 point for each goal you meet that day, plus 1 bonus point when you meet every goal (7 a day with 6 goals).
- **Rewards** cost points. Personal rewards come out of your own points. Shared rewards cost each of you half.
- **Milestones** are totals to reach (for example 500 points together). Reaching one doesn't spend anything.
- You can both see each other's days, points and rewards. Each of you can only edit your own logs and personal rewards; shared rewards are editable by both.
- Goals are per person and editable in ⋯ → My goals. Past days keep the goals they were logged with.

## One-time setup

1. **Database:** open the Supabase dashboard for Shelf's project → SQL Editor → New query. Paste all of `supabase/setup.sql` and click Run.
2. **Her account:** Authentication → Users → Add user → Create new user. Enter her email and a temporary password, and tick **Auto Confirm User**.
   (New sign-ups stay disabled, so nobody else can make an account.)
3. **Member list:** in the SQL Editor, run the two `insert` statements at the bottom of `setup.sql` with your real emails and names (remove the `--` first).
4. **Hosting:** push this folder to a GitHub repo (e.g. `bryatr0n/tally`) and turn on GitHub Pages from `main` / root.
   It will be at `https://bryatr0n.github.io/tally/`.
5. On each phone, open the site in Safari → Share → **Add to Home Screen**, then sign in. She can change her password in ⋯ → Change password.

## Run locally

```
python -m http.server 5180
```

Then open http://localhost:5180.

To test without touching real data, run `python dev/mock_server.py` and follow the instructions at the top of that file.
