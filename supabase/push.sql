-- Tally push notifications: one-time database setup.
-- Use the filled-in copy at .secrets/push-setup.sql (it has your CRON_SECRET in it),
-- or replace REPLACE_WITH_CRON_SECRET below with the same value you saved as the function's CRON_SECRET.
-- Supabase -> SQL Editor -> New query -> paste -> Run.

-- 1. Each device that turned notifications on.
create table if not exists public.tally_push_subs (
  endpoint    text        primary key,
  user_id     uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  keys        jsonb       not null,               -- { p256dh, auth } from the browser
  tz          text        not null default 'America/Chicago',
  remind_hour int         not null default 20,    -- local hour for the daily reminder; -1 = off
  updated_at  timestamptz not null default now()
);

alter table public.tally_push_subs enable row level security;

drop policy if exists "own devices" on public.tally_push_subs;
create policy "own devices" on public.tally_push_subs
  for all
  using      (user_id = auth.uid() and public.is_tally_member())
  with check (user_id = auth.uid() and public.is_tally_member());

-- 2. What was sent, so reminders go out once a day and bumps once an hour.
--    Only the server function reads or writes this (RLS on, no policies).
create table if not exists public.tally_push_log (
  id        bigserial   primary key,
  kind      text        not null,   -- 'remind' | 'bump'
  from_user uuid,
  to_user   uuid        not null,
  day       date,
  at        timestamptz not null default now()
);
create index if not exists tally_push_log_lookup on public.tally_push_log (kind, to_user, at desc);
alter table public.tally_push_log enable row level security;

-- 3. Every hour on the hour, ask the function to send any reminders that are due.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('tally-reminders') where exists (select 1 from cron.job where jobname = 'tally-reminders');
select cron.schedule(
  'tally-reminders',
  '0 * * * *',
  $$
  select net.http_post(
    url     := 'https://okulbhuuncbbqlcutrcn.supabase.co/functions/v1/tally-push',
    headers := '{"Content-Type": "application/json", "x-cron-secret": "REPLACE_WITH_CRON_SECRET"}'::jsonb,
    body    := '{"action": "remind"}'::jsonb
  );
  $$
);
