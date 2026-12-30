-- Two Losing Games: the first and only migration (SPEC section 6). It holds the whole schema and the contract of
-- every function a later page reads, because a migration after the first deploy needs the owner's yes. Milestone 1
-- releases it; the page uses none of it until milestone 4. Applied by the Deploy workflow (deploy/target.yml
-- `supabase: true`) through `node platform/supabase-admin.mjs migrate two-losing-games`, then the schema is exposed
-- and check-schema runs. It creates, alters, grants and revokes only in app_two_losing_games; its functions read
-- auth.users, platform.admins and platform.profiles and write nothing outside this schema. It creates no extension.
-- Written to run twice: an applied file never changes.
--
-- What decides what:
--   * `patterns` holds a signed-in person's strategy forms: they read, add and delete their own rows (row level
--     security and the grants); there is no update. `patterns_limit`, a plain trigger function (it runs as the caller,
--     so it sees only the caller's rows), refuses a person's 501st different pattern with P0001 `pattern limit`. It
--     takes a per-person advisory lock first, so two inserts at once cannot both pass the count, then lets a repeat of
--     a saved pattern through, so that `insert ... on conflict do nothing` stays a no-op at the cap (S2-7: a BEFORE
--     INSERT trigger runs before `on conflict` decides), then counts.
--   * `visits` holds when a person first and last used the app signed in. They read their own row; only
--     touch_visit() and delete_my_data() write it (security definer, search_path empty).
--   * `anon` has nothing here; `authenticated` has exactly the grants of section 6.
-- test/schema.test.ts checks all of it on Postgres (PGlite) with Supabase's stand-ins; test/schema-race.test.ts runs
-- two inserts at once on a real Postgres.

create schema if not exists app_two_losing_games;
comment on schema app_two_losing_games is 'Two Losing Games: the patterns a signed-in player tried and when they first and last used the app; dropping the schema retires the app.';

-- ---------------------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------------------

create table if not exists app_two_losing_games.patterns (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  pattern text not null constraint patterns_pattern_check check (pattern ~ '^[AB]{1,20}$'),
  created_at timestamptz not null default now(),
  constraint patterns_pkey primary key (user_id, pattern)
);
comment on table app_two_losing_games.patterns is 'A pattern a signed-in player tried, as its strategy form; at most 500 per person (patterns_limit). The goals are computed from this list.';

create table if not exists app_two_losing_games.visits (
  user_id uuid not null references auth.users(id) on delete cascade,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  constraint visits_pkey primary key (user_id)
);
comment on table app_two_losing_games.visits is 'When a person first and last used the app signed in. Written only by touch_visit() and delete_my_data().';

alter table app_two_losing_games.patterns enable row level security;
alter table app_two_losing_games.visits enable row level security;

-- ---------------------------------------------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------------------------------------------

drop policy if exists patterns_select_own on app_two_losing_games.patterns;
create policy patterns_select_own on app_two_losing_games.patterns for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists patterns_insert_own on app_two_losing_games.patterns;
create policy patterns_insert_own on app_two_losing_games.patterns for insert to authenticated
  with check (user_id = (select auth.uid()));
drop policy if exists patterns_delete_own on app_two_losing_games.patterns;
create policy patterns_delete_own on app_two_losing_games.patterns for delete to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists visits_select_own on app_two_losing_games.visits;
create policy visits_select_own on app_two_losing_games.visits for select to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------------------------------------------
-- The 500 limit
-- ---------------------------------------------------------------------------------------------------------------

-- Runs as the caller (not security definer), so the counts see only rows the caller may read: their own, or every
-- row for the database owner. It takes the person's lock first, then lets a repeat of a saved pattern through to the
-- primary key (so that `on conflict do nothing` decides it and a repeat at the cap is never refused), then counts.
-- Every insert of the person, a repeat included, holds the lock until it commits: a repeat that waits on a delete
-- still in progress therefore cannot let a new pattern past the count (review R1.1-1).
create or replace function app_two_losing_games.patterns_limit() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('app_two_losing_games.patterns:' || new.user_id::text, 0));
  if exists (select 1 from app_two_losing_games.patterns p where p.user_id = new.user_id and p.pattern = new.pattern) then
    return new;
  end if;
  if (select count(*) from app_two_losing_games.patterns p where p.user_id = new.user_id) >= 500 then
    raise exception 'pattern limit' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists patterns_limit on app_two_losing_games.patterns;
create trigger patterns_limit before insert on app_two_losing_games.patterns
  for each row execute function app_two_losing_games.patterns_limit();

-- ---------------------------------------------------------------------------------------------------------------
-- Functions (the contract of section 6)
-- ---------------------------------------------------------------------------------------------------------------

-- Records a signed-in visit: the first one sets first_seen and last_seen; later ones move last_seen at most once an
-- hour and never change first_seen. Returns nothing.
create or replace function app_two_losing_games.touch_visit() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  insert into app_two_losing_games.visits as v (user_id) values (me)
  on conflict (user_id) do update set last_seen = now()
    where v.last_seen <= now() - interval '1 hour';
end $$;

-- True when the caller is a HintWise admin, false otherwise (never null).
create or replace function app_two_losing_games.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (select 1 from platform.admins a where a.user_id = auth.uid())
$$;

-- Deletes the caller's patterns and visit, and returns how many patterns it deleted. The HintWise account stays.
create or replace function app_two_losing_games.delete_my_data() returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  n integer;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  delete from app_two_losing_games.patterns p where p.user_id = me;
  get diagnostics n = row_count;
  delete from app_two_losing_games.visits v where v.user_id = me;
  return n;
end $$;

-- For admins: one row for each person with a visit or a pattern, with how many patterns are saved (never which),
-- newest first seen first (people with patterns and no visit last), at most 2,000 rows. 42501 for anyone else.
create or replace function app_two_losing_games.admin_users()
returns table (email text, name text, first_seen timestamptz, last_seen timestamptz, patterns integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app_two_losing_games.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return query
    with people as (
      select v.user_id from app_two_losing_games.visits v
      union
      select p.user_id from app_two_losing_games.patterns p
    )
    select u.email::text,
      coalesce(nullif(pr.display_name, ''), nullif(u.raw_user_meta_data ->> 'full_name', ''))::text,
      v.first_seen,
      v.last_seen,
      (select count(*) from app_two_losing_games.patterns p where p.user_id = pe.user_id)::integer
    from people pe
      join auth.users u on u.id = pe.user_id
      left join app_two_losing_games.visits v on v.user_id = pe.user_id
      left join platform.profiles pr on pr.id = pe.user_id
    order by v.first_seen desc nulls last, u.email, pe.user_id
    limit 2000;
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Grants. Everything is revoked first (the shared project may have default privileges), then only what section 6
-- names is granted: select, insert and delete on patterns; select on visits; execute on the four functions.
-- ---------------------------------------------------------------------------------------------------------------

revoke all on schema app_two_losing_games from public, anon, authenticated;
revoke all on all tables in schema app_two_losing_games from public, anon, authenticated;
revoke all on all functions in schema app_two_losing_games from public, anon, authenticated;
grant usage on schema app_two_losing_games to authenticated;

grant select, insert, delete on app_two_losing_games.patterns to authenticated;
grant select on app_two_losing_games.visits to authenticated;

grant execute on function app_two_losing_games.touch_visit() to authenticated;
grant execute on function app_two_losing_games.is_admin() to authenticated;
grant execute on function app_two_losing_games.delete_my_data() to authenticated;
grant execute on function app_two_losing_games.admin_users() to authenticated;
