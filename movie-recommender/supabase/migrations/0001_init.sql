-- Movie Recommender: migration 0001 (SPEC.md section 5). Schema app_movie_recommender.
--
-- Applied by the Deploy workflow (`supabase: true` in deploy/target.yml) as the database owner; written so that it
-- can run twice. It creates, alters, grants and revokes only in app_movie_recommender; its functions read
-- auth.users, platform.admins and platform.profiles and write nothing outside the schema.
--
-- What holds the hiding rules:
--   - the browser writes no table: every write, and every read that crosses two people, is a security definer
--     function with search_path = '' below, and the page reads only its own rows directly (people, members, marks);
--   - groups, invitations, together and titles have row level security on and no policy (check-schema warns
--     "RLS is on but has no policy" for these four, by design) and no grant at all;
--   - grants are revoked from public, anon and authenticated first, then given one by one at the end (S3-2): only
--     the functions of the contract are executable, by authenticated only; the helpers (their names start with an
--     underscore) by nobody.
--
-- Bounds (AC-25): a person holds at most 10,000 marks, counted under the person's advisory lock by the one helper
-- _claim_marks, which every function that creates a mark calls before it writes; titles hold at most 50,000 rows,
-- counted under one catalog lock. Lock order, everywhere: the person's lock, then a group row (for update), then the
-- catalog lock. Each count runs at READ COMMITTED, the Data API's level: no isolation setting is changed here, and
-- none may be set for the app's roles (knowledge/README.md, 2026-12-28). Every writing function is volatile, so each
-- statement after a lock sees what the transaction before it committed.
--
-- The database functions refuse any title value outside the bounds as bad_input and cut nothing; the /api
-- function's mapping brings TMDB's values inside them (S3-1; src/server/tmdb.ts).

create schema if not exists app_movie_recommender;
comment on schema app_movie_recommender is 'Movie Recommender: two invited people''s marks and ratings of films and series, and a cache of TMDB facts. Dropping the schema retires the app.';

-- ---- Tables ------------------------------------------------------------------------------------------------------

create table if not exists app_movie_recommender.people (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now()
);
comment on table app_movie_recommender.people is 'One row per person who opened the app signed in: first and last seen (last at most once an hour). Written only by touch_person.';

create table if not exists app_movie_recommender.groups (
  id uuid primary key default gen_random_uuid(),
  started_by uuid not null unique references auth.users(id) on delete cascade,
  max_members integer not null default 2 check (max_members between 2 and 8),
  created_at timestamptz not null default now()
);
comment on table app_movie_recommender.groups is 'A pair: the starter and at most max_members members. Functions only.';

create table if not exists app_movie_recommender.members (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  group_id uuid not null references app_movie_recommender.groups(id) on delete cascade,
  joined_at timestamptz not null default now(),
  share_titles boolean not null default false,
  share_loved boolean not null default false
);
comment on table app_movie_recommender.members is 'Who is in which pair, since when, and their two sharing switches (used from milestones 2 and 5).';
create index if not exists members_group_idx on app_movie_recommender.members (group_id);

create table if not exists app_movie_recommender.invitations (
  group_id uuid primary key references app_movie_recommender.groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
comment on table app_movie_recommender.invitations is 'At most one invitation per pair: the SHA-256 of its code only, never the code. Functions only.';

create table if not exists app_movie_recommender.marks (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  media text not null check (media in ('movie', 'tv')),
  tmdb_id integer not null check (tmdb_id > 0),
  seen boolean not null default false,
  rating smallint check (rating between 1 and 4),
  skipped boolean not null default false,
  intent text check (intent in ('want', 'not_for_me')),
  private boolean not null default false,
  together_answered boolean not null default false,
  source text not null default 'tap' check (source in ('tap', 'netflix', 'prime')),
  episodes integer check (episodes between 0 and 100000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, media, tmdb_id),
  constraint marks_rating_needs_seen check (rating is null or seen),
  constraint marks_skipped_is_not_a_rating check (not skipped or (seen and rating is null))
);
comment on table app_movie_recommender.marks is 'A person''s mark on one title: seen, rating (1 to 4, only when seen), skipped ("Can''t remember"). At most 10,000 per person (_claim_marks). A person reads only their own rows.';
create index if not exists marks_queue_idx on app_movie_recommender.marks (user_id, media, created_at) where seen and rating is null and not skipped;

create table if not exists app_movie_recommender.together (
  user_id uuid not null references auth.users(id) on delete cascade,
  with_user uuid not null references auth.users(id) on delete cascade,
  media text not null check (media in ('movie', 'tv')),
  tmdb_id integer not null check (tmdb_id > 0),
  created_at timestamptz not null default now(),
  primary key (user_id, media, tmdb_id),
  foreign key (user_id, media, tmdb_id) references app_movie_recommender.marks (user_id, media, tmdb_id) on delete cascade
);
comment on table app_movie_recommender.together is '"We watched this together" presses (milestone 3): at most one per own mark, removed with it. Functions only.';
create index if not exists together_with_idx on app_movie_recommender.together (with_user);

create table if not exists app_movie_recommender.titles (
  media text not null check (media in ('movie', 'tv')),
  tmdb_id integer not null check (tmdb_id > 0),
  -- listing fields, with their time
  name text check (char_length(name) between 1 and 300),
  original_name text check (char_length(original_name) between 1 and 300),
  year integer check (year between 1870 and 2100),
  poster_path text check (char_length(poster_path) <= 100 and poster_path ~ '^/[A-Za-z0-9_-]+\.(jpg|png)$'),
  language text check (language ~ '^[a-z]{2}$'),
  genre_ids integer[] check (cardinality(genre_ids) <= 10),
  vote_count integer check (vote_count >= 0),
  well_known boolean not null default false,
  fetched_at timestamptz,
  -- details (milestone 4), with their time
  runtime integer check (runtime between 0 and 100000),
  maker_ids integer[] check (cardinality(maker_ids) <= 10),
  cast_ids integer[] check (cardinality(cast_ids) <= 5),
  rec_ids integer[] check (cardinality(rec_ids) <= 20),
  details_at timestamptz,
  -- availability (milestone 6), with its time
  provider_ids integer[] check (cardinality(provider_ids) <= 20),
  providers_at timestamptz,
  primary key (media, tmdb_id)
);
comment on table app_movie_recommender.titles is 'A shared cache of TMDB facts with no person in it; returned only joined to rows the caller may see. At most 50,000 rows. Functions only.';

alter table app_movie_recommender.people enable row level security;
alter table app_movie_recommender.groups enable row level security;
alter table app_movie_recommender.members enable row level security;
alter table app_movie_recommender.invitations enable row level security;
alter table app_movie_recommender.marks enable row level security;
alter table app_movie_recommender.together enable row level security;
alter table app_movie_recommender.titles enable row level security;

-- Own rows only, and reads only (the grants below give select and nothing else).
drop policy if exists people_select_own on app_movie_recommender.people;
create policy people_select_own on app_movie_recommender.people for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists members_select_own on app_movie_recommender.members;
create policy members_select_own on app_movie_recommender.members for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists marks_select_own on app_movie_recommender.marks;
create policy marks_select_own on app_movie_recommender.marks for select to authenticated using (user_id = (select auth.uid()));

-- ---- Helpers (executable by nobody) ----------------------------------------------------------------------------

create or replace function app_movie_recommender._no(p_code text) returns jsonb
language sql immutable set search_path = '' as $$
  select pg_catalog.jsonb_build_object('ok', false, 'error', p_code)
$$;

create or replace function app_movie_recommender._me() returns uuid
language plpgsql stable set search_path = '' as $$
declare v uuid := auth.uid();
begin
  if v is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  return v;
end $$;

-- The person's lock: held to the end of the transaction. Every function that creates or removes a person's marks,
-- or changes their own membership, takes it first; a change to the pair also locks the group row.
create or replace function app_movie_recommender._lock_person(p_user uuid) returns void
language sql volatile set search_path = '' as $$
  select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('app_movie_recommender:person:' || p_user::text, 0))
$$;

create or replace function app_movie_recommender._lock_catalog() returns void
language sql volatile set search_path = '' as $$
  select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('app_movie_recommender:catalog', 0))
$$;

-- The other member of the caller's pair, or null.
create or replace function app_movie_recommender._partner_of(p_user uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select o.user_id from app_movie_recommender.members m
    join app_movie_recommender.members o on o.group_id = m.group_id and o.user_id <> m.user_id
  where m.user_id = p_user
  order by o.joined_at, o.user_id
  limit 1
$$;

-- The partner's key (CR-9): the same text for one membership of a person, a different one for their next, and no
-- date, time or id in it. Built from epoch microseconds, so it does not depend on the session's time zone; my_status
-- and both_liked both return it through this one function, so they always describe one partner the same way.
create or replace function app_movie_recommender._partner_key(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
           m.user_id::text || ':' || (extract(epoch from m.joined_at) * 1000000)::bigint::text, 'UTF8')), 'hex')
  from app_movie_recommender.members m where m.user_id = p_user
$$;

-- A person's name as the other member sees it: the HintWise profile's display name, else the account's full_name or
-- name, else "your partner"; never the email address as a whole.
create or replace function app_movie_recommender._name_of(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select nullif(pg_catalog.btrim(p.display_name), '') from platform.profiles p where p.id = p_user),
    (select nullif(pg_catalog.btrim(u.raw_user_meta_data ->> 'full_name'), '') from auth.users u where u.id = p_user),
    (select nullif(pg_catalog.btrim(u.raw_user_meta_data ->> 'name'), '') from auth.users u where u.id = p_user),
    'your partner')
$$;

create or replace function app_movie_recommender._is_admin(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from platform.admins a where a.user_id = p_user)
$$;

-- True for a JSON number that is a whole number from p_min to p_max.
create or replace function app_movie_recommender._int_in(p_value jsonb, p_min bigint, p_max bigint) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(pg_catalog.jsonb_typeof(p_value) = 'number'
    and (p_value #>> '{}')::numeric = pg_catalog.trunc((p_value #>> '{}')::numeric)
    and (p_value #>> '{}')::numeric between p_min and p_max, false)
$$;

-- A title item (section 5, Rules): the /api/titles item as AC-17 maps it. Other keys are ignored. Every value must be
-- inside its bounds; nothing is cut here (S3-1).
create or replace function app_movie_recommender._valid_title(p jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  g jsonb;
begin
  if p is null or pg_catalog.jsonb_typeof(p) <> 'object' then return false; end if;
  if pg_catalog.jsonb_typeof(p -> 'name') is distinct from 'string'
     or pg_catalog.char_length(p ->> 'name') not between 1 and 300 then return false; end if;
  if pg_catalog.jsonb_typeof(p -> 'originalName') is distinct from 'string'
     or pg_catalog.char_length(p ->> 'originalName') not between 1 and 300 then return false; end if;
  if coalesce(pg_catalog.jsonb_typeof(p -> 'year'), 'null') <> 'null'
     and not app_movie_recommender._int_in(p -> 'year', 1870, 2100) then return false; end if;
  if coalesce(pg_catalog.jsonb_typeof(p -> 'poster'), 'null') <> 'null'
     and not (pg_catalog.jsonb_typeof(p -> 'poster') = 'string' and pg_catalog.char_length(p ->> 'poster') <= 100
              and (p ->> 'poster') ~ '^/[A-Za-z0-9_-]+\.(jpg|png)$') then return false; end if;
  if coalesce(pg_catalog.jsonb_typeof(p -> 'language'), 'null') <> 'null'
     and not (pg_catalog.jsonb_typeof(p -> 'language') = 'string' and (p ->> 'language') ~ '^[a-z]{2}$') then return false; end if;
  if pg_catalog.jsonb_typeof(p -> 'genreIds') is distinct from 'array' or pg_catalog.jsonb_array_length(p -> 'genreIds') > 10 then return false; end if;
  for g in select e from pg_catalog.jsonb_array_elements(p -> 'genreIds') e loop
    if not app_movie_recommender._int_in(g, 1, 2147483647) then return false; end if;
  end loop;
  if not app_movie_recommender._int_in(p -> 'voteCount', 0, 2147483647) then return false; end if;
  return true;
end $$;

-- The batch of a writing function: a JSON array of at most 100 objects, each with a media and an id, no key twice.
-- p_kind 'set' (set_marks), 'tap' (tap_marks) or 'key' (my_marks, which allows 200). Returns false for anything else.
create or replace function app_movie_recommender._valid_batch(p_items jsonb, p_kind text) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  it jsonb;
  n integer;
  cap integer := case when p_kind = 'key' then 200 else 100 end;
begin
  if p_items is null or pg_catalog.jsonb_typeof(p_items) <> 'array' then return false; end if;
  n := pg_catalog.jsonb_array_length(p_items);
  if n > cap then return false; end if;
  for it in select e from pg_catalog.jsonb_array_elements(p_items) e loop
    if pg_catalog.jsonb_typeof(it) <> 'object' then return false; end if;
    if pg_catalog.jsonb_typeof(it -> 'media') is distinct from 'string' or (it ->> 'media') not in ('movie', 'tv') then return false; end if;
    if not app_movie_recommender._int_in(it -> 'id', 1, 2147483647) then return false; end if;
    if p_kind in ('set', 'tap') then
      if pg_catalog.jsonb_typeof(it -> 'seen') is distinct from 'boolean' then return false; end if;
      if coalesce(pg_catalog.jsonb_typeof(it -> 'title'), 'null') <> 'null' and not app_movie_recommender._valid_title(it -> 'title') then return false; end if;
    end if;
    if p_kind = 'set' then
      if pg_catalog.jsonb_typeof(it -> 'skipped') is distinct from 'boolean' then return false; end if;
      if coalesce(pg_catalog.jsonb_typeof(it -> 'rating'), 'null') <> 'null' then
        if not app_movie_recommender._int_in(it -> 'rating', 1, 4) then return false; end if;
        -- a rating only on a seen title, and "Can't remember" is not a rating
        if not (it -> 'seen')::boolean or (it -> 'skipped')::boolean then return false; end if;
      end if;
      if (it -> 'skipped')::boolean and not (it -> 'seen')::boolean then return false; end if;
    end if;
  end loop;
  -- no (media, id) twice in one batch
  if (select count(distinct (e ->> 'media', (e ->> 'id')::numeric)) from pg_catalog.jsonb_array_elements(p_items) e) <> n then return false; end if;
  return true;
end $$;

-- The one helper every function that creates a mark calls (section 5): it takes the person's lock first, then looks
-- which of the keys already have a row, then counts. True when the rows it would add keep the person at 10,000 or
-- fewer. p_new_only: for tap_marks, where an item with seen false adds a row only when there is none (it still counts
-- as a new row then).
create or replace function app_movie_recommender._claim_marks(p_user uuid, p_keys jsonb) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  adding integer;
  held integer;
begin
  perform app_movie_recommender._lock_person(p_user);
  select count(*) into adding
  from pg_catalog.jsonb_array_elements(p_keys) e
  where not exists (select 1 from app_movie_recommender.marks m
                    where m.user_id = p_user and m.media = e ->> 'media' and m.tmdb_id = (e ->> 'id')::numeric::integer);
  if adding = 0 then return true; end if;
  select count(*) into held from app_movie_recommender.marks m where m.user_id = p_user;
  return held + adding <= 10000;
end $$;

-- Writes the listing fields of the batch's titles, with fetched_at, under the catalog lock; false (and nothing
-- written) when the new rows would take the catalog past 50,000. The rows are written in (media, id) order.
create or replace function app_movie_recommender._save_listings(p_items jsonb) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  adding integer;
  total integer;
begin
  if not exists (select 1 from pg_catalog.jsonb_array_elements(p_items) e where coalesce(pg_catalog.jsonb_typeof(e -> 'title'), 'null') = 'object') then
    return true;
  end if;
  perform app_movie_recommender._lock_catalog();
  select count(*) into adding
  from pg_catalog.jsonb_array_elements(p_items) e
  where pg_catalog.jsonb_typeof(e -> 'title') = 'object'
    and not exists (select 1 from app_movie_recommender.titles t where t.media = e ->> 'media' and t.tmdb_id = (e ->> 'id')::numeric::integer);
  if adding > 0 then
    select count(*) into total from app_movie_recommender.titles;
    if total + adding > 50000 then return false; end if;
  end if;
  insert into app_movie_recommender.titles as t (media, tmdb_id, name, original_name, year, poster_path, language, genre_ids, vote_count, fetched_at)
  select e ->> 'media', (e ->> 'id')::numeric::integer,
         e #>> '{title,name}', e #>> '{title,originalName}', (e #>> '{title,year}')::numeric::integer,
         e #>> '{title,poster}', e #>> '{title,language}',
         array(select g::text::numeric::integer from pg_catalog.jsonb_array_elements(e #> '{title,genreIds}') g),
         (e #>> '{title,voteCount}')::numeric::integer, pg_catalog.now()
  from pg_catalog.jsonb_array_elements(p_items) e
  where pg_catalog.jsonb_typeof(e -> 'title') = 'object'
  order by e ->> 'media', (e ->> 'id')::numeric::integer
  on conflict (media, tmdb_id) do update set
    name = excluded.name, original_name = excluded.original_name, year = excluded.year, poster_path = excluded.poster_path,
    language = excluded.language, genre_ids = excluded.genre_ids, vote_count = excluded.vote_count, fetched_at = excluded.fetched_at;
  return true;
end $$;

-- A card (section 5, Rules) for a key, from the shared cache; name and the rest null when the title is not stored.
create or replace function app_movie_recommender._card(p_media text, p_id integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'media', p_media, 'id', p_id,
    'name', t.name, 'year', t.year, 'poster', t.poster_path, 'language', t.language,
    'stale', t.fetched_at is null or t.fetched_at < pg_catalog.now() - interval '150 days')
  from (select 1) one
    left join app_movie_recommender.titles t on t.media = p_media and t.tmdb_id = p_id
$$;

-- Removes the together rows among the people given, both ways (leaving, removing).
create or replace function app_movie_recommender._drop_together(p_a uuid, p_others uuid[]) returns void
language sql volatile security definer set search_path = '' as $$
  delete from app_movie_recommender.together t
  where (t.user_id = p_a and t.with_user = any (p_others)) or (t.with_user = p_a and t.user_id = any (p_others))
$$;

-- ---- The functions of the contract (milestone 1) --------------------------------------------------------------

-- AC-26: records first and last seen, last seen at most once an hour.
create or replace function app_movie_recommender.touch_person() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := app_movie_recommender._me();
begin
  insert into app_movie_recommender.people as p (user_id) values (me)
  on conflict (user_id) do update set last_seen = pg_catalog.now()
    where p.last_seen < pg_catalog.now() - interval '1 hour';
  return pg_catalog.jsonb_build_object('ok', true);
end $$;

create or replace function app_movie_recommender.my_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := app_movie_recommender._me();
  g app_movie_recommender.groups;
  mine app_movie_recommender.members;
  other uuid;
  theirs app_movie_recommender.members;
  inv timestamptz;
begin
  select * into mine from app_movie_recommender.members m where m.user_id = me;
  if mine.user_id is not null then
    select * into g from app_movie_recommender.groups x where x.id = mine.group_id;
    other := app_movie_recommender._partner_of(me);
    if other is not null then
      select * into theirs from app_movie_recommender.members m where m.user_id = other;
    end if;
    if g.started_by = me then
      select i.expires_at into inv from app_movie_recommender.invitations i where i.group_id = g.id and i.expires_at > pg_catalog.now();
    end if;
  end if;
  return pg_catalog.jsonb_build_object(
    'ok', true,
    'me', me,
    'member', mine.user_id is not null,
    'starter', mine.user_id is not null and g.started_by = me,
    'admin', app_movie_recommender._is_admin(me),
    -- the partner's name and key: the page tells two partners apart by both, never by the name alone (CR-9)
    'partner', case when other is null then null else pg_catalog.jsonb_build_object('name', app_movie_recommender._name_of(other), 'key', app_movie_recommender._partner_key(other)) end,
    'invite', case when inv is null then null else pg_catalog.jsonb_build_object('expires_at', pg_catalog.to_jsonb(inv) #>> '{}') end,
    'has_marks', exists (select 1 from app_movie_recommender.marks m where m.user_id = me),
    'share', pg_catalog.jsonb_build_object(
      'titles_mine', coalesce(mine.share_titles, false),
      'titles_on', coalesce(mine.share_titles and theirs.share_titles, false),
      'loved_mine', coalesce(mine.share_loved, false),
      'loved_on', coalesce(mine.share_loved and theirs.share_loved, false)));
end $$;

-- AC-3.
create or replace function app_movie_recommender.start_group(p_me uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := app_movie_recommender._me();
  gid uuid;
begin
  if p_me is distinct from me then return app_movie_recommender._no('session_changed'); end if;
  if not app_movie_recommender._is_admin(me) then return app_movie_recommender._no('not_admin'); end if;
  perform app_movie_recommender._lock_person(me);
  if exists (select 1 from app_movie_recommender.members m where m.user_id = me)
     or exists (select 1 from app_movie_recommender.groups x where x.started_by = me) then
    return app_movie_recommender._no('already_member');
  end if;
  insert into app_movie_recommender.groups (started_by) values (me) returning id into gid;
  insert into app_movie_recommender.members (user_id, group_id) values (me, gid);
  return pg_catalog.jsonb_build_object('ok', true);
end $$;

-- AC-4: the code is 24 hex characters from two random UUIDs (their first 12 characters, which are all random);
-- only its SHA-256 is kept. A new invitation replaces the group's one.
create or replace function app_movie_recommender.create_invite(p_me uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := app_movie_recommender._me();
  g app_movie_recommender.groups;
  code text;
  expires timestamptz := pg_catalog.now() + interval '7 days';
begin
  if p_me is distinct from me then return app_movie_recommender._no('session_changed'); end if;
  perform app_movie_recommender._lock_person(me);
  select x.* into g from app_movie_recommender.members m join app_movie_recommender.groups x on x.id = m.group_id
    where m.user_id = me for update of x;
  if g.id is null then return app_movie_recommender._no('not_member'); end if;
  if g.started_by <> me then return app_movie_recommender._no('not_starter'); end if;
  if (select count(*) from app_movie_recommender.members m where m.group_id = g.id) >= g.max_members then
    return app_movie_recommender._no('group_full');
  end if;
  code := pg_catalog.left(pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''), 12)
       || pg_catalog.left(pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''), 12);
  insert into app_movie_recommender.invitations as i (group_id, user_id, code_hash, created_at, expires_at)
  values (g.id, me, pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(code, 'UTF8')), 'hex'), pg_catalog.now(), expires)
  on conflict (group_id) do update set user_id = excluded.user_id, code_hash = excluded.code_hash,
    created_at = excluded.created_at, expires_at = excluded.expires_at;
  return pg_catalog.jsonb_build_object('ok', true, 'code', code, 'expires_at', pg_catalog.to_jsonb(expires) #>> '{}');
end $$;

-- The hash of a typed code, read without case, spaces or dashes; null for anything that cannot be a code (the input
-- is capped at 100 characters before it is read).
create or replace function app_movie_recommender._code_hash(p_code text) returns text
language plpgsql immutable set search_path = '' as $$
declare c text;
begin
  if p_code is null or pg_catalog.char_length(p_code) > 100 then return null; end if;
  c := pg_catalog.lower(pg_catalog.regexp_replace(p_code, '[\s-]', '', 'g'));
  if c !~ '^[0-9a-f]{24}$' then return null; end if;
  return pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(c, 'UTF8')), 'hex');
end $$;

create or replace function app_movie_recommender.preview_invite(p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := app_movie_recommender._me();
  inviter uuid;
begin
  if exists (select 1 from app_movie_recommender.members m where m.user_id = me) then
    return app_movie_recommender._no('already_member');
  end if;
  select i.user_id into inviter from app_movie_recommender.invitations i
    where i.code_hash = app_movie_recommender._code_hash(p_code) and i.expires_at > pg_catalog.now();
  if inviter is null then return app_movie_recommender._no('invalid_code'); end if;
  return pg_catalog.jsonb_build_object('ok', true, 'me', me, 'inviter_name', app_movie_recommender._name_of(inviter));
end $$;

-- AC-6, AC-7: locks the group row, then counts members; deletes the invitation. Of two people accepting one code at
-- once, the second finds the invitation gone once the first commits.
create or replace function app_movie_recommender.accept_invite(p_me uuid, p_code text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := app_movie_recommender._me();
  h text := app_movie_recommender._code_hash(p_code);
  gid uuid;
  g app_movie_recommender.groups;
begin
  if p_me is distinct from me then return app_movie_recommender._no('session_changed'); end if;
  perform app_movie_recommender._lock_person(me);
  if exists (select 1 from app_movie_recommender.members m where m.user_id = me) then
    return app_movie_recommender._no('already_member');
  end if;
  select i.group_id into gid from app_movie_recommender.invitations i where i.code_hash = h and i.expires_at > pg_catalog.now();
  if gid is null then return app_movie_recommender._no('invalid_code'); end if;
  select * into g from app_movie_recommender.groups x where x.id = gid for update;
  -- read again under the group's lock: another acceptance may have used it meanwhile
  if g.id is null or not exists (select 1 from app_movie_recommender.invitations i
                                 where i.group_id = gid and i.code_hash = h and i.expires_at > pg_catalog.now()) then
    return app_movie_recommender._no('invalid_code');
  end if;
  if (select count(*) from app_movie_recommender.members m where m.group_id = gid) >= g.max_members then
    return app_movie_recommender._no('group_full');
  end if;
  insert into app_movie_recommender.members (user_id, group_id) values (me, gid);
  delete from app_movie_recommender.invitations i where i.group_id = gid;
  return pg_catalog.jsonb_build_object('ok', true);
end $$;

-- AC-8: the joined person leaves alone; the starter's leaving deletes the group. Marks stay.
create or replace function app_movie_recommender.leave_group(p_me uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := app_movie_recommender._me();
  g app_movie_recommender.groups;
  everyone uuid[];
begin
  if p_me is distinct from me then return app_movie_recommender._no('session_changed'); end if;
  perform app_movie_recommender._lock_person(me);
  select x.* into g from app_movie_recommender.members m join app_movie_recommender.groups x on x.id = m.group_id
    where m.user_id = me for update of x;
  if g.id is null then return app_movie_recommender._no('not_member'); end if;
  select array_agg(m.user_id) into everyone from app_movie_recommender.members m where m.group_id = g.id;
  if g.started_by = me then
    -- everyone leaves: every pair in the group loses its together rows
    delete from app_movie_recommender.together t where t.user_id = any (everyone) and t.with_user = any (everyone);
    delete from app_movie_recommender.groups x where x.id = g.id;
  else
    perform app_movie_recommender._drop_together(me, everyone);
    delete from app_movie_recommender.members m where m.user_id = me;
  end if;
  return pg_catalog.jsonb_build_object('ok', true);
end $$;

create or replace function app_movie_recommender.remove_partner(p_me uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := app_movie_recommender._me();
  g app_movie_recommender.groups;
  others uuid[];
begin
  if p_me is distinct from me then return app_movie_recommender._no('session_changed'); end if;
  perform app_movie_recommender._lock_person(me);
  select x.* into g from app_movie_recommender.members m join app_movie_recommender.groups x on x.id = m.group_id
    where m.user_id = me for update of x;
  if g.id is null then return app_movie_recommender._no('not_member'); end if;
  if g.started_by <> me then return app_movie_recommender._no('not_starter'); end if;
  select array_agg(m.user_id) into others from app_movie_recommender.members m where m.group_id = g.id and m.user_id <> me;
  if others is null then return app_movie_recommender._no('no_partner'); end if;
  delete from app_movie_recommender.together t where t.user_id = any (others || me) and t.with_user = any (others || me);
  delete from app_movie_recommender.members m where m.user_id = any (others);
  return pg_catalog.jsonb_build_object('ok', true);
end $$;

-- The rating card and Undo: replaces seen, rating and skipped of each item; a new row gets source 'tap'; seen false
-- removes the caller's together row; a title fills the listing fields.
create or replace function app_movie_recommender.set_marks(p_me uuid, p_items jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := app_movie_recommender._me();
begin
  if p_me is distinct from me then return app_movie_recommender._no('session_changed'); end if;
  if not exists (select 1 from app_movie_recommender.members m where m.user_id = me) then
    return app_movie_recommender._no('not_member');
  end if;
  if not app_movie_recommender._valid_batch(p_items, 'set') then return app_movie_recommender._no('bad_input'); end if;
  if not app_movie_recommender._claim_marks(me, p_items) then return app_movie_recommender._no('too_many'); end if;
  if not app_movie_recommender._save_listings(p_items) then return app_movie_recommender._no('catalog_full'); end if;
  insert into app_movie_recommender.marks as m (user_id, media, tmdb_id, seen, rating, skipped, source)
  select me, e ->> 'media', (e ->> 'id')::numeric::integer, (e ->> 'seen')::boolean, (e ->> 'rating')::numeric::smallint, (e ->> 'skipped')::boolean, 'tap'
  from pg_catalog.jsonb_array_elements(p_items) e
  order by e ->> 'media', (e ->> 'id')::numeric::integer
  on conflict (user_id, media, tmdb_id) do update set
    seen = excluded.seen, rating = excluded.rating, skipped = excluded.skipped, updated_at = pg_catalog.now();
  delete from app_movie_recommender.together t
  using pg_catalog.jsonb_array_elements(p_items) e
  where t.user_id = me and t.media = e ->> 'media' and t.tmdb_id = (e ->> 'id')::numeric::integer and not (e ->> 'seen')::boolean;
  return pg_catalog.jsonb_build_object('ok', true, 'saved', pg_catalog.jsonb_array_length(p_items));
end $$;

-- The grid's "Next": seen true sets seen and keeps every other field; seen false adds a not-seen row only when there
-- is no mark, and changes nothing otherwise.
create or replace function app_movie_recommender.tap_marks(p_me uuid, p_items jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := app_movie_recommender._me();
begin
  if p_me is distinct from me then return app_movie_recommender._no('session_changed'); end if;
  if not exists (select 1 from app_movie_recommender.members m where m.user_id = me) then
    return app_movie_recommender._no('not_member');
  end if;
  if not app_movie_recommender._valid_batch(p_items, 'tap') then return app_movie_recommender._no('bad_input'); end if;
  if not app_movie_recommender._claim_marks(me, p_items) then return app_movie_recommender._no('too_many'); end if;
  if not app_movie_recommender._save_listings(p_items) then return app_movie_recommender._no('catalog_full'); end if;
  insert into app_movie_recommender.marks as m (user_id, media, tmdb_id, seen, source)
  select me, e ->> 'media', (e ->> 'id')::numeric::integer, (e ->> 'seen')::boolean, 'tap'
  from pg_catalog.jsonb_array_elements(p_items) e
  order by e ->> 'media', (e ->> 'id')::numeric::integer
  on conflict (user_id, media, tmdb_id) do update set seen = true, updated_at = pg_catalog.now()
    where excluded.seen and not m.seen;
  return pg_catalog.jsonb_build_object('ok', true, 'saved', pg_catalog.jsonb_array_length(p_items));
end $$;

create or replace function app_movie_recommender.my_marks(p_keys jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := app_movie_recommender._me();
begin
  if not exists (select 1 from app_movie_recommender.members m where m.user_id = me) then
    return app_movie_recommender._no('not_member');
  end if;
  if not app_movie_recommender._valid_batch(p_keys, 'key') then return app_movie_recommender._no('bad_input'); end if;
  return pg_catalog.jsonb_build_object('ok', true, 'me', me, 'marks', coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'media', m.media, 'id', m.tmdb_id, 'seen', m.seen, 'rating', m.rating, 'skipped', m.skipped,
        'intent', m.intent, 'private', m.private) order by m.media, m.tmdb_id)
    from app_movie_recommender.marks m
    where m.user_id = me
      and (m.media, m.tmdb_id) in (select e ->> 'media', (e ->> 'id')::numeric::integer from pg_catalog.jsonb_array_elements(p_keys) e)
  ), '[]'::jsonb));
end $$;

-- The rating card's queue: own seen titles of one kind with no rating and no "Can't remember", by when marked, then
-- votes. waiting counts the same rows (own count only).
create or replace function app_movie_recommender.next_to_rate(p_media text, p_limit integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := app_movie_recommender._me();
begin
  if not exists (select 1 from app_movie_recommender.members m where m.user_id = me) then
    return app_movie_recommender._no('not_member');
  end if;
  if p_media is null or p_media not in ('movie', 'tv') or p_limit is null or p_limit not between 1 and 20 then
    return app_movie_recommender._no('bad_input');
  end if;
  return pg_catalog.jsonb_build_object('ok', true, 'me', me,
    'items', coalesce((
      select pg_catalog.jsonb_agg(app_movie_recommender._card(q.media, q.tmdb_id) || pg_catalog.jsonb_build_object('episodes', q.episodes)
               order by q.created_at, q.votes desc nulls last, q.media, q.tmdb_id)
      from (
        select m.media, m.tmdb_id, m.episodes, m.created_at, t.vote_count as votes
        from app_movie_recommender.marks m
          left join app_movie_recommender.titles t on t.media = m.media and t.tmdb_id = m.tmdb_id
        where m.user_id = me and m.media = p_media and m.seen and m.rating is null and not m.skipped
        order by m.created_at, t.vote_count desc nulls last, m.media, m.tmdb_id
        limit p_limit
      ) q), '[]'::jsonb),
    'waiting', (select count(*)::integer from app_movie_recommender.marks m
                where m.user_id = me and m.media = p_media and m.seen and m.rating is null and not m.skipped));
end $$;

-- AC-13: titles both members rated Liked or Loved, with both ratings; by the sum, highest first, then name.
create or replace function app_movie_recommender.both_liked(p_media text, p_offset integer, p_limit integer, p_language text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := app_movie_recommender._me();
  other uuid;
  lim integer := least(greatest(coalesce(p_limit, 60), 1), 60);
  got jsonb;
  n integer;
begin
  if not exists (select 1 from app_movie_recommender.members m where m.user_id = me) then
    return app_movie_recommender._no('not_member');
  end if;
  if (p_media is not null and p_media not in ('movie', 'tv')) or coalesce(p_offset, 0) < 0
     or (p_language is not null and p_language !~ '^[a-z]{2}$') then
    return app_movie_recommender._no('bad_input');
  end if;
  other := app_movie_recommender._partner_of(me);
  select coalesce(pg_catalog.jsonb_agg(x.card order by x.ord), '[]'::jsonb), count(*) into got, n
  from (
    select app_movie_recommender._card(a.media, a.tmdb_id) || pg_catalog.jsonb_build_object('mine', a.rating, 'theirs', b.rating) as card,
           row_number() over (order by a.rating + b.rating desc, t.name nulls last, a.media, a.tmdb_id) as ord
    from app_movie_recommender.marks a
      join app_movie_recommender.marks b on b.user_id = other and b.media = a.media and b.tmdb_id = a.tmdb_id
      left join app_movie_recommender.titles t on t.media = a.media and t.tmdb_id = a.tmdb_id
    where a.user_id = me and a.rating >= 3 and b.rating >= 3
      and (p_media is null or a.media = p_media)
      and (p_language is null or t.language = p_language)
    order by a.rating + b.rating desc, t.name nulls last, a.media, a.tmdb_id
    offset coalesce(p_offset, 0) limit lim + 1
  ) x;
  if n > lim then
    got := got - lim;  -- the extra row only says that another page exists
  end if;
  -- the partner these items were computed with, as my_status gives it, so the page draws them under the right name
  return pg_catalog.jsonb_build_object('ok', true, 'me', me, 'items', got, 'more', n > lim,
    'partner', case when other is null then null else pg_catalog.jsonb_build_object('name', app_movie_recommender._name_of(other), 'key', app_movie_recommender._partner_key(other)) end);
end $$;

-- For HintWise admins (the page is milestone 7): who signed in, newest first, no rating, mark, count or pairing.
create or replace function app_movie_recommender.admin_users() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := app_movie_recommender._me();
begin
  if not app_movie_recommender._is_admin(me) then return app_movie_recommender._no('not_admin'); end if;
  return pg_catalog.jsonb_build_object('ok', true, 'me', me, 'users', coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'email', x.email, 'display_name', x.display_name,
        'first_seen', pg_catalog.to_jsonb(x.first_seen) #>> '{}', 'last_seen', pg_catalog.to_jsonb(x.last_seen) #>> '{}')
      order by x.last_seen desc, x.user_id)
    from (
      select p.user_id, u.email::text as email, pr.display_name::text as display_name, p.first_seen, p.last_seen
      from app_movie_recommender.people p
        left join auth.users u on u.id = p.user_id
        left join platform.profiles pr on pr.id = p.user_id
      order by p.last_seen desc, p.user_id
      limit 2000
    ) x), '[]'::jsonb));
end $$;

-- ---- Grants ----------------------------------------------------------------------------------------------------
-- Everything is revoked first (every new function is executable by PUBLIC, and the shared project may have default
-- privileges), then only what section 5 names is granted. anon gets nothing in this file (purge_stale_titles, the one
-- function anon may run, comes with milestone 2). Each later migration revokes its own new functions before it
-- grants any (S3-2).

revoke all on schema app_movie_recommender from public, anon, authenticated;
revoke all on all tables in schema app_movie_recommender from public, anon, authenticated;
revoke all on all sequences in schema app_movie_recommender from public, anon, authenticated;
revoke all on all functions in schema app_movie_recommender from public, anon, authenticated;
grant usage on schema app_movie_recommender to authenticated;

grant select on app_movie_recommender.people to authenticated;
grant select on app_movie_recommender.members to authenticated;
grant select on app_movie_recommender.marks to authenticated;

grant execute on function app_movie_recommender.touch_person() to authenticated;
grant execute on function app_movie_recommender.my_status() to authenticated;
grant execute on function app_movie_recommender.start_group(uuid) to authenticated;
grant execute on function app_movie_recommender.create_invite(uuid) to authenticated;
grant execute on function app_movie_recommender.preview_invite(text) to authenticated;
grant execute on function app_movie_recommender.accept_invite(uuid, text) to authenticated;
grant execute on function app_movie_recommender.leave_group(uuid) to authenticated;
grant execute on function app_movie_recommender.remove_partner(uuid) to authenticated;
grant execute on function app_movie_recommender.set_marks(uuid, jsonb) to authenticated;
grant execute on function app_movie_recommender.tap_marks(uuid, jsonb) to authenticated;
grant execute on function app_movie_recommender.my_marks(jsonb) to authenticated;
grant execute on function app_movie_recommender.next_to_rate(text, integer) to authenticated;
grant execute on function app_movie_recommender.both_liked(text, integer, integer, text) to authenticated;
grant execute on function app_movie_recommender.admin_users() to authenticated;
