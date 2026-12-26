-- Worst Case Workshop: the first and only migration, holding the whole schema of SPEC section 5 (a migration after
-- the first deploy needs the owner's yes, so no later milestone adds one; milestone 5's pages read what is here, and
-- test/schema.test.ts pins it). Schema app_worst_case_workshop. Applied by the Deploy workflow when deploy/target.yml
-- has `supabase: true`, through `node platform/supabase-admin.mjs migrate worst-case-workshop`, then exposed with
-- `expose-schema app_worst_case_workshop` and checked by check-schema. Written to be applied twice (the test does):
-- a migration that has run never changes; a fix would go in 0002_<name>.sql.
--
-- Shape: two tables, each with row level security and a person's rows keyed to auth.users(id) with
-- `on delete cascade`, so the platform's account deletion removes them.
--   * arrangements: a person's saved arrangements of the 20 cards. Its owner reads, inserts and deletes them through
--     the Data API; nobody updates one. No count is stored: the page computes it from `cards`.
--   * visits: when a person first and last used the app, written only by touch_visit(); its owner reads and deletes
--     it, admins read it through admin_users().
-- Functions: arrangements_limit() (the 50-row trigger, granted to no role), and touch_visit(), is_admin() and
-- admin_users() (security definer, granted to authenticated only). anon has nothing in this schema.
--
-- Outside this schema it reads only auth.uid(), auth.users, platform.admins and platform.profiles, and writes
-- nothing. It creates no extension.

create schema if not exists app_worst_case_workshop;
comment on schema app_worst_case_workshop is 'worst-case-workshop: saved arrangements of the 20 cards and when each person used the app; dropping the schema retires the app.';

-- ---- Tables ---------------------------------------------------------------------------------------------------

create table if not exists app_worst_case_workshop.arrangements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  -- One dimension starting at 1, 20 items, containing each of 1 to 20: so each exactly once, and no null.
  cards smallint[] not null constraint arrangements_cards_check check (
    array_ndims(cards) = 1
    and array_lower(cards, 1) = 1
    and cardinality(cards) = 20
    and cards @> '{1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20}'::smallint[]
  ),
  created_at timestamptz not null default now(),
  constraint arrangements_user_cards_key unique (user_id, cards)
);
create index if not exists arrangements_user_created_idx on app_worst_case_workshop.arrangements (user_id, created_at desc);
comment on table app_worst_case_workshop.arrangements is 'A person''s saved arrangements of the 20 cards, at most 50 (arrangements_limit). Readable, insertable and deletable only by their owner; never updated. The count is computed by the page from cards.';

create table if not exists app_worst_case_workshop.visits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now()
);
comment on table app_worst_case_workshop.visits is 'When a person first and last used the app, written only by touch_visit() (last_seen moves at most once an hour). Readable and deletable by its person; admins read it through admin_users().';

-- ---- Row level security ---------------------------------------------------------------------------------------

alter table app_worst_case_workshop.arrangements enable row level security;
alter table app_worst_case_workshop.visits enable row level security;

drop policy if exists arrangements_select_own on app_worst_case_workshop.arrangements;
create policy arrangements_select_own on app_worst_case_workshop.arrangements for select to authenticated using (user_id = auth.uid());
drop policy if exists arrangements_insert_own on app_worst_case_workshop.arrangements;
create policy arrangements_insert_own on app_worst_case_workshop.arrangements for insert to authenticated with check (user_id = auth.uid());
drop policy if exists arrangements_delete_own on app_worst_case_workshop.arrangements;
create policy arrangements_delete_own on app_worst_case_workshop.arrangements for delete to authenticated using (user_id = auth.uid());

-- visits: no insert or update policy; touch_visit() writes it as the schema's owner.
drop policy if exists visits_select_own on app_worst_case_workshop.visits;
create policy visits_select_own on app_worst_case_workshop.visits for select to authenticated using (user_id = auth.uid());
drop policy if exists visits_delete_own on app_worst_case_workshop.visits;
create policy visits_delete_own on app_worst_case_workshop.visits for delete to authenticated using (user_id = auth.uid());

-- ---- The 50-row limit -------------------------------------------------------------------------------------------

-- Runs as the caller, before each insert. In this order (SPEC section 5; review r3, S3-2):
--   1. the advisory lock on the user id, so two saves at once wait for each other;
--   2. a row whose cards the user already has goes through unchanged, so the unique constraint refuses it (23505,
--      "Already saved."), also at 50 and also when the same save is sent twice at once;
--   3. the count: a user's 51st different arrangement is refused with P0001 arrangement_limit.
create or replace function app_worst_case_workshop.arrangements_limit() returns trigger
language plpgsql set search_path = '' as $$
declare
  n integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('worst-case-workshop:arrangements:' || new.user_id::text, 0));
  if exists (select 1 from app_worst_case_workshop.arrangements a where a.user_id = new.user_id and a.cards = new.cards) then
    return new;
  end if;
  select count(*) into n from app_worst_case_workshop.arrangements a where a.user_id = new.user_id;
  if n >= 50 then
    raise exception 'arrangement_limit' using errcode = 'P0001';
  end if;
  return new;
end
$$;

drop trigger if exists arrangements_limit on app_worst_case_workshop.arrangements;
create trigger arrangements_limit before insert on app_worst_case_workshop.arrangements
  for each row execute function app_worst_case_workshop.arrangements_limit();

-- ---- Functions for a signed-in person --------------------------------------------------------------------------

-- The first and last time the caller used the app: the first call makes the row (first_seen = last_seen); a call
-- within the hour after last_seen changes nothing; a later one moves last_seen only.
create or replace function app_worst_case_workshop.touch_visit() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  insert into app_worst_case_workshop.visits as v (user_id, first_seen, last_seen) values (uid, now(), now())
  on conflict (user_id) do update set last_seen = excluded.last_seen where v.last_seen < now() - interval '1 hour';
end
$$;

-- True when the caller is a HintWise admin (platform.admins).
create or replace function app_worst_case_workshop.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (select 1 from platform.admins a where a.user_id = auth.uid())
$$;

-- The admin list (SPEC section 5, "What admin_users() returns"): one jsonb value, so the Data API's row limit cannot
-- cut it. One entry for everyone with a visits row or an arrangement: email (auth.users), display_name
-- (platform.profiles, null without one), first_seen and last_seen (null without a visit) and cards (newest first,
-- ties by id; [] when none). People by first_seen, newest first, those without a visit last, then by email (then by
-- id); at most 2,000. A caller who is not an admin gets P0001 not_admin.
create or replace function app_worst_case_workshop.admin_users() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
begin
  if not app_worst_case_workshop.is_admin() then
    raise exception 'not_admin' using errcode = 'P0001';
  end if;
  with people as (
    select v.user_id as id from app_worst_case_workshop.visits v
    union
    select a.user_id from app_worst_case_workshop.arrangements a
  ),
  listed as (
    select p.id, u.email::text as email, pr.display_name, v.first_seen, v.last_seen
    from people p
    join auth.users u on u.id = p.id
    left join app_worst_case_workshop.visits v on v.user_id = p.id
    left join platform.profiles pr on pr.id = p.id
    order by v.first_seen desc nulls last, u.email, p.id
    limit 2000
  )
  select pg_catalog.jsonb_build_object('users', coalesce(pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'email', l.email,
        'display_name', l.display_name,
        'first_seen', l.first_seen,
        'last_seen', l.last_seen,
        'cards', coalesce((
          select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(a.cards) order by a.created_at desc, a.id)
          from app_worst_case_workshop.arrangements a where a.user_id = l.id
        ), '[]'::jsonb)
      ) order by l.first_seen desc nulls last, l.email, l.id), '[]'::jsonb))
  into result
  from listed l;
  return result;
end
$$;

-- ---- Grants ------------------------------------------------------------------------------------------------------

-- Everything is revoked first (PostgreSQL grants execute on a new function to public, and the shared project may
-- have default privileges), then only what section 5 names is granted back, in place of the template's `grant all`
-- and default privileges. anon gets nothing: not the schema, a table or a function.
revoke all on schema app_worst_case_workshop from public, anon, authenticated;
revoke all on all tables in schema app_worst_case_workshop from public, anon, authenticated;
revoke all on all sequences in schema app_worst_case_workshop from public, anon, authenticated;
revoke all on all functions in schema app_worst_case_workshop from public, anon, authenticated;

grant usage on schema app_worst_case_workshop to authenticated;
grant select, insert, delete on app_worst_case_workshop.arrangements to authenticated;
grant select, delete on app_worst_case_workshop.visits to authenticated;
grant execute on function app_worst_case_workshop.touch_visit(), app_worst_case_workshop.is_admin(),
  app_worst_case_workshop.admin_users() to authenticated;
-- arrangements_limit() is granted to no role: it runs only as the trigger.
