-- AI for Professors: the gallery (shared Claude artifacts, thumbs up, reports)
-- and the course's row in the LLM gateway. Schema app_ai_for_professors.
--
-- NOT APPLIED. An own-repository app's migration is copied byte for byte into
-- claude-built-apps `ai-for-professors/supabase/migrations/` and applied by the
-- Plabs session (docs/new-app-guide.md, section 1, option B), then exposed with
-- `expose-schema app_ai_for_professors` and checked with `check-schema`.
-- Written to be applied twice: a migration that has run never changes; a fix
-- goes in 0002_<name>.sql. Progress sync and certificates (milestone 2) come
-- in a later migration.
--
-- Shape (the owner, 16 December 2026, "19-26 yes", PLAN.md section 17):
-- - Anyone, signed in or not, reads the visible list through gallery(), a
--   security definer function. No table is readable by a stranger or by anon.
-- - Sharing, thumbs up and reporting need sign-in, and go through functions
--   that check and store. A person reads and deletes their own items.
-- - Links are claude.ai artifact links only (question 20). Anthropic's help
--   pages give no link format, so three known forms are accepted.
-- - The name shown is typed at share time, with consent (question 22).
-- - 3 reports from different people hide an item until an admin looks; admins
--   (platform.admins) restore or delete; 5 shares a person a day (question 23).
-- - Shares are counted from share_log, which a person cannot delete from, so
--   removing an item does not give a share back. A link hidden by reports (3
--   people, never its owner) or by an admin goes on blocked_links and cannot be
--   shared again until an admin restores the item or unblocks the link.

create schema if not exists app_ai_for_professors;
comment on schema app_ai_for_professors is 'ai-for-professors: the course gallery of shared Claude artifacts; dropping the schema retires it.';
revoke all on schema app_ai_for_professors from public;

-- ---- Tables ------------------------------------------------------------------

create table if not exists app_ai_for_professors.shared_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  -- Shown publicly next to the item. Typed by the person when sharing.
  display_name text not null check (char_length(btrim(display_name)) between 1 and 60 and display_name !~ '[[:cntrl:]]'),
  title text not null check (char_length(btrim(title)) between 3 and 80 and title !~ '[[:cntrl:]]'),
  description text not null default '' check (char_length(description) <= 200 and description !~ '[[:cntrl:]]'),
  url text not null unique check (url ~ '^https://claude\.ai/(public/artifacts|artifact|code/artifact)/[A-Za-z0-9-]{8,64}$'),
  -- A small project's slug, 'module-NN', or 'other'.
  tag text not null default 'other' check (tag ~ '^[a-z0-9-]{1,40}$'),
  -- The person ticked "my name is shown publicly" and "no student data, my own work".
  consented_at timestamptz not null default now(),
  hidden boolean not null default false,
  hidden_reason text check (hidden_reason is null or hidden_reason in ('reports', 'admin')),
  created_at timestamptz not null default now()
);
create index if not exists shared_items_user_created_idx on app_ai_for_professors.shared_items (user_id, created_at);
comment on table app_ai_for_professors.shared_items is 'Claude artifact links shared in the course gallery. Public through gallery() while not hidden; each row readable only by its owner.';

create table if not exists app_ai_for_professors.votes (
  item_id uuid not null references app_ai_for_professors.shared_items(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (item_id, user_id)
);
create index if not exists votes_user_idx on app_ai_for_professors.votes (user_id);
comment on table app_ai_for_professors.votes is 'One thumbs up per person per item. Counts are public through gallery(); who voted is not.';

create table if not exists app_ai_for_professors.reports (
  item_id uuid not null references app_ai_for_professors.shared_items(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  reason text not null default '' check (char_length(reason) <= 300 and reason !~ '[[:cntrl:]]'),
  created_at timestamptz not null default now(),
  primary key (item_id, user_id)
);
create index if not exists reports_user_idx on app_ai_for_professors.reports (user_id);
-- One row per share, kept when the item is removed (deleted with the account).
create table if not exists app_ai_for_professors.share_log (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists share_log_user_created_idx on app_ai_for_professors.share_log (user_id, created_at);
comment on table app_ai_for_professors.share_log is 'When each person shared, for the 5-a-day limit; no link or content. Written only by share_item().';

-- Links that may not be shared again: hidden by three people's reports or by an admin.
create table if not exists app_ai_for_professors.blocked_links (
  url text primary key,
  reason text not null check (reason in ('reports', 'admin')),
  created_at timestamptz not null default now()
);
comment on table app_ai_for_professors.blocked_links is 'Artifact links that cannot be shared again until an admin restores them; no personal data. Written only by the functions.';

comment on table app_ai_for_professors.reports is 'One report per person per item; three from different people hide the item until an admin looks.';

-- ---- Row level security --------------------------------------------------------
-- Own rows only. Writes go through the functions below, so the tables grant
-- signed-in people select and nothing else.

alter table app_ai_for_professors.shared_items enable row level security;
alter table app_ai_for_professors.votes enable row level security;
alter table app_ai_for_professors.reports enable row level security;
alter table app_ai_for_professors.share_log enable row level security;
alter table app_ai_for_professors.blocked_links enable row level security;
-- share_log and blocked_links have no policy and no grant: only the functions below reach them.

drop policy if exists shared_items_select_own on app_ai_for_professors.shared_items;
create policy shared_items_select_own on app_ai_for_professors.shared_items for select to authenticated using (user_id = auth.uid());
drop policy if exists votes_select_own on app_ai_for_professors.votes;
create policy votes_select_own on app_ai_for_professors.votes for select to authenticated using (user_id = auth.uid());
drop policy if exists reports_select_own on app_ai_for_professors.reports;
create policy reports_select_own on app_ai_for_professors.reports for select to authenticated using (user_id = auth.uid());

revoke all on all tables in schema app_ai_for_professors from anon, authenticated;
grant usage on schema app_ai_for_professors to anon, authenticated;
grant select on app_ai_for_professors.shared_items, app_ai_for_professors.votes, app_ai_for_professors.reports to authenticated;

-- ---- Functions ------------------------------------------------------------------

create or replace function app_ai_for_professors.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (select 1 from platform.admins a where a.user_id = auth.uid())
$$;

-- The public list: visible items, most thumbs up first, then newest. `voted`
-- and `mine` are about the caller (false for a visitor who is not signed in).
create or replace function app_ai_for_professors.gallery(p_tag text default null)
returns table (id uuid, display_name text, title text, description text, url text, tag text, created_at timestamptz, votes bigint, voted boolean, mine boolean)
language sql stable security definer set search_path = '' as $$
  select i.id, i.display_name, i.title, i.description, i.url, i.tag, i.created_at,
    (select count(*) from app_ai_for_professors.votes v where v.item_id = i.id) as votes,
    coalesce(exists (select 1 from app_ai_for_professors.votes v where v.item_id = i.id and v.user_id = auth.uid()), false) as voted,
    coalesce(i.user_id = auth.uid(), false) as mine
  from app_ai_for_professors.shared_items i
  where not i.hidden and (p_tag is null or i.tag = p_tag)
  order by votes desc, i.created_at desc
  limit 500
$$;

create or replace function app_ai_for_professors.share_item(p_display_name text, p_title text, p_description text, p_url text, p_tag text, p_consent boolean)
returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  n integer;
  new_id uuid;
  link text;
begin
  if uid is null then raise exception 'sign-in-required' using errcode = '28000'; end if;
  if p_consent is not true then raise exception 'consent-required' using errcode = '22023'; end if;
  link := rtrim(btrim(coalesce(p_url, '')), '/');
  perform pg_advisory_xact_lock(hashtextextended('ai-for-professors:share:' || uid::text, 0));
  select count(*) into n from app_ai_for_professors.share_log where user_id = uid and created_at > now() - interval '1 day';
  if n >= 5 then raise exception 'share-limit' using errcode = '54000'; end if;
  if exists (select 1 from app_ai_for_professors.blocked_links b where b.url = link) then
    raise exception 'link-blocked' using errcode = '42501';
  end if;
  insert into app_ai_for_professors.shared_items (user_id, display_name, title, description, url, tag)
  values (uid, btrim(p_display_name), btrim(p_title), btrim(coalesce(p_description, '')), link, coalesce(nullif(btrim(p_tag), ''), 'other'))
  returning id into new_id;
  insert into app_ai_for_professors.share_log (user_id) values (uid);
  return new_id;
exception when unique_violation then
  raise exception 'already-shared' using errcode = '23505';
end
$$;

create or replace function app_ai_for_professors.remove_item(p_id uuid) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
begin
  -- A link hidden by reports or an admin is already on blocked_links, so
  -- removing it does not free it. Removal alone blocks nothing: a single report
  -- the owner cannot see must not lock the link for everyone.
  delete from app_ai_for_professors.shared_items i
  where i.id = p_id and (i.user_id = auth.uid() or app_ai_for_professors.is_admin());
  return found;
end
$$;

create or replace function app_ai_for_professors.set_vote(p_id uuid, p_on boolean) returns bigint
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  n bigint;
begin
  if uid is null then raise exception 'sign-in-required' using errcode = '28000'; end if;
  if not exists (select 1 from app_ai_for_professors.shared_items i where i.id = p_id and not i.hidden) then
    raise exception 'not-found' using errcode = 'P0002';
  end if;
  if exists (select 1 from app_ai_for_professors.shared_items i where i.id = p_id and i.user_id = uid) then
    raise exception 'own-item' using errcode = '42501';
  end if;
  if p_on then
    insert into app_ai_for_professors.votes (item_id, user_id) values (p_id, uid) on conflict do nothing;
  else
    delete from app_ai_for_professors.votes where item_id = p_id and user_id = uid;
  end if;
  select count(*) into n from app_ai_for_professors.votes where item_id = p_id;
  return n;
end
$$;

create or replace function app_ai_for_professors.report_item(p_id uuid, p_reason text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  n integer;
begin
  if uid is null then raise exception 'sign-in-required' using errcode = '28000'; end if;
  if not exists (select 1 from app_ai_for_professors.shared_items i where i.id = p_id) then
    raise exception 'not-found' using errcode = 'P0002';
  end if;
  if exists (select 1 from app_ai_for_professors.shared_items i where i.id = p_id and i.user_id = uid) then
    raise exception 'own-item' using errcode = '42501';
  end if;
  -- Control characters (a pasted tab or line break) become spaces rather than an error.
  insert into app_ai_for_professors.reports (item_id, user_id, reason)
  values (p_id, uid, left(btrim(regexp_replace(coalesce(p_reason, ''), '[[:cntrl:]]', ' ', 'g')), 300))
  on conflict do nothing;
  select count(*) into n from app_ai_for_professors.reports where item_id = p_id;
  if n >= 3 then
    update app_ai_for_professors.shared_items set hidden = true, hidden_reason = 'reports' where id = p_id and not hidden;
    insert into app_ai_for_professors.blocked_links (url, reason)
    select url, 'reports' from app_ai_for_professors.shared_items where id = p_id
    on conflict do nothing;
  end if;
  return true;
end
$$;

-- Admins: every item with its report count; hide, restore (which clears the reports) or delete.
create or replace function app_ai_for_professors.admin_items()
returns table (id uuid, display_name text, title text, url text, tag text, created_at timestamptz, hidden boolean, hidden_reason text, votes bigint, reports bigint, reasons text[])
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app_ai_for_professors.is_admin() then raise exception 'admin-only' using errcode = '42501'; end if;
  return query
    select i.id, i.display_name, i.title, i.url, i.tag, i.created_at, i.hidden, i.hidden_reason,
      (select count(*) from app_ai_for_professors.votes v where v.item_id = i.id),
      (select count(*) from app_ai_for_professors.reports r where r.item_id = i.id),
      array(select r.reason from app_ai_for_professors.reports r where r.item_id = i.id and r.reason <> '' order by r.created_at)
    from app_ai_for_professors.shared_items i
    order by i.hidden desc, i.created_at desc;
end
$$;

create or replace function app_ai_for_professors.admin_set_hidden(p_id uuid, p_hidden boolean) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not app_ai_for_professors.is_admin() then raise exception 'admin-only' using errcode = '42501'; end if;
  if not p_hidden then
    delete from app_ai_for_professors.reports where item_id = p_id;
    delete from app_ai_for_professors.blocked_links b using app_ai_for_professors.shared_items i where i.id = p_id and b.url = i.url;
  else
    insert into app_ai_for_professors.blocked_links (url, reason)
    select url, 'admin' from app_ai_for_professors.shared_items where id = p_id
    on conflict (url) do update set reason = 'admin';
  end if;
  update app_ai_for_professors.shared_items
    set hidden = p_hidden, hidden_reason = case when p_hidden then 'admin' else null end
    where id = p_id;
  return found;
end
$$;

-- Admins: the blocked links, and unblocking one whose item is gone (an item still
-- listed is restored with admin_set_hidden, which also unblocks its link).
create or replace function app_ai_for_professors.admin_blocked_links()
returns table (url text, reason text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app_ai_for_professors.is_admin() then raise exception 'admin-only' using errcode = '42501'; end if;
  return query select b.url, b.reason, b.created_at from app_ai_for_professors.blocked_links b order by b.created_at desc;
end
$$;

create or replace function app_ai_for_professors.admin_unblock_link(p_url text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not app_ai_for_professors.is_admin() then raise exception 'admin-only' using errcode = '42501'; end if;
  delete from app_ai_for_professors.blocked_links where url = rtrim(btrim(p_url), '/');
  return found;
end
$$;

-- For the HintWise admin list (service role only): items shared per person.
create or replace function app_ai_for_professors.admin_user_counts()
returns table (user_id uuid, counts jsonb)
language sql stable security definer set search_path = '' as $$
  select i.user_id, jsonb_build_object('shared', count(*)) from app_ai_for_professors.shared_items i group by i.user_id
$$;
comment on function app_ai_for_professors.admin_user_counts() is 'For the HintWise admin list (service role only): gallery items per person.';

-- ---- Grants on functions --------------------------------------------------------------

revoke all on all functions in schema app_ai_for_professors from public, anon, authenticated;
grant execute on function app_ai_for_professors.gallery(text) to anon, authenticated;
grant execute on function app_ai_for_professors.share_item(text, text, text, text, text, boolean), app_ai_for_professors.remove_item(uuid),
  app_ai_for_professors.set_vote(uuid, boolean), app_ai_for_professors.report_item(uuid, text),
  app_ai_for_professors.is_admin(), app_ai_for_professors.admin_items(), app_ai_for_professors.admin_set_hidden(uuid, boolean),
  app_ai_for_professors.admin_blocked_links(), app_ai_for_professors.admin_unblock_link(text) to authenticated;
grant execute on function app_ai_for_professors.admin_user_counts() to service_role;

-- ---- The LLM gateway ------------------------------------------------------------------
-- The course's row, inserted switched off: the platform defaults (the top model,
-- 4096 tokens, no per-person caps) are not what the owner chose. The Plabs
-- session sets the caps and switches it on, after the owner's yes, before the
-- course's live flag (inbox 2026-12-16-ai-for-professors-gateway-caps; the
-- owner, 16 December 2026, question 24: the cheapest model by default, 10 runs
-- a person a day and 30 a week, the app's default $2 a day).
insert into platform.llm_apps (slug, enabled) values ('ai-for-professors', false) on conflict do nothing;
