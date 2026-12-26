-- Will It Stop?: the first and only migration (SPEC section 5). It holds the whole schema and the contract of every
-- function a later page reads, because a migration after the first deploy needs the owner's yes. Milestone 1a
-- releases it; the page uses none of it until milestone 2 (the crowd counts) and milestone 5 (sign-in, history,
-- admin). Applied by the Deploy workflow (deploy/target.yml `supabase: true`) through
-- `node platform/supabase-admin.mjs migrate will-it-stop`, then the schema is exposed and check-schema runs. It
-- creates, alters, grants and revokes only in app_will_it_stop; its functions read auth.users, platform.admins and
-- platform.profiles and write nothing outside this schema. It creates no extension. Written to run twice: an applied
-- file never changes.
--
-- What decides what:
--   * `people`: when a signed-in person first and last used the app. They read their own row; only touch_person()
--     writes it (security definer, empty search_path).
--   * `results`: a signed-in person's saved bets. They select, insert and delete their own rows (row level security
--     and the grants); there is no update. The insert policy keeps `day` from 2026-12-01 to tomorrow (UTC).
--     The rows one person can hold are bounded by the game's own rules (S3-2, build/DECISIONS.md D-9):
--       - a program is bet in "More programs" once: unique (user_id, puzzle_id) where mode = 'more' (5,000 at most);
--       - a day has five programs: results_daily_limit refuses a sixth `daily` row for one (user_id, day) with
--         SQLSTATE P0001, message `daily_limit`. It takes a per-person-and-day advisory lock first, then lets a
--         repeat of a saved row through to the unique key (23505, or nothing with `on conflict do nothing`), then
--         counts; two inserts at once cannot both pass the count (knowledge, 2026-12-26).
--     So one person holds at most 5 daily rows a day of the window plus 5,000 "more" rows.
--   * `tallies`: two crowd counts per program, with nothing about who bet. Row level security on and no policy: no
--     direct access; record_bet() and puzzle_tally() (anon and authenticated) and admin_tallies() reach it.
--   * `anon` has usage on the schema and execute on record_bet and puzzle_tally, nothing else; `authenticated` has
--     exactly the grants of section 5.
-- test/schema.test.ts checks all of it on Postgres (PGlite) with Supabase's stand-ins; test/schema-race.test.ts runs
-- the concurrent cases on a real Postgres.

create schema if not exists app_will_it_stop;
comment on schema app_will_it_stop is 'Will It Stop?: crowd counts per program, and signed-in players'' saved bets and visits; dropping the schema retires the app.';

-- ---------------------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------------------

create table if not exists app_will_it_stop.people (
  user_id uuid not null references auth.users(id) on delete cascade,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  constraint people_pkey primary key (user_id)
);
comment on table app_will_it_stop.people is 'When a signed-in person first and last used the app. Written only by touch_person().';

create table if not exists app_will_it_stop.results (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day date not null,
  puzzle_id integer not null constraint results_puzzle_check check (puzzle_id between 1 and 5000),
  mode text not null constraint results_mode_check check (mode in ('daily', 'more')),
  side text not null constraint results_side_check check (side in ('stops', 'forever')),
  stake integer not null constraint results_stake_check check (stake in (0, 10, 25, 50)),
  bonus text constraint results_bonus_check check (bonus in ('short', 'middle', 'long', 'circle', 'grows')),
  correct boolean not null,
  bonus_correct boolean,
  chips_delta integer not null constraint results_chips_check check (chips_delta between -50 and 60),
  created_at timestamptz not null default now(),
  constraint results_pkey primary key (id),
  constraint results_once unique (user_id, mode, day, puzzle_id)
);
comment on table app_will_it_stop.results is 'A signed-in player''s saved bet on a bank program (daily or "More programs"). At most 5 daily rows per person and day, and one "more" row per person and program.';

-- A program is bet in "More programs" once per person (SPEC AC-30, AC-31).
create unique index if not exists results_more_once on app_will_it_stop.results (user_id, puzzle_id) where mode = 'more';

create table if not exists app_will_it_stop.tallies (
  puzzle_id integer not null constraint tallies_puzzle_check check (puzzle_id between 1 and 5000),
  stops bigint not null default 0,
  forever bigint not null default 0,
  constraint tallies_pkey primary key (puzzle_id)
);
comment on table app_will_it_stop.tallies is 'The crowd''s bets per program: how many said it stops and how many said it never stops. Nothing about who bet.';

alter table app_will_it_stop.people enable row level security;
alter table app_will_it_stop.results enable row level security;
alter table app_will_it_stop.tallies enable row level security;

-- ---------------------------------------------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------------------------------------------

drop policy if exists people_select_own on app_will_it_stop.people;
create policy people_select_own on app_will_it_stop.people for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists results_select_own on app_will_it_stop.results;
create policy results_select_own on app_will_it_stop.results for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists results_insert_own on app_will_it_stop.results;
create policy results_insert_own on app_will_it_stop.results for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and day >= date '2026-12-01'
    and day <= (now() at time zone 'utc')::date + 1
  );
drop policy if exists results_delete_own on app_will_it_stop.results;
create policy results_delete_own on app_will_it_stop.results for delete to authenticated
  using (user_id = (select auth.uid()));

-- tallies: no policy. Only the security definer functions below reach it.

-- ---------------------------------------------------------------------------------------------------------------
-- Five daily rows a day (S3-2)
-- ---------------------------------------------------------------------------------------------------------------

-- Runs as the caller (not security definer), so the counts see only rows the caller may read: their own, or every
-- row for the database owner; a row sent with another person's id counts 0 here and row level security refuses it.
-- The order: lock, then let a repeat of a saved row through to the unique key, then count (a repeat that committed
-- while this insert waited is visible after the lock). Rows inserted earlier in the same statement are counted.
create or replace function app_will_it_stop.results_daily_limit() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.mode <> 'daily' then
    return new;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('app_will_it_stop.results:' || new.user_id::text || ':' || new.day::text, 0));
  if exists (
    select 1 from app_will_it_stop.results r
    where r.user_id = new.user_id and r.mode = 'daily' and r.day = new.day and r.puzzle_id = new.puzzle_id
  ) then
    return new;
  end if;
  if (select count(*) from app_will_it_stop.results r
      where r.user_id = new.user_id and r.mode = 'daily' and r.day = new.day) >= 5 then
    raise exception 'daily_limit' using errcode = 'P0001',
      hint = 'A day has five programs: this person already has five saved daily bets for that day.';
  end if;
  return new;
end $$;

drop trigger if exists results_daily_limit on app_will_it_stop.results;
create trigger results_daily_limit before insert on app_will_it_stop.results
  for each row execute function app_will_it_stop.results_daily_limit();

-- ---------------------------------------------------------------------------------------------------------------
-- Functions (the contract of section 5)
-- ---------------------------------------------------------------------------------------------------------------

-- Adds one bet to a program's crowd count and returns the counts after it; makes the program's row if it has none.
-- 22023 for a program outside 1 to 5000 (or null) and a side other than 'stops' or 'forever'.
create or replace function app_will_it_stop.record_bet(puzzle integer, side text)
returns table (stops bigint, forever bigint)
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if puzzle is null or puzzle < 1 or puzzle > 5000 then
    raise exception 'bad_puzzle' using errcode = '22023';
  end if;
  if side is null or side not in ('stops', 'forever') then
    raise exception 'bad_side' using errcode = '22023';
  end if;
  return query
    insert into app_will_it_stop.tallies as t (puzzle_id, stops, forever)
    values (puzzle, case when side = 'stops' then 1 else 0 end, case when side = 'forever' then 1 else 0 end)
    on conflict (puzzle_id) do update set stops = t.stops + excluded.stops, forever = t.forever + excluded.forever
    returning t.stops, t.forever;
end $$;

-- A program's crowd counts, (0, 0) for a program never bet. 22023 for a program outside 1 to 5000 (or null).
create or replace function app_will_it_stop.puzzle_tally(puzzle integer)
returns table (stops bigint, forever bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if puzzle is null or puzzle < 1 or puzzle > 5000 then
    raise exception 'bad_puzzle' using errcode = '22023';
  end if;
  return query
    select coalesce(max(t.stops), 0)::bigint, coalesce(max(t.forever), 0)::bigint
    from app_will_it_stop.tallies t where t.puzzle_id = puzzle;
end $$;

-- Makes the caller's people row (first_seen and last_seen now), or moves last_seen. Returns nothing.
create or replace function app_will_it_stop.touch_person() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  insert into app_will_it_stop.people as p (user_id, first_seen, last_seen) values (me, now(), now())
  on conflict (user_id) do update set last_seen = now();
end $$;

-- For admins: one object per people row, newest first_seen first (then user_id), at most 2,000; [] when none.
-- days_played counts the different days of the person's daily rows; bets counts all their rows. 42501 not_admin
-- for anyone not in platform.admins.
create or replace function app_will_it_stop.admin_users() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from platform.admins a where a.user_id = auth.uid()) then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'user_id', x.user_id::text,
        'email', x.email,
        'display_name', x.display_name,
        'first_seen', pg_catalog.to_jsonb(x.first_seen) #>> '{}',
        'last_seen', pg_catalog.to_jsonb(x.last_seen) #>> '{}',
        'days_played', x.days_played,
        'bets', x.bets
      ) order by x.first_seen desc, x.user_id)
    from (
      select p.user_id, u.email::text as email, pr.display_name::text as display_name, p.first_seen, p.last_seen,
        (select count(distinct r.day) from app_will_it_stop.results r where r.user_id = p.user_id and r.mode = 'daily')::integer as days_played,
        (select count(*) from app_will_it_stop.results r where r.user_id = p.user_id)::integer as bets
      from app_will_it_stop.people p
        left join auth.users u on u.id = p.user_id
        left join platform.profiles pr on pr.id = p.user_id
      order by p.first_seen desc, p.user_id
      limit 2000
    ) x
  ), '[]'::jsonb);
end $$;

-- For admins: people, people first seen in the last 7 x 24 hours, saved bets, and the crowd's bets (0 when none).
create or replace function app_will_it_stop.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from platform.admins a where a.user_id = auth.uid()) then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  return pg_catalog.jsonb_build_object(
    'people', (select count(*) from app_will_it_stop.people)::integer,
    'new_7_days', (select count(*) from app_will_it_stop.people p where p.first_seen >= now() - interval '168 hours')::integer,
    'saved_bets', (select count(*) from app_will_it_stop.results)::integer,
    'crowd_bets', (select coalesce(sum(t.stops + t.forever), 0) from app_will_it_stop.tallies t)::bigint
  );
end $$;

-- For admins: every tallies row by puzzle_id; [] when none.
create or replace function app_will_it_stop.admin_tallies() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from platform.admins a where a.user_id = auth.uid()) then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('puzzle_id', t.puzzle_id, 'stops', t.stops, 'forever', t.forever) order by t.puzzle_id)
    from app_will_it_stop.tallies t
  ), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Grants. Everything is revoked first (the shared project may have default privileges, and every new function is
-- executable by PUBLIC), then only what section 5 names is granted.
-- ---------------------------------------------------------------------------------------------------------------

revoke all on schema app_will_it_stop from public, anon, authenticated;
revoke all on all tables in schema app_will_it_stop from public, anon, authenticated;
revoke all on all functions in schema app_will_it_stop from public, anon, authenticated;
grant usage on schema app_will_it_stop to anon, authenticated;

grant select on app_will_it_stop.people to authenticated;
grant select, insert, delete on app_will_it_stop.results to authenticated;

grant execute on function app_will_it_stop.record_bet(integer, text) to anon, authenticated;
grant execute on function app_will_it_stop.puzzle_tally(integer) to anon, authenticated;
grant execute on function app_will_it_stop.touch_person() to authenticated;
grant execute on function app_will_it_stop.admin_users() to authenticated;
grant execute on function app_will_it_stop.admin_stats() to authenticated;
grant execute on function app_will_it_stop.admin_tallies() to authenticated;
