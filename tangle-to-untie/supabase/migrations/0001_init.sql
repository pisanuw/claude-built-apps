-- Tangle to Untie: the first and only migration (SPEC.md section 5.6). It holds the whole contract, because a
-- migration after the first deploy needs the owner's yes; milestone 4 reads it as it is. Applied by the Deploy
-- workflow (deploy/target.yml `supabase: true`) through `node platform/supabase-admin.mjs migrate tangle-to-untie`,
-- then the schema is exposed and check-schema runs. It creates, alters and grants only in app_tangle_to_untie; its
-- functions read auth.users, platform.admins and platform.profiles. It creates no extension. Written to run twice:
-- an applied file never changes. test/schema.test.ts checks every row of section 5.6's contract table (AC-39).
--
-- Who may do what:
--   * `solves`: the person selects, inserts (puzzle, replay, moves, peak, hints only) and deletes their own rows;
--     nobody updates one; a trigger keeps each person's newest 100;
--   * `visits`: the person selects their own row; only record_visit() writes;
--   * functions: security definer, empty search_path, execute for `authenticated` only;
--   * `anon` has nothing in this schema, not even usage.

create schema if not exists app_tangle_to_untie;
comment on schema app_tangle_to_untie is 'Tangle to Untie: signed-in players'' saved solves and visits; dropping the schema retires the app.';

-- ---------------------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------------------

create table if not exists app_tangle_to_untie.solves (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  puzzle text not null constraint solves_puzzle_check check (puzzle in ('goeritz', 'warmup')),
  replay text not null constraint solves_replay_check check (char_length(replay) between 1 and 6000),
  moves integer not null constraint solves_moves_check check (moves between 1 and 600),
  peak integer not null constraint solves_peak_check check (peak between 0 and 14),
  hints integer not null default 0 constraint solves_hints_check check (hints >= 0),
  created_at timestamptz not null default now(),
  constraint solves_user_puzzle_replay_key unique (user_id, puzzle, replay)
);
comment on table app_tangle_to_untie.solves is 'A finished line of play the person chose to keep: the puzzle, the replay text, its moves, peak and hints. Only the newest 100 per person are kept. The server never replays it.';
create index if not exists solves_user_created_idx on app_tangle_to_untie.solves (user_id, created_at desc, id desc);

create table if not exists app_tangle_to_untie.visits (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now()
);
comment on table app_tangle_to_untie.visits is 'When a signed-in person first and last used the app (last_seen moves at most once an hour). Written only by record_visit().';

alter table app_tangle_to_untie.solves enable row level security;
alter table app_tangle_to_untie.visits enable row level security;

drop policy if exists solves_select_own on app_tangle_to_untie.solves;
create policy solves_select_own on app_tangle_to_untie.solves for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists solves_insert_own on app_tangle_to_untie.solves;
create policy solves_insert_own on app_tangle_to_untie.solves for insert to authenticated
  with check (user_id = (select auth.uid()));
drop policy if exists solves_delete_own on app_tangle_to_untie.solves;
create policy solves_delete_own on app_tangle_to_untie.solves for delete to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists visits_select_own on app_tangle_to_untie.visits;
create policy visits_select_own on app_tangle_to_untie.visits for select to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------------------------------------------
-- The cap on solves: an AFTER INSERT trigger, so that a refused repeat (23505) deletes nothing. It takes a
-- transaction lock on the person, so two saves at once cannot both keep 101, then keeps the newest 100 by
-- created_at, then id.
-- ---------------------------------------------------------------------------------------------------------------

create or replace function app_tangle_to_untie.keep_newest_solves() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('app_tangle_to_untie.solves:' || new.user_id::text, 0));
  delete from app_tangle_to_untie.solves s
  where s.user_id = new.user_id
    and s.id not in (
      select k.id from app_tangle_to_untie.solves k
      where k.user_id = new.user_id
      order by k.created_at desc, k.id desc
      limit 100
    );
  return null;
end $$;

drop trigger if exists solves_keep_newest on app_tangle_to_untie.solves;
create trigger solves_keep_newest after insert on app_tangle_to_untie.solves
  for each row execute function app_tangle_to_untie.keep_newest_solves();

-- ---------------------------------------------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------------------------------------------

-- Inserts the person's row, or moves last_seen when it is over an hour old; first_seen never changes.
create or replace function app_tangle_to_untie.record_visit() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    return;
  end if;
  insert into app_tangle_to_untie.visits as v (user_id, first_seen, last_seen) values (me, now(), now())
  on conflict (user_id) do update set last_seen = now() where v.last_seen < now() - interval '1 hour';
end $$;

create or replace function app_tangle_to_untie.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (select 1 from platform.admins a where a.user_id = auth.uid())
$$;

-- Everyone with a visit row or a solve, for admin.html (milestone 4): email, name, first and last seen, the number of
-- Goeritz solves and the fewest moves among them. Newest last_seen first (nulls last), then email; at most 2,000.
create or replace function app_tangle_to_untie.admin_people() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  rows_ jsonb;
begin
  if not app_tangle_to_untie.is_admin() then
    raise exception 'This page is for HintWise admins.' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'email', l.email, 'name', l.name, 'first_seen', l.first_seen, 'last_seen', l.last_seen,
      'solves', l.solves, 'fewest', l.fewest) order by l.last_seen desc nulls last, l.email, l.user_id), '[]'::jsonb)
  into rows_
  from (
    select p.user_id, u.email::text as email,
      coalesce(nullif(pr.display_name, ''), u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name') as name,
      v.first_seen, v.last_seen,
      (select count(*) from app_tangle_to_untie.solves s where s.user_id = p.user_id and s.puzzle = 'goeritz')::integer as solves,
      (select min(s.moves) from app_tangle_to_untie.solves s where s.user_id = p.user_id and s.puzzle = 'goeritz') as fewest
    from (
      select user_id from app_tangle_to_untie.visits
      union
      select user_id from app_tangle_to_untie.solves
    ) p
      join auth.users u on u.id = p.user_id
      left join app_tangle_to_untie.visits v on v.user_id = p.user_id
      left join platform.profiles pr on pr.id = p.user_id
    order by v.last_seen desc nulls last, u.email, p.user_id
    limit 2000
  ) l;
  return jsonb_build_object('ok', true, 'people', rows_);
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Grants. Everything is revoked first (the shared project may have default privileges), then only what section 5.6
-- names is granted.
-- ---------------------------------------------------------------------------------------------------------------

revoke all on schema app_tangle_to_untie from public, anon, authenticated;
revoke all on all tables in schema app_tangle_to_untie from public, anon, authenticated;
revoke all on all functions in schema app_tangle_to_untie from public, anon, authenticated;
grant usage on schema app_tangle_to_untie to authenticated;

grant select, delete on app_tangle_to_untie.solves to authenticated;
grant insert (puzzle, replay, moves, peak, hints) on app_tangle_to_untie.solves to authenticated;
grant select on app_tangle_to_untie.visits to authenticated;

grant execute on function app_tangle_to_untie.record_visit() to authenticated;
grant execute on function app_tangle_to_untie.is_admin() to authenticated;
grant execute on function app_tangle_to_untie.admin_people() to authenticated;
