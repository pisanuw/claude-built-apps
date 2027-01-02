-- Movie Recommender: migration 0005, milestone 5 "Show each other" (SPEC.md section 5, the rows marked 5; AC-62 to
-- AC-68). Schema app_movie_recommender only; written so that it can run twice, after 0001 to 0004.
--
-- It adds the three functions of milestone 5 (set_intent, show_lists, disagreements) and replaces set_sharing with a
-- version that takes the partner's key the page shows (D-56's open case; DEVIATION, D-116). No table or column
-- changes: 0001 already holds marks.intent and members.share_loved. Every new function is revoked from public, anon
-- and authenticated before it is granted (S3-2, CR-3).
--
-- Hiding (section 5, "What each list gives away", the rows "Show me", "Show <name>" and "We disagree"):
--   - show_lists reads the other's rows only while both have "Share my Loved list" on, and then only:
--       for Show me (for_me): which titles the other rated Loved (4) and does not keep to themselves; never another
--       rating, and never whether they marked a title they did not rate;
--       for Show <name> (for_them): for the caller's own Loved titles, whether the other has marked the title seen or
--       "Not for me" (one yes or no: which of the two never shows; a mark they keep to themselves counts as no mark),
--       and whether they answered a "Seen it?" about it (whatever the answer, kept or not: S3-5);
--     with either switch off it reads nothing of the other's but the switch, and both lists are empty;
--   - for_me is ordered by the caller's own score (0004's _scores over the caller's own ratings), for_them by the
--     caller's own rating time; neither order reads anything of the other's;
--   - disagreements reads the other's ratings only on titles both have rated, as Both liked does;
--   - set_intent writes the caller's own mark only, and reads nothing of the other's.
-- Locks, as before: the person's lock (set_intent, through _claim_marks), then a group row (set_sharing, for share),
-- then the catalog lock (_save_listings).

-- ---- The functions of the contract (milestone 5) --------------------------------------------------------------

-- AC-66: "Want to see" and "Not for me" on a suggested or shown title, and taking either back (p_intent null). The
-- caller's own mark only: a new one is not seen (source 'tap'), made through _claim_marks (the person's lock, then the
-- 10,000-mark cap); an existing one keeps seen, rating, "Can't remember", "Keep to myself" and the rest, and only its
-- intent changes. Taking back on a title with no mark writes nothing. p_title, when not null, is a title item (the
-- title rule) whose listing is written with the mark; the page sends none (it never sends a stored card's fields).
create or replace function app_movie_recommender.set_intent(p_me uuid, p_media text, p_id integer, p_intent text, p_title jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := app_movie_recommender._me();
  item jsonb;
  titled boolean := p_title is not null and pg_catalog.jsonb_typeof(p_title) <> 'null';
begin
  if p_me is distinct from me then return app_movie_recommender._no('session_changed'); end if;
  if not exists (select 1 from app_movie_recommender.members m where m.user_id = me) then
    return app_movie_recommender._no('not_member');
  end if;
  if p_media is null or p_media not in ('movie', 'tv') or p_id is null or p_id < 1
     or (p_intent is not null and p_intent not in ('want', 'not_for_me'))
     or (titled and not app_movie_recommender._valid_title(p_title)) then
    return app_movie_recommender._no('bad_input');
  end if;
  item := pg_catalog.jsonb_build_object('media', p_media, 'id', p_id) || case when titled then pg_catalog.jsonb_build_object('title', p_title) else '{}'::jsonb end;
  if p_intent is null then
    perform app_movie_recommender._lock_person(me);
    if not exists (select 1 from app_movie_recommender.marks m where m.user_id = me and m.media = p_media and m.tmdb_id = p_id) then
      return pg_catalog.jsonb_build_object('ok', true);
    end if;
  elsif not app_movie_recommender._claim_marks(me, pg_catalog.jsonb_build_array(item)) then
    return app_movie_recommender._no('too_many');
  end if;
  if not app_movie_recommender._save_listings(pg_catalog.jsonb_build_array(item)) then return app_movie_recommender._no('catalog_full'); end if;
  insert into app_movie_recommender.marks as m (user_id, media, tmdb_id, seen, intent, source)
  select me, p_media, p_id, false, p_intent, 'tap' where p_intent is not null
  on conflict (user_id, media, tmdb_id) do update set intent = excluded.intent, updated_at = pg_catalog.now()
    where m.intent is distinct from excluded.intent;
  if p_intent is null then
    update app_movie_recommender.marks m set intent = null, updated_at = pg_catalog.now()
    where m.user_id = me and m.media = p_media and m.tmdb_id = p_id and m.intent is not null;
  end if;
  return pg_catalog.jsonb_build_object('ok', true);
end $$;

-- AC-62 to AC-64, AC-66, AC-67: "Show me" (for_me) and "Show <name>" (for_them), one offset for both, at most 60 each
-- (p_limit clamped to 1..60); a null p_media means both kinds. on is true only while both have "Share my Loved list"
-- on; otherwise both lists are empty. partner is the partner the lists were computed with, as both_liked gives it
-- (DEVIATION, D-115), so the page draws them under the right name.
--   for_me: titles the other rated Loved and does not keep to themselves, with a stored name (a card needs one, as
--     CR-15 and CR-33 say for other_rated and New for both; DEVIATION, D-115), that the caller has not rated, marked
--     seen or marked "Not for me", and whose score for the caller (section 5, "Scoring", the caller's own ratings of
--     that kind) is 0 or more; by that score, then votes. Each card carries want: the caller's own "Want to see"
--     (AC-66's badge; DEVIATION, D-115).
--   for_them: the caller's own Loved titles, not kept to themselves, that the other has neither marked seen nor "Not
--     for me" (a mark they keep to themselves counts as none), that the caller has not pressed "We watched this
--     together" on, and that the other has not answered a "Seen it?" about; newest rating first (the mark's last
--     change, D-114).
create or replace function app_movie_recommender.show_lists(p_media text, p_offset integer, p_limit integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := app_movie_recommender._me();
  other uuid;
  lim integer := least(greatest(coalesce(p_limit, 60), 1), 60);
  off integer := coalesce(p_offset, 0);
  both_on boolean;
  mine jsonb := '[]'::jsonb;
  theirs jsonb := '[]'::jsonb;
  n_mine integer := 0;
  n_theirs integer := 0;
begin
  if not exists (select 1 from app_movie_recommender.members m where m.user_id = me) then
    return app_movie_recommender._no('not_member');
  end if;
  if (p_media is not null and p_media not in ('movie', 'tv')) or off < 0 then
    return app_movie_recommender._no('bad_input');
  end if;
  other := app_movie_recommender._partner_of(me);
  if other is null then return app_movie_recommender._no('no_partner'); end if;
  select coalesce(a.share_loved and b.share_loved, false) into both_on
  from app_movie_recommender.members a, app_movie_recommender.members b
  where a.user_id = me and b.user_id = other;
  if coalesce(both_on, false) then
    -- Show me
    with c as (
      select b.media, b.tmdb_id, t.vote_count
      from app_movie_recommender.marks b
        join app_movie_recommender.titles t on t.media = b.media and t.tmdb_id = b.tmdb_id
      where b.user_id = other and b.rating = 4 and not b.private and t.name is not null
        and (p_media is null or b.media = p_media)
        and not exists (select 1 from app_movie_recommender.marks a
                        where a.user_id = me and a.media = b.media and a.tmdb_id = b.tmdb_id
                          and (a.seen or a.rating is not null or a.intent = 'not_for_me'))
    ),
    s as (
      select c.media, c.tmdb_id, c.vote_count, x.score
      from c
        join (
          select 'movie'::text as media, q.tmdb_id, q.score
          from app_movie_recommender._scores(me, 'movie', (select pg_catalog.array_agg(c2.tmdb_id) from c c2 where c2.media = 'movie')) q
          union all
          select 'tv'::text, q.tmdb_id, q.score
          from app_movie_recommender._scores(me, 'tv', (select pg_catalog.array_agg(c2.tmdb_id) from c c2 where c2.media = 'tv')) q
        ) x on x.media = c.media and x.tmdb_id = c.tmdb_id
      where x.score >= 0
    )
    select coalesce(pg_catalog.jsonb_agg(app_movie_recommender._card(q.media, q.tmdb_id)
                      || pg_catalog.jsonb_build_object('want', exists (select 1 from app_movie_recommender.marks w
                                                                       where w.user_id = me and w.media = q.media and w.tmdb_id = q.tmdb_id and w.intent = 'want'))
                    order by q.ord), '[]'::jsonb), count(*)
      into mine, n_mine
    from (
      select s.media, s.tmdb_id, row_number() over (order by s.score desc, s.vote_count desc nulls last, s.media, s.tmdb_id) as ord
      from s
      order by s.score desc, s.vote_count desc nulls last, s.media, s.tmdb_id
      offset off limit lim + 1
    ) q;
    -- Show <name>
    select coalesce(pg_catalog.jsonb_agg(app_movie_recommender._card(q.media, q.tmdb_id) order by q.ord), '[]'::jsonb), count(*)
      into theirs, n_theirs
    from (
      select a.media, a.tmdb_id, row_number() over (order by a.updated_at desc, a.media, a.tmdb_id) as ord
      from app_movie_recommender.marks a
      where a.user_id = me and a.rating = 4 and not a.private
        and (p_media is null or a.media = p_media)
        and not exists (select 1 from app_movie_recommender.marks b
                        where b.user_id = other and b.media = a.media and b.tmdb_id = a.tmdb_id
                          and ((not b.private and (b.seen or b.intent = 'not_for_me')) or b.together_answered))
        and not exists (select 1 from app_movie_recommender.together g
                        where g.user_id = me and g.media = a.media and g.tmdb_id = a.tmdb_id)
      order by a.updated_at desc, a.media, a.tmdb_id
      offset off limit lim + 1
    ) q;
    if n_mine > lim then mine := mine - lim; end if;
    if n_theirs > lim then theirs := theirs - lim; end if;
  end if;
  return pg_catalog.jsonb_build_object('ok', true, 'me', me, 'on', coalesce(both_on, false),
    'for_me', mine, 'for_them', theirs, 'more_for_me', n_mine > lim, 'more_for_them', n_theirs > lim,
    'partner', pg_catalog.jsonb_build_object('name', app_movie_recommender._name_of(other), 'key', app_movie_recommender._partner_key(other)));
end $$;

-- AC-65, AC-67: titles both have rated whose two ratings are 2 or more steps apart, with both ratings (kept ratings
-- included, as in Both liked: "Keep to myself" leaves a rating visible to someone who rates the title too, AC-37);
-- largest gap first, then name, then (media, tmdb_id); at most 60 a call. With no partner the list is empty. partner
-- as both_liked gives it (DEVIATION, D-115).
create or replace function app_movie_recommender.disagreements(p_media text, p_offset integer, p_limit integer) returns jsonb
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
  if (p_media is not null and p_media not in ('movie', 'tv')) or coalesce(p_offset, 0) < 0 then
    return app_movie_recommender._no('bad_input');
  end if;
  other := app_movie_recommender._partner_of(me);
  select coalesce(pg_catalog.jsonb_agg(x.card order by x.ord), '[]'::jsonb), count(*) into got, n
  from (
    select app_movie_recommender._card(a.media, a.tmdb_id) || pg_catalog.jsonb_build_object('mine', a.rating, 'theirs', b.rating) as card,
           row_number() over (order by pg_catalog.abs(a.rating - b.rating) desc, t.name nulls last, a.media, a.tmdb_id) as ord
    from app_movie_recommender.marks a
      join app_movie_recommender.marks b on b.user_id = other and b.media = a.media and b.tmdb_id = a.tmdb_id and b.rating is not null
      left join app_movie_recommender.titles t on t.media = a.media and t.tmdb_id = a.tmdb_id
    where a.user_id = me and a.rating is not null and pg_catalog.abs(a.rating - b.rating) >= 2
      and (p_media is null or a.media = p_media)
    order by pg_catalog.abs(a.rating - b.rating) desc, t.name nulls last, a.media, a.tmdb_id
    offset coalesce(p_offset, 0) limit lim + 1
  ) x;
  if n > lim then got := got - lim; end if;
  return pg_catalog.jsonb_build_object('ok', true, 'me', me, 'items', got, 'more', n > lim,
    'partner', case when other is null then null else pg_catalog.jsonb_build_object('name', app_movie_recommender._name_of(other), 'key', app_movie_recommender._partner_key(other)) end);
end $$;

-- AC-32, AC-62 (replaces 0002's, DEVIATION, D-116): the caller's own sharing switches; null leaves a switch as it is.
-- p_partner, when given, is the partner's key the page shows (my_status' partner.key): a call that turns a switch on
-- is refused with partner_changed, writing nothing, when it is not the key of the partner now (or there is none), so a
-- page left open from before a partner change cannot switch sharing on for someone its text did not name (D-56). A
-- call that only turns switches off always goes through. The group row is held for share before the partner is read
-- (as set_together does, R1.1-6), so a leaving or an acceptance that holds it for update runs before or after, never
-- between the check and the write. Without p_partner it answers as 0002's did.
drop function if exists app_movie_recommender.set_sharing(uuid, boolean, boolean);
create or replace function app_movie_recommender.set_sharing(p_me uuid, p_titles boolean, p_loved boolean, p_partner text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := app_movie_recommender._me();
  gid uuid;
  mine app_movie_recommender.members;
  theirs app_movie_recommender.members;
begin
  if p_me is distinct from me then return app_movie_recommender._no('session_changed'); end if;
  select m.group_id into gid from app_movie_recommender.members m where m.user_id = me;
  if gid is null then return app_movie_recommender._no('not_member'); end if;
  perform 1 from app_movie_recommender.groups g where g.id = gid for share;
  if not found or not exists (select 1 from app_movie_recommender.members m where m.user_id = me and m.group_id = gid) then
    return app_movie_recommender._no('not_member');
  end if;
  if p_partner is not null and (coalesce(p_titles, false) or coalesce(p_loved, false))
     and p_partner is distinct from app_movie_recommender._partner_key(app_movie_recommender._partner_of(me)) then
    return app_movie_recommender._no('partner_changed');
  end if;
  update app_movie_recommender.members m
    set share_titles = coalesce(p_titles, m.share_titles), share_loved = coalesce(p_loved, m.share_loved)
  where m.user_id = me returning m.* into mine;
  select * into theirs from app_movie_recommender.members m where m.user_id = app_movie_recommender._partner_of(me);
  return pg_catalog.jsonb_build_object('ok', true, 'share', pg_catalog.jsonb_build_object(
    'titles_mine', mine.share_titles,
    'titles_on', coalesce(mine.share_titles and theirs.share_titles, false),
    'loved_mine', mine.share_loved,
    'loved_on', coalesce(mine.share_loved and theirs.share_loved, false)));
end $$;

-- ---- Grants (milestone 5) --------------------------------------------------------------------------------------
-- Each new function is revoked from public, anon and authenticated first, then granted as section 5 says. set_sharing
-- is a new function (a new argument list), so it is revoked and granted again too.

revoke all on function app_movie_recommender.set_intent(uuid, text, integer, text, jsonb) from public, anon, authenticated;
revoke all on function app_movie_recommender.show_lists(text, integer, integer) from public, anon, authenticated;
revoke all on function app_movie_recommender.disagreements(text, integer, integer) from public, anon, authenticated;
revoke all on function app_movie_recommender.set_sharing(uuid, boolean, boolean, text) from public, anon, authenticated;

grant execute on function app_movie_recommender.set_intent(uuid, text, integer, text, jsonb) to authenticated;
grant execute on function app_movie_recommender.show_lists(text, integer, integer) to authenticated;
grant execute on function app_movie_recommender.disagreements(text, integer, integer) to authenticated;
grant execute on function app_movie_recommender.set_sharing(uuid, boolean, boolean, text) to authenticated;
