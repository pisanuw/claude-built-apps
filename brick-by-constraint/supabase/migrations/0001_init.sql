-- Brick by Constraint: the first migration, holding the whole schema of SPEC
-- section 5 (a migration after the first deploy needs the owner's yes, so no
-- later milestone adds one). Schema app_brick_by_constraint. Applied by the
-- Deploy workflow when deploy/target.yml has `supabase: true`, through
-- `node platform/supabase-admin.mjs migrate brick-by-constraint`, then exposed
-- with `expose-schema app_brick_by_constraint` and checked by check-schema.
-- Written to be applied twice (test/schema.test.ts does): a migration that
-- has run never changes; a fix goes in 0002_<name>.sql.
--
-- Shape: four tables, each with row level security and a person's rows keyed
-- to auth.users(id) with `on delete cascade`, so the platform's account
-- deletion finds them. Nobody reads another person's rows: a visitor reaches
-- a shared model only through shared_model(code), a security definer
-- function with an empty search_path, and the admins reach people and shares
-- only through the admin functions, which refuse everyone else. The tiling,
-- the checks, the steps and the search all run in the browser; the database
-- stores, shares and applies the size and count limits.
--
-- Outside this schema it reads only auth.uid(), auth.users, platform.admins,
-- platform.profiles and extensions.gen_random_bytes (pgcrypto, which the
-- shared project keeps in the schema `extensions`), and writes nothing.

create schema if not exists app_brick_by_constraint;
comment on schema app_brick_by_constraint is 'brick-by-constraint: saved brick models, their share links, visits and sharing blocks; dropping the schema retires the app.';

-- The schema gives public nothing. Functions: PostgreSQL grants execute to
-- public on every new function, so the end of this file revokes execute from
-- public, anon and authenticated on every function and grants back what each
-- role may call.
revoke all on schema app_brick_by_constraint from public;

-- ---- Tables ------------------------------------------------------------------

create table if not exists app_brick_by_constraint.models (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null constraint models_name_check check (char_length(name) between 1 and 60 and name !~ '[[:cntrl:]]'),
  source_kind text not null constraint models_source_kind_check check (source_kind in ('sample', 'vox', 'picture', 'drawn')),
  -- The layer text: it holds the size, so no width, depth or height column can disagree with it.
  voxels text not null constraint models_voxels_check check (char_length(voxels) <= 150000),
  -- The canonical brick text (SPEC section 4), empty for a model saved without bricks.
  bricks text not null default '' constraint models_bricks_check check (char_length(bricks) <= 300000),
  settings jsonb not null default '{}'::jsonb constraint models_settings_check check (jsonb_typeof(settings) = 'object' and pg_column_size(settings) <= 1000),
  metrics jsonb not null default '{}'::jsonb constraint models_metrics_check check (jsonb_typeof(metrics) = 'object' and pg_column_size(metrics) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists models_user_idx on app_brick_by_constraint.models (user_id, updated_at);
comment on table app_brick_by_constraint.models is 'Saved models, at most 30 a person. Readable and writable only by their owner; a shared one is read through shared_model(code).';

create table if not exists app_brick_by_constraint.shares (
  -- 16 hexadecimal characters of 64 random bits, made by share_model alone.
  code text primary key constraint shares_code_check check (code ~ '^[0-9a-f]{16}$'),
  model_id uuid not null unique references app_brick_by_constraint.models(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists shares_user_idx on app_brick_by_constraint.shares (user_id);
comment on table app_brick_by_constraint.shares is 'One link code per shared model. Its owner may read it; only the functions write it.';

create table if not exists app_brick_by_constraint.visits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now()
);
comment on table app_brick_by_constraint.visits is 'When a person first and last used the app (touch_visit, at most once an hour). Readable by its person; admins read it through admin_users().';

create table if not exists app_brick_by_constraint.share_blocks (
  user_id uuid primary key references auth.users(id) on delete cascade,
  blocked_at timestamptz not null default now()
);
comment on table app_brick_by_constraint.share_blocks is 'People whose sharing an admin switched off. Readable by its person; written only by admin_block_share and admin_unblock. delete_my_data keeps it; account deletion removes it.';

-- ---- Row level security --------------------------------------------------------

alter table app_brick_by_constraint.models enable row level security;
alter table app_brick_by_constraint.shares enable row level security;
alter table app_brick_by_constraint.visits enable row level security;
alter table app_brick_by_constraint.share_blocks enable row level security;

drop policy if exists models_select_own on app_brick_by_constraint.models;
create policy models_select_own on app_brick_by_constraint.models for select to authenticated using (user_id = auth.uid());
drop policy if exists models_insert_own on app_brick_by_constraint.models;
create policy models_insert_own on app_brick_by_constraint.models for insert to authenticated with check (user_id = auth.uid());
drop policy if exists models_update_own on app_brick_by_constraint.models;
create policy models_update_own on app_brick_by_constraint.models for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists models_delete_own on app_brick_by_constraint.models;
create policy models_delete_own on app_brick_by_constraint.models for delete to authenticated using (user_id = auth.uid());

-- shares, visits and share_blocks: their person may read them; no write policy,
-- so only the functions below (security definer) write them.
drop policy if exists shares_select_own on app_brick_by_constraint.shares;
create policy shares_select_own on app_brick_by_constraint.shares for select to authenticated using (user_id = auth.uid());
drop policy if exists visits_select_own on app_brick_by_constraint.visits;
create policy visits_select_own on app_brick_by_constraint.visits for select to authenticated using (user_id = auth.uid());
drop policy if exists share_blocks_select_own on app_brick_by_constraint.share_blocks;
create policy share_blocks_select_own on app_brick_by_constraint.share_blocks for select to authenticated using (user_id = auth.uid());

-- The template's grants for signed-in people; the anon role gets usage on the
-- schema (it calls shared_model) and no table privilege.
grant usage on schema app_brick_by_constraint to anon, authenticated;
grant all on all tables in schema app_brick_by_constraint to authenticated;
grant all on all sequences in schema app_brick_by_constraint to authenticated;
alter default privileges in schema app_brick_by_constraint grant all on tables to authenticated;
alter default privileges in schema app_brick_by_constraint grant all on sequences to authenticated;

-- ---- Triggers: the column guard and the limit ------------------------------------

-- Runs as the caller. For a signed-in person: a new row's times are the
-- database's; at most 30 models a person; an update changes only name,
-- voxels, bricks, settings and metrics, and updated_at is set here.
create or replace function app_brick_by_constraint.models_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  n integer;
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.updated_at := now();
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('brick-by-constraint:models:' || new.user_id::text, 0));
    select count(*) into n from app_brick_by_constraint.models where user_id = new.user_id;
    if n >= 30 then
      raise exception 'You have 30 saved models. Delete one to save another.' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if new.id is distinct from old.id or new.user_id is distinct from old.user_id
      or new.source_kind is distinct from old.source_kind or new.created_at is distinct from old.created_at then
    raise exception 'Only the name, voxels, bricks, settings and metrics of a model can change.' using errcode = 'P0001';
  end if;
  new.updated_at := now();
  return new;
end
$$;

drop trigger if exists models_guard on app_brick_by_constraint.models;
create trigger models_guard before insert or update on app_brick_by_constraint.models
  for each row execute function app_brick_by_constraint.models_guard();

-- ---- Helpers (granted to no one; the functions call them as the schema's owner) --

create or replace function app_brick_by_constraint.require_user() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  return uid;
end
$$;

create or replace function app_brick_by_constraint.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (select 1 from platform.admins a where a.user_id = auth.uid())
$$;

create or replace function app_brick_by_constraint.require_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app_brick_by_constraint.is_admin() then
    raise exception 'permission denied' using errcode = '42501';
  end if;
end
$$;

-- The caller's own model, or 42501: a stranger's model and a missing one get the same answer.
create or replace function app_brick_by_constraint.own_model(p_model uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := app_brick_by_constraint.require_user();
begin
  if not exists (select 1 from app_brick_by_constraint.models m where m.id = p_model and m.user_id = uid) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  return uid;
end
$$;

-- ---- Sharing ------------------------------------------------------------------------

-- The model's link code: a new one of 64 random bits, or the one it has. Refused
-- for a stranger's model and for every model of a person whose sharing is off.
create or replace function app_brick_by_constraint.share_model(p_model uuid) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := app_brick_by_constraint.own_model(p_model);
  c text;
begin
  if exists (select 1 from app_brick_by_constraint.share_blocks b where b.user_id = uid) then
    raise exception 'Sharing is switched off for your account.' using errcode = 'P0001';
  end if;
  insert into app_brick_by_constraint.shares (code, model_id, user_id)
    values (pg_catalog.encode(extensions.gen_random_bytes(8), 'hex'), p_model, uid)
    on conflict (model_id) do nothing;
  select s.code into c from app_brick_by_constraint.shares s where s.model_id = p_model;
  return c;
end
$$;

-- Stops the model's link; true when there was one. Refused for a stranger's model.
create or replace function app_brick_by_constraint.unshare_model(p_model uuid) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := app_brick_by_constraint.own_model(p_model);
begin
  delete from app_brick_by_constraint.shares s where s.model_id = p_model and s.user_id = uid;
  return found;
end
$$;

-- What a link shows, to anyone with the code: no user id, no model id, no email.
-- No row for an unknown or stopped code, or when the owner's sharing is off.
create or replace function app_brick_by_constraint.shared_model(p_code text)
returns table (name text, voxels text, bricks text, metrics jsonb, settings jsonb, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.name, m.voxels, m.bricks, m.metrics, m.settings, m.created_at
  from app_brick_by_constraint.shares s
  join app_brick_by_constraint.models m on m.id = s.model_id
  where s.code = p_code
    and not exists (select 1 from app_brick_by_constraint.share_blocks b where b.user_id = m.user_id)
$$;

-- ---- The person's own ------------------------------------------------------------------

-- The first and last time a person used the app; last_seen moves at most once an hour.
create or replace function app_brick_by_constraint.touch_visit() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := app_brick_by_constraint.require_user();
begin
  insert into app_brick_by_constraint.visits as v (user_id, first_seen, last_seen) values (uid, now(), now())
  on conflict (user_id) do update set last_seen = now() where v.last_seen < now() - interval '1 hour';
end
$$;

-- "Delete all my data": the caller's models, shares and visit, in one
-- transaction. The account stays, and so does a sharing block (an admin's
-- decision about the person, which goes with the account).
create or replace function app_brick_by_constraint.delete_my_data()
returns table (models integer, shares integer)
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare
  uid uuid := app_brick_by_constraint.require_user();
  n_shares integer;
  n_models integer;
begin
  delete from app_brick_by_constraint.shares s where s.user_id = uid;
  get diagnostics n_shares = row_count;
  delete from app_brick_by_constraint.models m where m.user_id = uid;
  get diagnostics n_models = row_count;
  delete from app_brick_by_constraint.visits v where v.user_id = uid;
  return query select n_models, n_shares;
end
$$;

-- ---- Admin functions (each refuses a non-admin itself) ------------------------------------

-- Everyone with a visit, a model or a sharing block, newest last-seen first
-- (a person with models and no visit has empty first and last seen, and comes last).
create or replace function app_brick_by_constraint.admin_users()
returns table (user_id uuid, email text, name text, first_seen timestamptz, last_seen timestamptz, models integer, shares integer, sharing_blocked boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform app_brick_by_constraint.require_admin();
  return query
    with people as (
      select v.user_id as id from app_brick_by_constraint.visits v
      union select m.user_id from app_brick_by_constraint.models m
      union select b.user_id from app_brick_by_constraint.share_blocks b
    )
    select p.id, u.email::text,
        coalesce(nullif(pr.display_name, ''), u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name'),
        v.first_seen, v.last_seen,
        (select count(*)::int from app_brick_by_constraint.models m where m.user_id = p.id),
        (select count(*)::int from app_brick_by_constraint.shares s where s.user_id = p.id),
        exists (select 1 from app_brick_by_constraint.share_blocks b where b.user_id = p.id)
    from people p
    join auth.users u on u.id = p.id
    left join app_brick_by_constraint.visits v on v.user_id = p.id
    left join platform.profiles pr on pr.id = p.id
    order by v.last_seen desc nulls last, u.email
    limit 5000;
end
$$;

-- Every live share, newest first; none of a blocked person.
create or replace function app_brick_by_constraint.admin_shares()
returns table (code text, model_name text, owner_email text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform app_brick_by_constraint.require_admin();
  return query
    select s.code, m.name, u.email::text, s.created_at
    from app_brick_by_constraint.shares s
    join app_brick_by_constraint.models m on m.id = s.model_id
    join auth.users u on u.id = s.user_id
    where not exists (select 1 from app_brick_by_constraint.share_blocks b where b.user_id = s.user_id)
    order by s.created_at desc
    limit 5000;
end
$$;

-- Stops every link of the code's owner and switches their sharing off (a block
-- on the person, so saving a model again does not lift it). An unknown code
-- changes nothing and returns false.
create or replace function app_brick_by_constraint.admin_block_share(p_code text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_owner uuid;
begin
  perform app_brick_by_constraint.require_admin();
  select s.user_id into v_owner from app_brick_by_constraint.shares s where s.code = p_code;
  if v_owner is null then
    return false;
  end if;
  delete from app_brick_by_constraint.shares s where s.user_id = v_owner;
  insert into app_brick_by_constraint.share_blocks (user_id) values (v_owner) on conflict do nothing;
  return true;
end
$$;

-- "Allow sharing again": removes the block and, when there was one, any share
-- the person has (none should exist; a race can leave one), so no old link
-- comes back (review r3, S3-1). True when there was a block; for a person who
-- was not blocked it changes nothing.
create or replace function app_brick_by_constraint.admin_unblock(p_user uuid) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  was boolean;
begin
  perform app_brick_by_constraint.require_admin();
  delete from app_brick_by_constraint.share_blocks b where b.user_id = p_user;
  was := found;
  if was then
    delete from app_brick_by_constraint.shares s where s.user_id = p_user;
  end if;
  return was;
end
$$;

-- ---- Who may call what ---------------------------------------------------------------------

revoke all on all functions in schema app_brick_by_constraint from public, anon, authenticated;
-- A visitor with a link, and a signed-in person with one.
grant execute on function app_brick_by_constraint.shared_model(text) to anon, authenticated;
-- The signed-in functions, and the admin ones (which refuse a non-admin themselves).
grant execute on function app_brick_by_constraint.share_model(uuid), app_brick_by_constraint.unshare_model(uuid),
  app_brick_by_constraint.touch_visit(), app_brick_by_constraint.delete_my_data(), app_brick_by_constraint.is_admin(),
  app_brick_by_constraint.admin_users(), app_brick_by_constraint.admin_shares(), app_brick_by_constraint.admin_block_share(text),
  app_brick_by_constraint.admin_unblock(uuid) to authenticated;
-- models_guard, require_user, require_admin and own_model are granted to no one.
