-- Chess Peeps: the access list (who may see the page). The first migration of app_chess_peeps.
--
-- Option B (own repository): this file is copied byte for byte into claude-built-apps
-- chess-peeps/supabase/migrations/ and applied by the Supabase admin workflow (`migrate chess-peeps`), then
-- `expose-schema app_chess_peeps` and `check-schema app_chess_peeps`. It creates, alters and grants only in
-- app_chess_peeps; its functions read auth.users and platform.admins. Written to run twice: an applied file never
-- changes, a change goes in a new file.
--
-- What decides what:
--   * access_list holds email addresses, lower case, added by a HintWise admin. Row level security is on and there
--     is no policy and no table grant, so only the security definer functions below read or write it;
--   * am_i_allowed() is true for a signed-in person whose confirmed email is on the list, and for a HintWise admin
--     (platform.admins). The Netlify function /api/data asks it with the caller's own token;
--   * am_i_admin() tells the page whether to show the Access list view;
--   * admin_list, admin_add and admin_remove answer {ok: false, code: 'not_admin'} to anyone not in platform.admins;
--   * anon has nothing in this schema but `usage`; every function needs a signed-in caller.
-- The chess data itself is not in the database: it stays in the repository and the function's bundle.

create schema if not exists app_chess_peeps;
comment on schema app_chess_peeps is 'Chess Peeps: the access list of the private page chess-peeps.hintwise.org; dropping the schema retires the app.';

create table if not exists app_chess_peeps.access_list (
  email text primary key
    constraint access_list_email_check check (
      email = lower(btrim(email))
      and char_length(email) between 3 and 254
      and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  added_at timestamptz not null default now(),
  added_by uuid default auth.uid() references auth.users(id) on delete set null
);
comment on table app_chess_peeps.access_list is 'Who may see Chess Peeps: one email address per row, lower case. Written only by admin_add and admin_remove (HintWise admins); read by am_i_allowed and admin_list.';
comment on column app_chess_peeps.access_list.added_by is 'The admin who added the address; null once that account is deleted.';

alter table app_chess_peeps.access_list enable row level security;

-- ---------------------------------------------------------------------------------------------------------------
-- Helpers, granted to no role.
-- ---------------------------------------------------------------------------------------------------------------

-- An address as stored: trimmed and lower case.
create or replace function app_chess_peeps.normal_email(p_email text) returns text
language sql immutable security definer set search_path = '' as $$
  select lower(btrim(coalesce(p_email, ''), E' \t\r\n'))
$$;

create or replace function app_chess_peeps.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (select 1 from platform.admins a where a.user_id = auth.uid())
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- For every signed-in person.
-- ---------------------------------------------------------------------------------------------------------------

create or replace function app_chess_peeps.am_i_allowed() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (
    app_chess_peeps.is_admin()
    or exists (
      select 1
      from auth.users u
        join app_chess_peeps.access_list l on l.email = app_chess_peeps.normal_email(u.email)
      where u.id = auth.uid() and u.email_confirmed_at is not null
    )
  )
$$;
comment on function app_chess_peeps.am_i_allowed() is 'True when the caller may see Chess Peeps: a confirmed email on the access list, or a HintWise admin.';

create or replace function app_chess_peeps.am_i_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select app_chess_peeps.is_admin()
$$;
comment on function app_chess_peeps.am_i_admin() is 'True when the caller is a HintWise admin (platform.admins): the page then shows the Access list view.';

-- ---------------------------------------------------------------------------------------------------------------
-- Admin functions: each refuses anyone not in platform.admins with not_admin.
-- ---------------------------------------------------------------------------------------------------------------

create or replace function app_chess_peeps.admin_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  rows_ jsonb;
begin
  if not app_chess_peeps.is_admin() then
    return jsonb_build_object('ok', false, 'code', 'not_admin');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('email', l.email, 'added_at', l.added_at) order by l.email), '[]'::jsonb)
  into rows_
  from app_chess_peeps.access_list l;
  return jsonb_build_object('ok', true, 'emails', rows_);
end $$;

create or replace function app_chess_peeps.admin_add(p_email text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  e text := app_chess_peeps.normal_email(p_email);
  n integer;
begin
  if not app_chess_peeps.is_admin() then
    return jsonb_build_object('ok', false, 'code', 'not_admin');
  end if;
  if char_length(e) not between 3 and 254 or e !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    return jsonb_build_object('ok', false, 'code', 'bad_email');
  end if;
  insert into app_chess_peeps.access_list (email, added_by) values (e, auth.uid()) on conflict (email) do nothing;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'email', e, 'added', n > 0);
end $$;

create or replace function app_chess_peeps.admin_remove(p_email text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  e text := app_chess_peeps.normal_email(p_email);
  n integer;
begin
  if not app_chess_peeps.is_admin() then
    return jsonb_build_object('ok', false, 'code', 'not_admin');
  end if;
  delete from app_chess_peeps.access_list l where l.email = e;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'email', e, 'removed', n > 0);
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Grants. Everything is revoked first (the shared project may have default privileges), then only these.
-- ---------------------------------------------------------------------------------------------------------------

revoke all on schema app_chess_peeps from public, anon, authenticated;
revoke all on all tables in schema app_chess_peeps from public, anon, authenticated;
revoke all on all functions in schema app_chess_peeps from public, anon, authenticated;
grant usage on schema app_chess_peeps to anon, authenticated;

grant execute on function app_chess_peeps.am_i_allowed() to authenticated;
grant execute on function app_chess_peeps.am_i_admin() to authenticated;
grant execute on function app_chess_peeps.admin_list() to authenticated;
grant execute on function app_chess_peeps.admin_add(text) to authenticated;
grant execute on function app_chess_peeps.admin_remove(text) to authenticated;
