-- Movie Recommender: migration 0003, milestone 3 "Bring in what we watched" (SPEC.md section 5, the rows marked 3).
-- Schema app_movie_recommender only; written so that it can run twice, after 0001 and 0002.
--
-- It adds the three functions of milestone 3 (import_marks, set_together, answer_together) and two helpers
-- (_valid_imports, _open_questions), and replaces three functions (next_to_rate, my_ratings, set_private). No table or
-- column changes: 0001 already holds marks.source, marks.episodes, marks.together_answered and the together table.
-- Every new function is revoked from public, anon and authenticated before it is granted (S3-2, CR-3); create or
-- replace keeps a replaced function's grants.
--
-- Hiding (section 5, "What each list gives away", the "We watched this together" row): the other person learns only
-- that this person says they watched a title together with them, as a "Seen it?" question in their own queue. A
-- press, and its answer, are the same whatever the other's rows on that title (AC-49); an answer writes the caller's
-- own mark only and is never shown to the one who pressed (AC-50).
--
-- Locks, as in 0001 and 0002: the person's lock, then a group row, then the catalog lock. set_together and
-- answer_together take the group row `for share` after the person's lock and before they read the partner (R1.1-6,
-- D-28), so a remove_partner or leave_group that holds the row `for update` finishes first, and no together row is
-- written for a partner who is being removed.

-- ---- Helpers (executable by nobody) ----------------------------------------------------------------------------

-- An import batch (AC-44, AC-45): at most 100 objects {media, id, source, episodes, title}, no key twice; source
-- 'netflix' or 'prime'; episodes null or a whole number from 0 to 100,000; title null or a title item (the title rule
-- of section 5, nothing cut).
create or replace function app_movie_recommender._valid_imports(p_items jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  it jsonb;
begin
  if p_items is null or pg_catalog.jsonb_typeof(p_items) <> 'array' or pg_catalog.jsonb_array_length(p_items) > 100 then return false; end if;
  -- the shape of each key, and no key twice (0001's key batch)
  if not app_movie_recommender._valid_batch(p_items, 'key') then return false; end if;
  for it in select e from pg_catalog.jsonb_array_elements(p_items) e loop
    if pg_catalog.jsonb_typeof(it -> 'source') is distinct from 'string' or (it ->> 'source') not in ('netflix', 'prime') then return false; end if;
    if coalesce(pg_catalog.jsonb_typeof(it -> 'episodes'), 'null') <> 'null' and not app_movie_recommender._int_in(it -> 'episodes', 0, 100000) then return false; end if;
    if coalesce(pg_catalog.jsonb_typeof(it -> 'title'), 'null') <> 'null' and not app_movie_recommender._valid_title(it -> 'title') then return false; end if;
  end loop;
  return true;
end $$;

-- AC-50's one test of an open "Seen it?" question, for next_to_rate and answer_together alike: the caller's partner
-- has pressed "We watched this together" on the title with the caller, and the caller has no rating, no "Can't
-- remember" and no earlier answer on it. The titles of one kind for which a question is open.
create or replace function app_movie_recommender._open_questions(p_me uuid, p_media text) returns table (media text, tmdb_id integer)
language sql stable security definer set search_path = '' as $$
  select tg.media, tg.tmdb_id
  from app_movie_recommender.together tg
  where tg.user_id = app_movie_recommender._partner_of(p_me) and tg.with_user = p_me and tg.media = p_media
    and not exists (select 1 from app_movie_recommender.marks m
                    where m.user_id = p_me and m.media = tg.media and m.tmdb_id = tg.tmdb_id
                      and (m.rating is not null or m.skipped or m.together_answered))
$$;

-- ---- The functions of the contract (milestone 3) --------------------------------------------------------------

-- AC-44: marks imported titles as seen. Sets seen true, the source and the larger episode count; never touches a
-- rating, "Can't remember", intent or "Keep to myself". A row that already holds all of that is left as it is, so the
-- same file imported twice changes nothing the second time. Titles' listing fields come with the batch (the title
-- rule). The 10,000-mark cap is counted under the person's lock (_claim_marks), as every function that creates a
-- mark does.
create or replace function app_movie_recommender.import_marks(p_me uuid, p_items jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := app_movie_recommender._me();
begin
  if p_me is distinct from me then return app_movie_recommender._no('session_changed'); end if;
  if not exists (select 1 from app_movie_recommender.members m where m.user_id = me) then
    return app_movie_recommender._no('not_member');
  end if;
  if not app_movie_recommender._valid_imports(p_items) then return app_movie_recommender._no('bad_input'); end if;
  if not app_movie_recommender._claim_marks(me, p_items) then return app_movie_recommender._no('too_many'); end if;
  if not app_movie_recommender._save_listings(p_items) then return app_movie_recommender._no('catalog_full'); end if;
  insert into app_movie_recommender.marks as m (user_id, media, tmdb_id, seen, source, episodes)
  select me, e ->> 'media', (e ->> 'id')::numeric::integer, true, e ->> 'source', (e ->> 'episodes')::numeric::integer
  from pg_catalog.jsonb_array_elements(p_items) e
  order by e ->> 'media', (e ->> 'id')::numeric::integer
  on conflict (user_id, media, tmdb_id) do update set
    seen = true, source = excluded.source, episodes = greatest(m.episodes, excluded.episodes), updated_at = pg_catalog.now()
  where not m.seen or m.source is distinct from excluded.source
     or (excluded.episodes is not null and (m.episodes is null or excluded.episodes > m.episodes));
  return pg_catalog.jsonb_build_object('ok', true, 'saved', pg_catalog.jsonb_array_length(p_items));
end $$;

-- AC-49: "We watched this together" on one of the caller's own seen titles, and taking it back. It marks and rates
-- nothing for the other, and answers the same whatever the other's rows. Pressing it ends "Keep to myself" on that
-- title. Taking it back removes the other's open question (their question reads this row).
create or replace function app_movie_recommender.set_together(p_me uuid, p_media text, p_id integer, p_on boolean) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := app_movie_recommender._me();
  gid uuid;
  other uuid;
begin
  if p_me is distinct from me then return app_movie_recommender._no('session_changed'); end if;
  if not exists (select 1 from app_movie_recommender.members m where m.user_id = me) then
    return app_movie_recommender._no('not_member');
  end if;
  if p_media is null or p_media not in ('movie', 'tv') or p_id is null or p_id < 1 or p_on is null then
    return app_movie_recommender._no('bad_input');
  end if;
  perform app_movie_recommender._lock_person(me);
  -- the group row, for share, before the partner is read (R1.1-6, D-28): a removal or a leaving that holds it for
  -- update commits first, and then the partner read below is the one after it
  select m.group_id into gid from app_movie_recommender.members m where m.user_id = me;
  perform 1 from app_movie_recommender.groups g where g.id = gid for share;
  if not found or not exists (select 1 from app_movie_recommender.members m where m.user_id = me and m.group_id = gid) then
    return app_movie_recommender._no('not_member');
  end if;
  other := app_movie_recommender._partner_of(me);
  if other is null then return app_movie_recommender._no('no_partner'); end if;
  if p_on then
    if not exists (select 1 from app_movie_recommender.marks m where m.user_id = me and m.media = p_media and m.tmdb_id = p_id and m.seen) then
      return app_movie_recommender._no('bad_input');
    end if;
    insert into app_movie_recommender.together as t (user_id, with_user, media, tmdb_id) values (me, other, p_media, p_id)
    on conflict (user_id, media, tmdb_id) do update set with_user = excluded.with_user where t.with_user <> excluded.with_user;
    update app_movie_recommender.marks m set private = false, updated_at = pg_catalog.now()
    where m.user_id = me and m.media = p_media and m.tmdb_id = p_id and m.private;
  else
    delete from app_movie_recommender.together t where t.user_id = me and t.media = p_media and t.tmdb_id = p_id;
  end if;
  return pg_catalog.jsonb_build_object('ok', true);
end $$;

-- AC-50: the answer to "<name> says you watched this together. Seen it?". Writes the caller's own mark only: seen or
-- not seen, with together_answered, so the question is never asked again (a take-back and a new press included).
-- "No" also takes back the caller's own press on the title, since a press needs a seen mark. bad_input when no
-- question is open (the one test, _open_questions).
create or replace function app_movie_recommender.answer_together(p_me uuid, p_media text, p_id integer, p_seen boolean) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := app_movie_recommender._me();
  gid uuid;
begin
  if p_me is distinct from me then return app_movie_recommender._no('session_changed'); end if;
  if not exists (select 1 from app_movie_recommender.members m where m.user_id = me) then
    return app_movie_recommender._no('not_member');
  end if;
  if p_media is null or p_media not in ('movie', 'tv') or p_id is null or p_id < 1 or p_seen is null then
    return app_movie_recommender._no('bad_input');
  end if;
  perform app_movie_recommender._lock_person(me);
  -- as set_together: the group row for share before the partner is read (R1.1-6)
  select m.group_id into gid from app_movie_recommender.members m where m.user_id = me;
  perform 1 from app_movie_recommender.groups g where g.id = gid for share;
  if not found or not exists (select 1 from app_movie_recommender.members m where m.user_id = me and m.group_id = gid) then
    return app_movie_recommender._no('not_member');
  end if;
  if not exists (select 1 from app_movie_recommender._open_questions(me, p_media) q where q.tmdb_id = p_id) then
    return app_movie_recommender._no('bad_input');
  end if;
  if not app_movie_recommender._claim_marks(me, pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('media', p_media, 'id', p_id))) then
    return app_movie_recommender._no('too_many');
  end if;
  insert into app_movie_recommender.marks as m (user_id, media, tmdb_id, seen, source, together_answered)
  values (me, p_media, p_id, p_seen, 'tap', true)
  on conflict (user_id, media, tmdb_id) do update set seen = p_seen, together_answered = true, updated_at = pg_catalog.now();
  if not p_seen then
    delete from app_movie_recommender.together t where t.user_id = me and t.media = p_media and t.tmdb_id = p_id;
  end if;
  return pg_catalog.jsonb_build_object('ok', true);
end $$;

-- The rating card's queue (replaces 0002's). Items are cards with the caller's own episode count, the caller's own
-- press (together) and a question: 'seen_it' for an open question on a title the caller has not marked seen (it comes
-- from the other's press, AC-50), 'note' for one on a title the caller has marked seen, else null; and few: true for
-- a series in the last group (1 or 2 imported episodes, not put first), over which the card shows "You watched only a
-- few episodes of these". Order (AC-47, D-67, Manager's ruling of 2027-01-02, D-87): open questions first; then, with
-- title sharing on for both, every title the other has rated, a 1-or-2-episode series included (never the value,
-- AC-34); then films by votes, and series by episodes watched (3 or more, most first), then the rest by votes; last,
-- the series with 1 or 2 imported episodes, by episodes, then votes. few says no more than the order does: with
-- sharing off it is the caller's own episode count; with it on, also whether the other rated the title, which the
-- order already shows (AC-34). waiting is the caller's own count of seen, unrated titles without "Can't remember".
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
      select pg_catalog.jsonb_agg(app_movie_recommender._card(q.media, q.tmdb_id)
               || pg_catalog.jsonb_build_object('episodes', q.episodes, 'question', q.question, 'together', q.pressed,
                    'few', q.bucket = 2 and not q.first and not q.is_open)
               order by q.is_open desc, q.first desc, q.bucket, q.by_episodes desc nulls last, q.votes desc nulls last, q.media, q.tmdb_id)
      from (
        select x.*, case when x.bucket in (0, 2) then x.episodes end as by_episodes
        from (
          -- the caller's own waiting titles
          select m.media, m.tmdb_id, m.episodes, t.vote_count as votes,
                 oq.tmdb_id is not null as is_open,
                 case when oq.tmdb_id is not null then 'note' end as question,
                 (other is not null and exists (select 1 from app_movie_recommender.marks b
                    where b.user_id = other and b.media = m.media and b.tmdb_id = m.tmdb_id and b.rating is not null and not b.private)) as first,
                 case when m.media = 'tv' and m.episodes >= 3 then 0 when m.media = 'tv' and m.episodes between 1 and 2 then 2 else 1 end as bucket,
                 exists (select 1 from app_movie_recommender.together p where p.user_id = me and p.media = m.media and p.tmdb_id = m.tmdb_id) as pressed
          from app_movie_recommender.marks m
            left join app_movie_recommender.titles t on t.media = m.media and t.tmdb_id = m.tmdb_id
            left join app_movie_recommender._open_questions(me, p_media) oq on oq.media = m.media and oq.tmdb_id = m.tmdb_id
          where m.user_id = me and m.media = p_media and m.seen and m.rating is null and not m.skipped
          union all
          -- open questions on titles the caller has not marked seen (no mark, or not seen)
          select oq.media, oq.tmdb_id, m.episodes, t.vote_count, true, 'seen_it', false, 1, false
          from app_movie_recommender._open_questions(me, p_media) oq
            left join app_movie_recommender.marks m on m.user_id = me and m.media = oq.media and m.tmdb_id = oq.tmdb_id
            left join app_movie_recommender.titles t on t.media = oq.media and t.tmdb_id = oq.tmdb_id
          where m.user_id is null or not m.seen
        ) x
        order by x.is_open desc, x.first desc, x.bucket, case when x.bucket in (0, 2) then x.episodes end desc nulls last, x.votes desc nulls last, x.media, x.tmdb_id
        limit p_limit
      ) q), '[]'::jsonb),
    'waiting', (select count(*)::integer from app_movie_recommender.marks m
                where m.user_id = me and m.media = p_media and m.seen and m.rating is null and not m.skipped));
end $$;

-- AC-30, AC-49: "Your ratings" (replaces 0002's), each item with together: whether the caller pressed "We watched this
-- together" on it (the caller's own press, never the other's).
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
             || pg_catalog.jsonb_build_object('rating', m.rating, 'skipped', m.skipped, 'private', m.private,
                  'together', exists (select 1 from app_movie_recommender.together p where p.user_id = me and p.media = m.media and p.tmdb_id = m.tmdb_id)) as card,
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

-- AC-37, AC-49: "Keep to myself" (replaces 0002's). Turning it on takes back the caller's own "We watched this
-- together" on that title (and so the other's open question), as pressing that ends "Keep to myself".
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
  -- the person's lock, as set_together takes it: a press and "Keep to myself" at once run one after the other, so
  -- they never leave both on (R3.1-2)
  perform app_movie_recommender._lock_person(me);
  update app_movie_recommender.marks m set private = p_private, updated_at = pg_catalog.now()
  where m.user_id = me and m.media = p_media and m.tmdb_id = p_id;
  if not found then return app_movie_recommender._no('bad_input'); end if;
  if p_private then
    delete from app_movie_recommender.together t where t.user_id = me and t.media = p_media and t.tmdb_id = p_id;
  end if;
  return pg_catalog.jsonb_build_object('ok', true);
end $$;

-- ---- Grants (milestone 3) --------------------------------------------------------------------------------------
-- Each new function is revoked from public, anon and authenticated first, then granted as section 5 says.

revoke all on function app_movie_recommender._valid_imports(jsonb) from public, anon, authenticated;
revoke all on function app_movie_recommender._open_questions(uuid, text) from public, anon, authenticated;
revoke all on function app_movie_recommender.import_marks(uuid, jsonb) from public, anon, authenticated;
revoke all on function app_movie_recommender.set_together(uuid, text, integer, boolean) from public, anon, authenticated;
revoke all on function app_movie_recommender.answer_together(uuid, text, integer, boolean) from public, anon, authenticated;

grant execute on function app_movie_recommender.import_marks(uuid, jsonb) to authenticated;
grant execute on function app_movie_recommender.set_together(uuid, text, integer, boolean) to authenticated;
grant execute on function app_movie_recommender.answer_together(uuid, text, integer, boolean) to authenticated;
