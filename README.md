# Tally — daily goals and rewards for two

An installable web app (PWA) for two people to log six daily goals, earn points, and spend them on rewards.
Plain HTML/CSS/JS, no build step. Data syncs through the same Supabase project as Shelf.

## How points work

- **Points:** 1 for each goal (or extra) you meet that day.
- **★ Perfect day:** 1 when every main goal is met. A gym rest day keeps a perfect day alive but earns no point.
- **▲ Exceed:** 1 for each stretch target you reach (e.g. 8+ hours of sleep, 10k+ steps).
- **Penalties:** −1 for landing on or past a floor (e.g. 5 hours of sleep or less), skipping the gym without a rest day, missing Bible two or more days in a row, logging less than 75% of your water goal, or logging nothing at all for Food two or more days in a row (missing macro targets never costs a point). They settle when the day ends; days with nothing logged never cost anything.
- **Extras** (reading, stretching…) earn points but never cost any and don't affect a perfect day.
- **Rewards** cost any mix of points, ★ and ▲. For shared rewards, each of you pays the full cost from your own points, so one can't carry the other.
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

## Push notifications (one-time setup)

A daily 8 pm reminder (if nothing is logged or main goals are left) and a 👋 Bump button. It's free: a Supabase Edge Function sends the notifications, and Supabase's built-in scheduler runs it every hour.
The keys are already generated in `.secrets/push-keys.txt`. That folder is gitignored, so never commit it.

1. **Create the function.** In the Supabase dashboard: Edge Functions → Deploy a new function → Via Editor.
   - Name it exactly `tally-push`.
   - Replace the sample code with all of `supabase/functions/tally-push/index.ts`, then click Deploy.
   - Open the function's **Details** and turn **off** "Enforce JWT verification". The function checks sign-ins itself, and the hourly scheduler doesn't send a sign-in.
2. **Add the secrets.** Edge Functions → Secrets → add the three lines from `.secrets/push-keys.txt`: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `CRON_SECRET`.
3. **Set up the database and the schedule.** SQL Editor → New query → paste all of `.secrets/push-setup.sql` → Run.
   This is `supabase/push.sql` with your `CRON_SECRET` already filled in.
4. **Publish the app update** (push to `main`).
5. **On each phone or computer:** open Tally (on iPhone, from the Home Screen), then ⋯ → Notifications → **Turn on notifications** → Allow → **Send a test**.

If "Send a test" reports a problem, look at Edge Functions → tally-push → Logs.
If the log mentions the database, add one more secret: `TALLY_SERVICE_KEY` = the **secret** key from Project Settings → API Keys.

## Run locally

```
python -m http.server 5180
```

Then open http://localhost:5180.

To test without touching real data, run `python dev/mock_server.py` and follow the instructions at the top of that file.
For notifications, also run `node --experimental-strip-types dev/push_dev_server.mjs`. It runs the real function against the mock, with fake phones; see the top of the file.
`node --experimental-strip-types dev/push_crypto_test.mjs` checks the encryption against the Web Push standard's worked example.
