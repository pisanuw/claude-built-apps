-- Movie Recommender: migration 0002, milestone 2 "Rate fast" (SPEC.md section 5, the rows marked 2). Schema
-- app_movie_recommender only; written so that it can run twice, after 0001.
--
-- It adds one column (members.partner_key, F1-1) and two indexes, replaces four functions of 0001 (_partner_key,
-- next_to_rate, accept_invite, _save_listings) and adds the nine functions of milestone 2. Every new function is
-- revoked from public, anon and authenticated before it is granted (S3-2, CR-3): authenticated may run the eight
-- member functions; anon and authenticated may run purge_stale_titles, the one function anon may run. create or
-- replace keeps a replaced function's grants.
--
-- Hiding (section 5, "What each list gives away"): other_rated and next_to_rate read the other person's rows only
-- when both have title sharing on, and then only whether a title is rated (never the value) and not kept to
-- themselves; every other new function reads the caller's own rows only. Lock order as in 0001: the person's lock,
-- then a group row, then the catalog lock.

-- ---- F1-1: the partner's key, random per membership ------------------------------------------------------------
-- 0001's key hashed the partner's user id and join time, which anyone who knows the id can reverse in minutes. A
-- random value per membership reveals nothing; a new membership (leaving and joining again) gets a new one. The
-- page compares partners by name and key (CR-9); the key stays 64 hex characters.
alter table app_movie_recommender.members add column if not exists partner_key uuid not null default gen_random_uuid();
comment on column app_movie_recommender.members.partner_key is 'Random per membership; the other member sees only its SHA-256, as partner.key (F1-1). Never a date or an id.';

create or replace function app_movie_recommender._partner_key(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(m.partner_key::text, 'UTF8')), 'hex')
  from app_movie_recommender.members m where m.user_id = p_user
$$;

-- ---- Indexes for the purge (R2.1-9) ----------------------------------------------------------------------------
-- The purge first asks, without any lock, whether some title's stored facts are over 180 days old: the first index
-- makes that question a lookup, not a scan of the catalog. The second serves the purge's "no mark refers to it".
create index if not exists titles_oldest_idx on app_movie_recommender.titles (least(fetched_at, details_at, providers_at));
create index if not exists marks_title_idx on app_movie_recommender.marks (media, tmdb_id);

-- ---- R2.1-1: a new partner starts with every sharing switch off ---------------------------------------------------
-- 0001's accept_invite, word for word, with one statement more: when someone joins, every member already in the
-- group has their sharing switches turned off. Each person said yes to sharing with a named partner (AC-32), and a
-- new partner must be agreed to again. Every way to a new partner passes through here (leaving, being removed and
-- deleting an account all end in a new acceptance). create or replace keeps its grant (authenticated only).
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
  -- under the group's lock: the members already here said yes to someone else, not to the person joining
  update app_movie_recommender.members m set share_titles = false, share_loved = false
  where m.group_id = gid and (m.share_titles or m.share_loved);
  insert into app_movie_recommender.members (user_id, group_id) values (me, gid);
  delete from app_movie_recommender.invitations i where i.group_id = gid;
  return pg_catalog.jsonb_build_object('ok', true);
end $$;

-- ---- Helpers (executable by nobody) ----------------------------------------------------------------------------

-- 0001's _save_listings, with one step more (R2.2-3). unset_marks (M2) lets a person remove marks, so the 10,000-mark
-- caps no longer bound the catalog: tap_marks with listings, then unset_marks, leaves listings no one refers to. When
-- a batch would take the catalog past 50,000, the listings that no mark refers to (a press needs a mark) go first,
-- under the catalog lock, and the batch is counted again. They are nobody's: no reader shows a title without a mark.
-- Whether a row goes then depends on every pair's marks at once, and only at a full catalog: no one can make that
-- happen for one title without filling the whole catalog. Not in unset_marks: a row deleted with its last mark would
-- show the caller, by its name coming back or not, whether someone else has a mark on it (round 2's note).
create or replace function app_movie_recommender._save_listings(p_items jsonb) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  adding integer;
  total integer;
  tries integer := 0;
begin
  if not exists (select 1 from pg_catalog.jsonb_array_elements(p_items) e where coalesce(pg_catalog.jsonb_typeof(e -> 'title'), 'null') = 'object') then
    return true;
  end if;
  perform app_movie_recommender._lock_catalog();
  loop
    select count(*) into adding
    from pg_catalog.jsonb_array_elements(p_items) e
    where pg_catalog.jsonb_typeof(e -> 'title') = 'object'
      and not exists (select 1 from app_movie_recommender.titles t where t.media = e ->> 'media' and t.tmdb_id = (e ->> 'id')::numeric::integer);
    exit when adding = 0;
    select count(*) into total from app_movie_recommender.titles;
    exit when total + adding <= 50000;
    if tries > 0 then return false; end if;
    tries := 1;
    delete from app_movie_recommender.titles t
    where not exists (select 1 from app_movie_recommender.marks m where m.media = t.media and m.tmdb_id = t.tmdb_id);
  end loop;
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

-- The other member of the caller's pair when both have title sharing on (AC-32), else null.
create or replace function app_movie_recommender._sharing_partner(p_user uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select o.user_id from app_movie_recommender.members m
    join app_movie_recommender.members o on o.group_id = m.group_id and o.user_id <> m.user_id
  where m.user_id = p_user and m.share_titles and o.share_titles
  order by o.joined_at, o.user_id
  limit 1
$$;

-- A key list of at most p_cap objects {media, id}, no key twice (the 'key' batch of 0001, with its own cap).
create or replace function app_movie_recommender._valid_keys(p_keys jsonb, p_cap integer) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(pg_catalog.jsonb_typeof(p_keys) = 'array' and pg_catalog.jsonb_array_length(p_keys) <= p_cap
                  and app_movie_recommender._valid_batch(p_keys, 'key'), false)
$$;

-- ---- The functions of the contract (milestone 2) --------------------------------------------------------------

-- AC-16: "Delete my data". Removes the caller's marks and every together row that names them, then ends the
-- membership as leave_group does (the starter's leaving deletes the group). The people row stays. Non-members may
-- call it (a person no longer in a pair keeps their marks until they delete them).
create or replace function app_movie_recommender.delete_my_data(p_me uuid, p_confirm text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := app_movie_recommender._me();
  g app_movie_recommender.groups;
  gone integer;
begin
  if p_me is distinct from me then return app_movie_recommender._no('session_changed'); end if;
  if p_confirm is distinct from 'DELETE' then return app_movie_recommender._no('bad_input'); end if;
  perform app_movie_recommender._lock_person(me);
  select x.* into g from app_movie_recommender.members m join app_movie_recommender.groups x on x.id = m.group_id
    where m.user_id = me for update of x;
  delete from app_movie_recommender.together t where t.user_id = me or t.with_user = me;
  delete from app_movie_recommender.marks m where m.user_id = me;
  get diagnostics gone = row_count;
  if g.id is not null then
    if g.started_by = me then
      delete from app_movie_recommender.together t
      where t.user_id in (select m.user_id from app_movie_recommender.members m where m.group_id = g.id)
        and t.with_user in (select m.user_id from app_movie_recommender.members m where m.group_id = g.id);
      delete from app_movie_recommender.groups x where x.id = g.id;
    else
      delete from app_movie_recommender.members m where m.user_id = me;
    end if;
  end if;
  return pg_catalog.jsonb_build_object('ok', true, 'removed', gone);
end $$;

-- AC-30: removes the caller's marks on the keys (at most 100); their together rows go with them (cascade).
create or replace function app_movie_recommender.unset_marks(p_me uuid, p_keys jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := app_movie_recommender._me();
  gone integer;
begin
  if p_me is distinct from me then return app_movie_recommender._no('session_changed'); end if;
  if not exists (select 1 from app_movie_recommender.members m where m.user_id = me) then
    return app_movie_recommender._no('not_member');
  end if;
  if not app_movie_recommender._valid_keys(p_keys, 100) then return app_movie_recommender._no('bad_input'); end if;
  perform app_movie_recommender._lock_person(me);
  delete from app_movie_recommender.marks m
  using pg_catalog.jsonb_array_elements(p_keys) e
  where m.user_id = me and m.media = e ->> 'media' and m.tmdb_id = (e ->> 'id')::numeric::integer;
  get diagnostics gone = row_count;
  return pg_catalog.jsonb_build_object('ok', true, 'removed', gone);
end $$;

-- AC-36: writes the listing fields of at most 40 titles {media, id, title} (a blanked title fetched again through
-- /api/details); no mark is made. Only titles the caller has a mark on are written; the others are skipped (R2.1-8).
-- Listings that lose their last mark (unset_marks) are cleared when the catalog is full (_save_listings, R2.2-3).
-- M4 adds details and the well-known mark, M6 availability.
create or replace function app_movie_recommender.save_titles(p_me uuid, p_items jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := app_movie_recommender._me();
  it jsonb;
  mine jsonb;
begin
  if p_me is distinct from me then return app_movie_recommender._no('session_changed'); end if;
  if not exists (select 1 from app_movie_recommender.members m where m.user_id = me) then
    return app_movie_recommender._no('not_member');
  end if;
  if not app_movie_recommender._valid_keys(p_items, 40) then return app_movie_recommender._no('bad_input'); end if;
  for it in select e from pg_catalog.jsonb_array_elements(p_items) e loop
    if not app_movie_recommender._valid_title(it -> 'title') then return app_movie_recommender._no('bad_input'); end if;
  end loop;
  select coalesce(pg_catalog.jsonb_agg(e), '[]'::jsonb) into mine
  from pg_catalog.jsonb_array_elements(p_items) e
  where exists (select 1 from app_movie_recommender.marks m
                where m.user_id = me and m.media = e ->> 'media' and m.tmdb_id = (e ->> 'id')::numeric::integer);
  if not app_movie_recommender._save_listings(mine) then return app_movie_recommender._no('catalog_full'); end if;
  return pg_catalog.jsonb_build_object('ok', true, 'saved', pg_catalog.jsonb_array_length(mine));
end $$;

-- AC-37: "Keep to myself" on one of the caller's own marks.
create or replace function app_movie_recommender.set_private(p_me uuid, p_media text, p_id integer, p_private boolean) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := app_movie_recommender._me();
begin
  if p_me is distinct from me then return app_movie_recommender._no('session_changed'); end if;
  if not exists (select 1 from app_movie_recommender.members m where m.user_id = me) then
    return app_movie_recommender._no('not_member');
  end if;
  if p_media is null or p_media not in ('movie', 'tv') or p_id is null or p_id < 1 or p_private is null then
    return app_movie_recommender._no('bad_input');
  end if;
  update app_movie_recommender.marks m set private = p_private, updated_at = pg_catalog.now()
  where m.user_id = me and m.media = p_media and m.tmdb_id = p_id;
  if not found then return app_movie_recommender._no('bad_input'); end if;
  return pg_catalog.jsonb_build_object('ok', true);
end $$;

-- AC-30: the caller's seen titles, newest first, 60 a call; p_rating null (any), 1 to 4, or 0 (not rated yet, which
-- includes "Can't remember"); p_language on the stored title's original language.
create or replace function app_movie_recommender.my_ratings(p_media text, p_rating integer, p_language text, p_offset integer, p_limit integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := app_movie_recommender._me();
  lim integer := least(greatest(coalesce(p_limit, 60), 1), 60);
  got jsonb;
  n integer;
begin
  if not exists (select 1 from app_movie_recommender.members m where m.user_id = me) then
    return app_movie_recommender._no('not_member');
  end if;
  if (p_media is not null and p_media not in ('movie', 'tv')) or (p_rating is not null and p_rating not between 0 and 4)
     or (p_language is not null and p_language !~ '^[a-z]{2}$') or coalesce(p_offset, 0) < 0 then
    return app_movie_recommender._no('bad_input');
  end if;
  select coalesce(pg_catalog.jsonb_agg(x.card order by x.ord), '[]'::jsonb), count(*) into got, n
  from (
    select app_movie_recommender._card(m.media, m.tmdb_id)
             || pg_catalog.jsonb_build_object('rating', m.rating, 'skipped', m.skipped, 'private', m.private) as card,
           row_number() over (order by m.created_at desc, m.media, m.tmdb_id) as ord
    from app_movie_recommender.marks m
      left join app_movie_recommender.titles t on t.media = m.media and t.tmdb_id = m.tmdb_id
    where m.user_id = me and m.seen
      and (p_media is null or m.media = p_media)
      and (p_rating is null or (p_rating = 0 and m.rating is null) or m.rating = p_rating)
      and (p_language is null or t.language = p_language)
    order by m.created_at desc, m.media, m.tmdb_id
    offset coalesce(p_offset, 0) limit lim + 1
  ) x;
  if n > lim then got := got - lim; end if;
  return pg_catalog.jsonb_build_object('ok', true, 'me', me, 'items', got, 'more', n > lim);
end $$;

-- AC-32: the caller's own sharing switches; null leaves a switch as it is. Returns share as my_status does.
create or replace function app_movie_recommender.set_sharing(p_me uuid, p_titles boolean, p_loved boolean) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := app_movie_recommender._me();
  mine app_movie_recommender.members;
  theirs app_movie_recommender.members;
begin
  if p_me is distinct from me then return app_movie_recommender._no('session_changed'); end if;
  update app_movie_recommender.members m
    set share_titles = coalesce(p_titles, m.share_titles), share_loved = coalesce(p_loved, m.share_loved)
  where m.user_id = me returning m.* into mine;
  if mine.user_id is null then return app_movie_recommender._no('not_member'); end if;
  select * into theirs from app_movie_recommender.members m where m.user_id = app_movie_recommender._partner_of(me);
  return pg_catalog.jsonb_build_object('ok', true, 'share', pg_catalog.jsonb_build_object(
    'titles_mine', mine.share_titles,
    'titles_on', coalesce(mine.share_titles and theirs.share_titles, false),
    'loved_mine', mine.share_loved,
    'loved_on', coalesce(mine.share_loved and theirs.share_loved, false)));
end $$;

-- AC-33, AC-34: up to 6 titles of one kind, with a stored year in the range (and the language, if given), that the
-- other has rated, has not kept to themselves, and the caller has no mark on; ordered by a hash of the caller and
-- the title, so neither the values nor the times of the other's ratings show. Empty unless both have title sharing
-- on. The titles must be stored, so the range and language can be checked.
create or replace function app_movie_recommender.other_rated(p_media text, p_from_year integer, p_to_year integer, p_language text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := app_movie_recommender._me();
  other uuid;
begin
  if not exists (select 1 from app_movie_recommender.members m where m.user_id = me) then
    return app_movie_recommender._no('not_member');
  end if;
  if p_media is null or p_media not in ('movie', 'tv') or p_from_year is null or p_to_year is null
     or p_from_year not between 1870 and 2100 or p_to_year not between 1870 and 2100 or p_from_year > p_to_year
     or (p_language is not null and p_language !~ '^[a-z]{2}$') then
    return app_movie_recommender._no('bad_input');
  end if;
  other := app_movie_recommender._sharing_partner(me);
  return pg_catalog.jsonb_build_object('ok', true, 'me', me, 'items', coalesce((
    select pg_catalog.jsonb_agg(app_movie_recommender._card(q.media, q.tmdb_id) order by q.h, q.media, q.tmdb_id)
    from (
      select b.media, b.tmdb_id, pg_catalog.md5(me::text || ':' || b.media || ':' || b.tmdb_id::text) as h
      from app_movie_recommender.marks b
        join app_movie_recommender.titles t on t.media = b.media and t.tmdb_id = b.tmdb_id
      where other is not null and b.user_id = other and b.media = p_media and b.rating is not null and not b.private
        and t.name is not null and t.year between p_from_year and p_to_year
        and (p_language is null or t.language = p_language)
        and not exists (select 1 from app_movie_recommender.marks a where a.user_id = me and a.media = b.media and a.tmdb_id = b.tmdb_id)
      order by h, b.media, b.tmdb_id
      limit 6
    ) q), '[]'::jsonb));
end $$;

-- The rating card's queue (replaces 0001's): with title sharing on for both, the caller's waiting titles that the
-- other has rated (and not kept to themselves) come first (AC-33); then by when marked, then votes. Only whether the
-- other rated a title is read, never the value (AC-34). waiting is the caller's own count, as before.
create or replace function app_movie_recommender.next_to_rate(p_media text, p_limit integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := app_movie_recommender._me();
  other uuid;
begin
  if not exists (select 1 from app_movie_recommender.members m where m.user_id = me) then
    return app_movie_recommender._no('not_member');
  end if;
  if p_media is null or p_media not in ('movie', 'tv') or p_limit is null or p_limit not between 1 and 20 then
    return app_movie_recommender._no('bad_input');
  end if;
  other := app_movie_recommender._sharing_partner(me);
  return pg_catalog.jsonb_build_object('ok', true, 'me', me,
    'items', coalesce((
      select pg_catalog.jsonb_agg(app_movie_recommender._card(q.media, q.tmdb_id) || pg_catalog.jsonb_build_object('episodes', q.episodes)
               order by q.first desc, q.created_at, q.votes desc nulls last, q.media, q.tmdb_id)
      from (
        select m.media, m.tmdb_id, m.episodes, m.created_at, t.vote_count as votes,
               (other is not null and exists (select 1 from app_movie_recommender.marks b
                  where b.user_id = other and b.media = m.media and b.tmdb_id = m.tmdb_id and b.rating is not null and not b.private)) as first
        from app_movie_recommender.marks m
          left join app_movie_recommender.titles t on t.media = m.media and t.tmdb_id = m.tmdb_id
        where m.user_id = me and m.media = p_media and m.seen and m.rating is null and not m.skipped
        order by first desc, m.created_at, t.vote_count desc nulls last, m.media, m.tmdb_id
        limit p_limit
      ) q), '[]'::jsonb),
    'waiting', (select count(*)::integer from app_movie_recommender.marks m
                where m.user_id = me and m.media = p_media and m.seen and m.rating is null and not m.skipped));
end $$;

-- AC-35: "Download my data": the caller's own rows only, nothing of the other person. Non-members may call it.
create or replace function app_movie_recommender.export_my_data() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := app_movie_recommender._me();
  mine app_movie_recommender.members;
  p app_movie_recommender.people;
begin
  select * into mine from app_movie_recommender.members m where m.user_id = me;
  select * into p from app_movie_recommender.people x where x.user_id = me;
  return pg_catalog.jsonb_build_object('ok', true, 'me', me,
    'format', 'movie-recommender-export-1',
    'marks', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'media', q.media, 'id', q.tmdb_id, 'name', q.name, 'seen', q.seen, 'rating', q.rating, 'skipped', q.skipped,
          'intent', q.intent, 'private', q.private, 'source', q.source, 'episodes', q.episodes,
          'together_answered', q.together_answered,
          'created_at', pg_catalog.to_jsonb(q.created_at) #>> '{}', 'updated_at', pg_catalog.to_jsonb(q.updated_at) #>> '{}')
        order by q.media, q.tmdb_id)
      from (
        select m.*, t.name from app_movie_recommender.marks m
          left join app_movie_recommender.titles t on t.media = m.media and t.tmdb_id = m.tmdb_id
        where m.user_id = me
        order by m.media, m.tmdb_id
        limit 10000
      ) q), '[]'::jsonb),
    'together', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('media', x.media, 'id', x.tmdb_id, 'name', t.name) order by x.media, x.tmdb_id)
      from app_movie_recommender.together x
        left join app_movie_recommender.titles t on t.media = x.media and t.tmdb_id = x.tmdb_id
      where x.user_id = me), '[]'::jsonb),
    'sharing', case when mine.user_id is null then null
               else pg_catalog.jsonb_build_object('titles', mine.share_titles, 'loved', mine.share_loved) end,
    'joined_at', pg_catalog.to_jsonb(mine.joined_at) #>> '{}',
    'people', case when p.user_id is null then null
              else pg_catalog.jsonb_build_object('first_seen', pg_catalog.to_jsonb(p.first_seen) #>> '{}',
                                                 'last_seen', pg_catalog.to_jsonb(p.last_seen) #>> '{}') end);
end $$;

-- AC-36: the daily purge (TMDB's terms: nothing cached longer than 6 months). A title whose listing fields are
-- missing or older than 180 days and that no mark refers to is deleted; otherwise each group of fields older than
-- 180 days by its own time is blanked. anon may run it (the scheduled function has no person), and so may
-- authenticated.
-- - It answers {"ok": true} and nothing else (CR-14): counts would show whether some mark, of either person, refers
--   to an old title (R2.1-2).
-- - It first asks, without a lock and by index, whether any stored fact is over 180 days old, and returns at once if
--   none is (R2.1-9): a stranger's loop of calls takes no lock and scans nothing. That question reads titles' times
--   only, never marks. Only then does it take the catalog lock, as every write of titles does. A title left with no
--   facts and no mark (blanked, then unmarked) holds nothing of TMDB's; it is deleted at a later daily run, the
--   first that has something old to do (or when the catalog is full, R2.2-3).
create or replace function app_movie_recommender.purge_stale_titles() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  cutoff timestamptz := pg_catalog.now() - interval '180 days';
begin
  if not exists (select 1 from app_movie_recommender.titles t
                 where least(t.fetched_at, t.details_at, t.providers_at) < cutoff) then
    return pg_catalog.jsonb_build_object('ok', true);
  end if;
  perform app_movie_recommender._lock_catalog();
  delete from app_movie_recommender.titles t
  where (t.fetched_at is null or t.fetched_at < cutoff)
    and not exists (select 1 from app_movie_recommender.marks m where m.media = t.media and m.tmdb_id = t.tmdb_id);
  update app_movie_recommender.titles t set
    name = case when t.fetched_at < cutoff then null else t.name end,
    original_name = case when t.fetched_at < cutoff then null else t.original_name end,
    year = case when t.fetched_at < cutoff then null else t.year end,
    poster_path = case when t.fetched_at < cutoff then null else t.poster_path end,
    language = case when t.fetched_at < cutoff then null else t.language end,
    genre_ids = case when t.fetched_at < cutoff then null else t.genre_ids end,
    vote_count = case when t.fetched_at < cutoff then null else t.vote_count end,
    well_known = case when t.fetched_at < cutoff then false else t.well_known end,
    fetched_at = case when t.fetched_at < cutoff then null else t.fetched_at end,
    runtime = case when t.details_at < cutoff then null else t.runtime end,
    maker_ids = case when t.details_at < cutoff then null else t.maker_ids end,
    cast_ids = case when t.details_at < cutoff then null else t.cast_ids end,
    rec_ids = case when t.details_at < cutoff then null else t.rec_ids end,
    details_at = case when t.details_at < cutoff then null else t.details_at end,
    provider_ids = case when t.providers_at < cutoff then null else t.provider_ids end,
    providers_at = case when t.providers_at < cutoff then null else t.providers_at end
  where least(t.fetched_at, t.details_at, t.providers_at) < cutoff;
  return pg_catalog.jsonb_build_object('ok', true);
end $$;

-- ---- Grants (milestone 2) --------------------------------------------------------------------------------------
-- Each new function is revoked from public, anon and authenticated first (a new function is executable by PUBLIC,
-- and the shared project may have default privileges), then granted as section 5 says.

revoke all on function app_movie_recommender._sharing_partner(uuid) from public, anon, authenticated;
revoke all on function app_movie_recommender._valid_keys(jsonb, integer) from public, anon, authenticated;
revoke all on function app_movie_recommender.delete_my_data(uuid, text) from public, anon, authenticated;
revoke all on function app_movie_recommender.unset_marks(uuid, jsonb) from public, anon, authenticated;
revoke all on function app_movie_recommender.save_titles(uuid, jsonb) from public, anon, authenticated;
revoke all on function app_movie_recommender.set_private(uuid, text, integer, boolean) from public, anon, authenticated;
revoke all on function app_movie_recommender.my_ratings(text, integer, text, integer, integer) from public, anon, authenticated;
revoke all on function app_movie_recommender.set_sharing(uuid, boolean, boolean) from public, anon, authenticated;
revoke all on function app_movie_recommender.other_rated(text, integer, integer, text) from public, anon, authenticated;
revoke all on function app_movie_recommender.export_my_data() from public, anon, authenticated;
revoke all on function app_movie_recommender.purge_stale_titles() from public, anon, authenticated;

grant usage on schema app_movie_recommender to anon;
grant execute on function app_movie_recommender.delete_my_data(uuid, text) to authenticated;
grant execute on function app_movie_recommender.unset_marks(uuid, jsonb) to authenticated;
grant execute on function app_movie_recommender.save_titles(uuid, jsonb) to authenticated;
grant execute on function app_movie_recommender.set_private(uuid, text, integer, boolean) to authenticated;
grant execute on function app_movie_recommender.my_ratings(text, integer, text, integer, integer) to authenticated;
grant execute on function app_movie_recommender.set_sharing(uuid, boolean, boolean) to authenticated;
grant execute on function app_movie_recommender.other_rated(text, integer, integer, text) to authenticated;
grant execute on function app_movie_recommender.export_my_data() to authenticated;
grant execute on function app_movie_recommender.purge_stale_titles() to anon, authenticated;
