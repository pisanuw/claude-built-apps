-- Nobody Said That: the first and only migration (SPEC section 5, US-3). It holds the app's whole schema, because a
-- migration after the first deploy needs the owner's yes: no later milestone changes the database, and
-- test/schema.test.ts fixes what every function returns (AC-11, AC-12). Applied by the Deploy workflow
-- (deploy/target.yml `supabase: true`) through `node platform/supabase-admin.mjs migrate nobody-said-that`, then the
-- schema is exposed and check-schema runs. It creates, alters and grants only in app_nobody_said_that; its functions
-- read auth.users, platform.admins and platform.profiles. It creates no extension. Written to run twice: an applied
-- file never changes.
--
-- What decides what:
--   * `people` (one row per person who used the app signed in) is written only by touch_person(), a security
--     definer function; the person may select their own row and nothing else;
--   * `solves` (a person's solved cases) is written by record_solve(), which runs as the caller, or directly
--     through the Data API, both under row level security; its limits are table checks, so no write passes them;
--   * admin_users() lists the people for a HintWise admin (platform.admins) and refuses anyone else;
--   * `anon` has nothing in this schema: visitors who are not signed in have no database access at all.

create schema if not exists app_nobody_said_that;
comment on schema app_nobody_said_that is 'Nobody Said That: who used the app signed in, and their solved cases; dropping the schema retires the app.';

-- ---------------------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------------------

create table if not exists app_nobody_said_that.people (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now()
);
comment on table app_nobody_said_that.people is 'One row per person who used the app signed in: when they were first and last seen. Written only by touch_person().';

create table if not exists app_nobody_said_that.solves (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  case_id text not null constraint solves_case_id_check check (case_id ~ '^[0-9]{2}$'),
  lines integer not null constraint solves_lines_check check (lines between 1 and 16),
  tries integer not null constraint solves_tries_check check (tries between 1 and 999),
  solved_at timestamptz not null default now(),
  constraint solves_pkey primary key (user_id, case_id)
);
comment on table app_nobody_said_that.solves is 'A solved case of a person: the fewest lines crossed out, then the fewest tries, and when that record was made. Written by record_solve() or the Data API, under row level security.';

alter table app_nobody_said_that.people enable row level security;
alter table app_nobody_said_that.solves enable row level security;

-- ---------------------------------------------------------------------------------------------------------------
-- Row level security: own rows only. `people` has a select policy and nothing else, so no write passes the Data API.
-- ---------------------------------------------------------------------------------------------------------------

drop policy if exists people_select_own on app_nobody_said_that.people;
create policy people_select_own on app_nobody_said_that.people for select to authenticated using (user_id = auth.uid());

drop policy if exists solves_select_own on app_nobody_said_that.solves;
create policy solves_select_own on app_nobody_said_that.solves for select to authenticated using (user_id = auth.uid());
drop policy if exists solves_insert_own on app_nobody_said_that.solves;
create policy solves_insert_own on app_nobody_said_that.solves for insert to authenticated with check (user_id = auth.uid());
drop policy if exists solves_update_own on app_nobody_said_that.solves;
create policy solves_update_own on app_nobody_said_that.solves for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists solves_delete_own on app_nobody_said_that.solves;
create policy solves_delete_own on app_nobody_said_that.solves for delete to authenticated using (user_id = auth.uid());

-- ---------------------------------------------------------------------------------------------------------------
-- Functions. Each has an empty search_path and schema-qualified names.
-- ---------------------------------------------------------------------------------------------------------------

-- Records that the caller used the app: their row on the first call; afterwards last_seen moves, and only it, when it
-- is more than an hour old. Returns nothing.
create or replace function app_nobody_said_that.touch_person() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    return;
  end if;
  insert into app_nobody_said_that.people as p (user_id, first_seen, last_seen) values (me, now(), now())
  on conflict (user_id) do update set last_seen = excluded.last_seen
  where p.last_seen < now() - interval '1 hour';
end $$;
comment on function app_nobody_said_that.touch_person() is 'Creates the caller''s people row, or moves its last_seen when that is more than an hour old. Returns nothing.';

-- Keeps the caller's better record for a case: the fewest lines, and for equal lines the fewest tries. An equal or
-- worse record leaves the stored row, its solved_at included, as it was, so a record sent again changes nothing
-- (SPEC S3-3). Returns the kept row as {case_id, lines, tries, solved_at}. Runs as the caller, so row level security
-- applies. A null or out-of-range argument is refused with SQLSTATE 22023 and the message invalid_solve.
create or replace function app_nobody_said_that.record_solve(case_id text, lines integer, tries integer) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare
  kept app_nobody_said_that.solves;
begin
  if record_solve.case_id is null or record_solve.lines is null or record_solve.tries is null
     or record_solve.case_id !~ '^[0-9]{2}$'
     or record_solve.lines not between 1 and 16
     or record_solve.tries not between 1 and 999 then
    raise exception using errcode = '22023', message = 'invalid_solve';
  end if;
  insert into app_nobody_said_that.solves as s (user_id, case_id, lines, tries, solved_at)
  values (auth.uid(), record_solve.case_id, record_solve.lines, record_solve.tries, now())
  on conflict on constraint solves_pkey do update
    set lines = excluded.lines, tries = excluded.tries, solved_at = excluded.solved_at
    where excluded.lines < s.lines or (excluded.lines = s.lines and excluded.tries < s.tries);
  select s.* into kept from app_nobody_said_that.solves s where s.user_id = auth.uid() and s.case_id = record_solve.case_id;
  return jsonb_build_object('case_id', kept.case_id, 'lines', kept.lines, 'tries', kept.tries, 'solved_at', kept.solved_at);
end $$;
comment on function app_nobody_said_that.record_solve(text, integer, integer) is 'Keeps the caller''s better record for a case (fewest lines, then fewest tries; an equal record keeps the stored row) and returns the kept row.';

-- For a HintWise admin, the people who signed in to the app, newest first, at most 2,000; for anyone else not_admin.
create or replace function app_nobody_said_that.admin_users() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  rows_ jsonb;
begin
  if auth.uid() is null or not exists (select 1 from platform.admins a where a.user_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'code', 'not_admin');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('user_id', l.user_id, 'email', l.email, 'name', l.name,
      'first_seen', l.first_seen, 'last_seen', l.last_seen, 'solved', l.solved) order by l.first_seen desc, l.user_id), '[]'::jsonb)
  into rows_
  from (
    select p.user_id, u.email::text as email, pr.display_name as name, p.first_seen, p.last_seen,
      (select count(*) from app_nobody_said_that.solves s where s.user_id = p.user_id)::integer as solved
    from app_nobody_said_that.people p
      join auth.users u on u.id = p.user_id
      left join platform.profiles pr on pr.id = p.user_id
    order by p.first_seen desc, p.user_id
    limit 2000
  ) l;
  return jsonb_build_object('ok', true, 'users', rows_);
end $$;
comment on function app_nobody_said_that.admin_users() is 'For a HintWise admin: {ok: true, users: [{user_id, email, name, first_seen, last_seen, solved}]}, newest first by first_seen, at most 2,000. For anyone else: {ok: false, code: not_admin}.';

-- ---------------------------------------------------------------------------------------------------------------
-- Grants. Everything is revoked first (the shared project may have default privileges, and functions are executable
-- by PUBLIC when made), then only what section 5 names is granted, to `authenticated` alone.
-- ---------------------------------------------------------------------------------------------------------------

revoke all on schema app_nobody_said_that from public, anon, authenticated;
revoke all on all tables in schema app_nobody_said_that from public, anon, authenticated;
revoke all on all sequences in schema app_nobody_said_that from public, anon, authenticated;
revoke all on all functions in schema app_nobody_said_that from public, anon, authenticated;
grant usage on schema app_nobody_said_that to authenticated;

grant select on app_nobody_said_that.people to authenticated;
grant select, insert, update, delete on app_nobody_said_that.solves to authenticated;

grant execute on function app_nobody_said_that.touch_person() to authenticated;
grant execute on function app_nobody_said_that.record_solve(text, integer, integer) to authenticated;
grant execute on function app_nobody_said_that.admin_users() to authenticated;
