-- Tally: one-time database setup.
-- Paste this whole file into Supabase -> SQL Editor -> New query, then click Run.
-- It only adds new "tally_" tables; Shelf's books table is untouched.

-- 1. Who may use Tally. Only people listed here can read or write anything.
create table if not exists public.tally_members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name    text not null
);

-- 2. Everything else: daily logs, goals, rewards, claims. One row per item.
create table if not exists public.tally_items (
  id          text        primary key,
  kind        text        not null,                    -- 'profile' | 'entry' | 'reward' | 'claim'
  owner       uuid        references auth.users (id) on delete cascade, -- null = shared by both
  data        jsonb       not null default '{}'::jsonb,
  deleted     boolean     not null default false,
  updated_at  timestamptz not null,                    -- when it was edited (set by the device)
  modified_at timestamptz not null default now()       -- when the server received it (used for pulling changes)
);

create index if not exists tally_items_modified on public.tally_items (modified_at);

-- Is the signed-in person a Tally member? (security definer so policies can read the list)
create or replace function public.is_tally_member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.tally_members where user_id = auth.uid());
$$;

alter table public.tally_members enable row level security;
alter table public.tally_items   enable row level security;

-- Members can see the member list (to show each other's names). Nobody can change it from the app.
drop policy if exists "members read members" on public.tally_members;
create policy "members read members" on public.tally_members
  for select using (public.is_tally_member());

-- Members can see everything in Tally...
drop policy if exists "members read items" on public.tally_items;
create policy "members read items" on public.tally_items
  for select using (public.is_tally_member());

-- ...but can only write their own items, or shared ones (owner is null).
drop policy if exists "members write own or shared" on public.tally_items;
create policy "members write own or shared" on public.tally_items
  for all
  using      (public.is_tally_member() and (owner = auth.uid() or owner is null))
  with check (public.is_tally_member() and (owner = auth.uid() or owner is null));

-- Stamp server time on every write, and never let an older edit overwrite a newer one.
create or replace function public.tally_items_before_write()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then
    return null; -- incoming copy is older: keep what we have
  end if;
  new.modified_at := clock_timestamp();
  return new;
end;
$$;

drop trigger if exists tally_items_before_write on public.tally_items;
create trigger tally_items_before_write
  before insert or update on public.tally_items
  for each row execute function public.tally_items_before_write();

-- 3. Add the two of you. Create her account first (Authentication -> Users -> Add user,
--    tick "Auto Confirm User"), then put both real emails and names below and run just these lines.
--
-- insert into public.tally_members (user_id, name)
-- select id, 'Bryan' from auth.users where email = 'YOUR-EMAIL-HERE'
-- on conflict (user_id) do update set name = excluded.name;
--
-- insert into public.tally_members (user_id, name)
-- select id, 'HER-NAME' from auth.users where email = 'HER-EMAIL-HERE'
-- on conflict (user_id) do update set name = excluded.name;
