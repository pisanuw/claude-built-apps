-- Movie Recommender: migration 0004, milestone 4 "New for both" (SPEC.md section 5, the rows marked 4, and
-- "Scoring"). Schema app_movie_recommender only; written so that it can run twice, after 0001 to 0003.
--
-- It adds the four functions of milestone 4 (missing_details, my_seeds, new_for_both, test_suggestions) and their
-- helpers, and replaces save_titles, which now also writes a title's details and its well-known mark (AC-52). No table
-- or column changes: 0001 already holds titles' details (runtime, maker_ids, cast_ids, rec_ids, details_at) and
-- well_known. Every new function is revoked from public, anon and authenticated before it is granted (S3-2, CR-3);
-- create or replace keeps save_titles' grant (authenticated only).
--
-- The scoring is counting and weighting, never a trained model (section 5, "Scoring"; AC-59). The weights are the
-- constants written in _weight and _score_of below (Loved 2, Liked 1, It was OK 0, Didn't like -2; genres 1, makers
-- 1.5, cast 1, decade 0.5, recommended-by 1.5; the + 2 and + 1 in the divisors). Nothing fits, learns or changes them
-- from data, and nothing of TMDB's goes to a model.
--
-- Hiding (section 5, "What each list gives away", the two "New for both" rows):
--   - a person's candidates are the well-known titles and the titles their own Liked or Loved titles recommend, never
--     those the other's titles point to (_candidates reads the caller's rows only);
--   - new_for_both reads the other's rows for three things only: whether they have rated enough (yes or no), their
--     score of each of the caller's candidates (above 0 or not; the score itself never leaves the function), and
--     whether their own test passes (one yes or no, folded with the caller's). It also leaves out titles either has
--     marked seen or "Not for me"; a title kept to themselves still counts as marked;
--   - the order is the caller's own score, then votes; a reason names only a title the caller rated Liked or Loved
--     (marked "both" when the other rated it Liked or Loved too, which Both liked already shows) or "Well known";
--   - test_suggestions, my_seeds and missing_details read the caller's own rows and the shared titles cache only.
-- Locks: save_titles writes titles under the catalog lock (_save_listings), as every writer of titles does.

-- ---- Helpers (executable by nobody) ----------------------------------------------------------------------------

-- Section 5's weight of a rating: Loved 2, Liked 1, It was OK 0, Didn't like -2.
create or replace function app_movie_recommender._weight(p_rating smallint) returns numeric
language sql immutable set search_path = '' as $$
  select case p_rating when 4 then 2 when 3 then 1 when 2 then 0 when 1 then -2 end::numeric
$$;

-- Section 5's score from its five parts (each 0 when missing): the average affinity over the genres, the highest over
-- the directors or creators, the average over the first 5 cast, the decade's, and the recommended-by part.
create or replace function app_movie_recommender._score_of(p_genres numeric, p_makers numeric, p_cast numeric, p_decade numeric, p_recs numeric) returns numeric
language sql immutable set search_path = '' as $$
  select coalesce(p_genres, 0) + 1.5 * coalesce(p_makers, 0) + coalesce(p_cast, 0) + 0.5 * coalesce(p_decade, 0) + 1.5 * coalesce(p_recs, 0)
$$;

-- A title's details as the /api mapping gives them (AC-52): {runtime, makers, cast, recs}, runtime null or 0 to
-- 100,000, makers at most 10, cast at most 5, recs at most 20 positive whole numbers, none twice. Nothing is cut here.
create or replace function app_movie_recommender._valid_details(p jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  k text;
  g jsonb;
begin
  if p is null or pg_catalog.jsonb_typeof(p) <> 'object' then return false; end if;
  if coalesce(pg_catalog.jsonb_typeof(p -> 'runtime'), 'null') <> 'null' and not app_movie_recommender._int_in(p -> 'runtime', 0, 100000) then return false; end if;
  foreach k in array array['makers', 'cast', 'recs'] loop
    if pg_catalog.jsonb_typeof(p -> k) is distinct from 'array'
       or pg_catalog.jsonb_array_length(p -> k) > (case k when 'makers' then 10 when 'cast' then 5 else 20 end) then return false; end if;
    for g in select e from pg_catalog.jsonb_array_elements(p -> k) e loop
      if not app_movie_recommender._int_in(g, 1, 2147483647) then return false; end if;
    end loop;
    if (select count(distinct (e #>> '{}')::numeric) from pg_catalog.jsonb_array_elements(p -> k) e) <> pg_catalog.jsonb_array_length(p -> k) then return false; end if;
  end loop;
  return true;
end $$;

-- The titles a person's own Liked or Loved titles of a kind recommend (TMDB's lists, stored as rec_ids), each with how
-- many of them recommend it; titles the person marked seen or "Not for me" left out; at most 500, most recommended
-- first (AC-52). The person's own rows only.
create or replace function app_movie_recommender._seeds(p_user uuid, p_media text) returns table (tmdb_id integer, n bigint)
language sql stable security definer set search_path = '' as $$
  select r.id, count(*)
  from app_movie_recommender.marks m
    join app_movie_recommender.titles t on t.media = m.media and t.tmdb_id = m.tmdb_id
    cross join lateral pg_catalog.unnest(t.rec_ids) as r(id)
  where m.user_id = p_user and m.media = p_media and m.rating >= 3
    and not exists (select 1 from app_movie_recommender.marks x
                    where x.user_id = p_user and x.media = p_media and x.tmdb_id = r.id and (x.seen or x.intent = 'not_for_me'))
  group by r.id
  order by count(*) desc, r.id
  limit 500
$$;

-- The well-known titles of a kind (TMDB's most voted, stored by "New for both"), at most 500 by votes, with a name.
create or replace function app_movie_recommender._well_known(p_media text) returns table (tmdb_id integer)
language sql stable security definer set search_path = '' as $$
  select t.tmdb_id from app_movie_recommender.titles t
  where t.media = p_media and t.well_known and t.name is not null
  order by t.vote_count desc nulls last, t.tmdb_id
  limit 500
$$;

-- A person's candidates (AC-52): the well-known titles and their own seeds; never what the other's titles point to.
create or replace function app_movie_recommender._candidates(p_user uuid, p_media text) returns table (tmdb_id integer)
language sql stable security definer set search_path = '' as $$
  select w.tmdb_id from app_movie_recommender._well_known(p_media) w
  union
  select s.tmdb_id from app_movie_recommender._seeds(p_user, p_media) s
$$;

-- Section 5, "Scoring": person p's score of each title in p_ids (one kind), over p's rated titles T of that kind.
--   affinity(f) = sum of w over titles of T having feature f / (their number + 2); 0 when none;
--   score(x) = average affinity over x's genres + 1.5 x the highest over x's directors (films) or creators (series)
--              + average over x's first 5 cast + 0.5 x the affinity of x's decade
--              + 1.5 x (sum of w over titles of T that recommend x) / (their number + 1); a missing part counts 0.
-- Features: 'g' genre ids, 'm' maker ids, 'c' cast ids, 'd' the decade (the year rounded down to ten).
create or replace function app_movie_recommender._scores(p_user uuid, p_media text, p_ids integer[]) returns table (tmdb_id integer, score numeric)
language sql stable security definer set search_path = '' as $$
  with t as (
    select app_movie_recommender._weight(m.rating) as w, tt.genre_ids, tt.maker_ids, tt.cast_ids, tt.rec_ids, (tt.year / 10) * 10 as decade
    from app_movie_recommender.marks m
      left join app_movie_recommender.titles tt on tt.media = m.media and tt.tmdb_id = m.tmdb_id
    where m.user_id = p_user and m.media = p_media and m.rating is not null
  ),
  f as (
    select 'g'::text as k, x.v, t.w from t cross join lateral pg_catalog.unnest(t.genre_ids) as x(v)
    union all select 'm', x.v, t.w from t cross join lateral pg_catalog.unnest(t.maker_ids) as x(v)
    union all select 'c', x.v, t.w from t cross join lateral pg_catalog.unnest(t.cast_ids) as x(v)
    union all select 'd', t.decade, t.w from t where t.decade is not null
  ),
  aff as (select f.k, f.v, sum(f.w) / (count(*) + 2) as a from f group by f.k, f.v),
  rec as (select x.v as id, sum(t.w) as s, count(*) as n from t cross join lateral pg_catalog.unnest(t.rec_ids) as x(v) group by x.v),
  c as (
    select x.id, tt.genre_ids, tt.maker_ids, tt.cast_ids, (tt.year / 10) * 10 as decade
    from (select distinct u.id from pg_catalog.unnest(p_ids) as u(id)) x
      left join app_movie_recommender.titles tt on tt.media = p_media and tt.tmdb_id = x.id
  ),
  cf as (
    select c.id, 'g'::text as k, x.v from c cross join lateral pg_catalog.unnest(c.genre_ids) as x(v)
    union all select c.id, 'm', x.v from c cross join lateral pg_catalog.unnest(c.maker_ids) as x(v)
    union all select c.id, 'c', x.v from c cross join lateral pg_catalog.unnest(c.cast_ids) as x(v)
    union all select c.id, 'd', c.decade from c where c.decade is not null
  ),
  parts as (
    select cf.id,
           avg(coalesce(aff.a, 0)) filter (where cf.k = 'g') as g,
           max(coalesce(aff.a, 0)) filter (where cf.k = 'm') as mk,
           avg(coalesce(aff.a, 0)) filter (where cf.k = 'c') as cs,
           max(coalesce(aff.a, 0)) filter (where cf.k = 'd') as d
    from cf left join aff on aff.k = cf.k and aff.v = cf.v
    group by cf.id
  )
  select c.id, app_movie_recommender._score_of(p.g, p.mk, p.cs, p.d, rec.s / (rec.n + 1))
  from c
    left join parts p on p.id = c.id
    left join rec on rec.id = c.id
$$;

-- AC-56: "Test my suggestions" for person p and one kind, over p's own rated titles only. Each title is hidden once:
-- the titles are split into fifths by tmdb_id % 5, and a title of one fifth is scored from the other four (an
-- affinity is the sum over the four fifths, divided by their number + 2; the recommended-by part counts only titles
-- of the other four). Over every pair of a liked title (3 or 4) and one not liked (1 or 2), `ours` is how often the
-- liked one scores higher, ties half; `popular` the same for the vote count alone (a title with no stored count
-- counts 0); both counted as a rank sum (R4.1-4). It passes with at least 10 liked, 5 not liked and a lead of at
-- least 0.05. ours and popular are rounded to 4 decimals for the page; passes is decided on the exact values.
create or replace function app_movie_recommender._test(p_user uuid, p_media text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with t as (
    select m.tmdb_id as id, m.rating, m.tmdb_id % 5 as fold, app_movie_recommender._weight(m.rating) as w,
           tt.genre_ids, tt.maker_ids, tt.cast_ids, tt.rec_ids, (tt.year / 10) * 10 as decade, coalesce(tt.vote_count, 0) as votes
    from app_movie_recommender.marks m
      left join app_movie_recommender.titles tt on tt.media = m.media and tt.tmdb_id = m.tmdb_id
    where m.user_id = p_user and m.media = p_media and m.rating is not null
  ),
  f as (
    select t.id, t.fold, t.w, 'g'::text as k, x.v from t cross join lateral pg_catalog.unnest(t.genre_ids) as x(v)
    union all select t.id, t.fold, t.w, 'm', x.v from t cross join lateral pg_catalog.unnest(t.maker_ids) as x(v)
    union all select t.id, t.fold, t.w, 'c', x.v from t cross join lateral pg_catalog.unnest(t.cast_ids) as x(v)
    union all select t.id, t.fold, t.w, 'd', t.decade from t where t.decade is not null
  ),
  tot as (select f.k, f.v, sum(f.w) as s, count(*) as n from f group by f.k, f.v),
  byf as (select f.k, f.v, f.fold, sum(f.w) as s, count(*) as n from f group by f.k, f.v, f.fold),
  -- each title's own features, with their affinity from the other four fifths (its own fifth, itself included, out)
  fa as (
    select f.id, f.k, (tot.s - byf.s) / (tot.n - byf.n + 2) as a
    from f
      join tot on tot.k = f.k and tot.v = f.v
      join byf on byf.k = f.k and byf.v = f.v and byf.fold = f.fold
  ),
  parts as (
    select fa.id,
           avg(fa.a) filter (where fa.k = 'g') as g,
           max(fa.a) filter (where fa.k = 'm') as mk,
           avg(fa.a) filter (where fa.k = 'c') as cs,
           max(fa.a) filter (where fa.k = 'd') as d
    from fa group by fa.id
  ),
  rc as (select x.v as id, t.fold, t.w from t cross join lateral pg_catalog.unnest(t.rec_ids) as x(v)),
  rech as (select h.id, sum(rc.w) as s, count(*) as n from t h join rc on rc.id = h.id and rc.fold <> h.fold group by h.id),
  sc as (
    select t.id, t.rating, t.votes, app_movie_recommender._score_of(p.g, p.mk, p.cs, p.d, rech.s / (rech.n + 1)) as score
    from t
      left join parts p on p.id = t.id
      left join rech on rech.id = t.id
  ),
  cnt as (select count(*) filter (where sc.rating >= 3) as liked, count(*) filter (where sc.rating <= 2) as not_liked from sc),
  -- the pairs counted as a rank sum (R4.1-4): titles grouped by equal score (then by equal votes), each group's liked
  -- titles beat every not-liked title of a lower group and tie half with those of their own; the same exact sums as
  -- the join of every liked title with every not-liked one, in n log n, not n squared
  gs as (
    select count(*) filter (where sc.rating >= 3) as l, count(*) filter (where sc.rating <= 2) as n,
           coalesce(sum(count(*) filter (where sc.rating <= 2)) over (order by sc.score rows between unbounded preceding and 1 preceding), 0) as below
    from sc group by sc.score
  ),
  gv as (
    select count(*) filter (where sc.rating >= 3) as l, count(*) filter (where sc.rating <= 2) as n,
           coalesce(sum(count(*) filter (where sc.rating <= 2)) over (order by sc.votes rows between unbounded preceding and 1 preceding), 0) as below
    from sc group by sc.votes
  ),
  pr as (
    select (select sum(gs.l * (gs.below + 0.5 * gs.n)) from gs) as ours,
           (select sum(gv.l * (gv.below + 0.5 * gv.n)) from gv) as popular
  ),
  res as (
    select cnt.liked, cnt.not_liked,
           case when cnt.liked > 0 and cnt.not_liked > 0 then pr.ours / (cnt.liked * cnt.not_liked) end as ours,
           case when cnt.liked > 0 and cnt.not_liked > 0 then pr.popular / (cnt.liked * cnt.not_liked) end as popular
    from cnt cross join pr
  )
  select pg_catalog.jsonb_build_object(
    'liked', res.liked, 'not_liked', res.not_liked,
    'ours', pg_catalog.round(res.ours, 4), 'popular', pg_catalog.round(res.popular, 4),
    'passes', coalesce(res.liked >= 10 and res.not_liked >= 5 and res.ours - res.popular >= 0.05, false))
  from res
$$;

-- A suggestion's reasons (AC-58): at most two titles the viewer rated Liked or Loved that recommend it, share a
-- director or creator with it, or share a cast member ("both" when the other rated that title Liked or Loved too, as
-- Both liked shows), then "Well known" when it is. Never a title only the other rated, a rating or a score.
create or replace function app_movie_recommender._reasons(p_me uuid, p_other uuid, p_media text, p_id integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('kind', case when q.both_liked then 'both' else 'mine' end, 'via', q.via,
                                                               'media', p_media, 'id', q.id, 'name', q.name)
               order by q.both_liked desc, q.via_rank, q.rating desc, q.name, q.id)
      from (
        select r.* from (
          select l.tmdb_id as id, lt.name, l.rating,
                 exists (select 1 from app_movie_recommender.marks b
                         where b.user_id = p_other and b.media = p_media and b.tmdb_id = l.tmdb_id and b.rating >= 3) as both_liked,
                 case when p_id = any (lt.rec_ids) then 1 when lt.maker_ids && x.maker_ids then 2 else 3 end as via_rank,
                 case when p_id = any (lt.rec_ids) then 'recommends' when lt.maker_ids && x.maker_ids then 'maker' else 'cast' end as via
          from app_movie_recommender.marks l
            join app_movie_recommender.titles lt on lt.media = l.media and lt.tmdb_id = l.tmdb_id
            cross join (select t.maker_ids, t.cast_ids from app_movie_recommender.titles t where t.media = p_media and t.tmdb_id = p_id) x
          where l.user_id = p_me and l.media = p_media and l.rating >= 3 and lt.name is not null
            and (p_id = any (lt.rec_ids) or lt.maker_ids && x.maker_ids or lt.cast_ids && x.cast_ids)
        ) r
        order by r.both_liked desc, r.via_rank, r.rating desc, r.name, r.id
        limit 2
      ) q), '[]'::jsonb)
    || case when exists (select 1 from app_movie_recommender.titles t where t.media = p_media and t.tmdb_id = p_id and t.well_known)
            then '[{"kind": "well_known"}]'::jsonb else '[]'::jsonb end
$$;

-- ---- The functions of the contract (milestone 4) --------------------------------------------------------------

-- AC-36, AC-52: writes at most 40 titles {media, id, title, details (optional), well_known (optional)}, or {media, id,
-- gone: true} for a title TMDB no longer knows (R4.1-3, D-103); no mark is
-- made (replaces 0002's). A title is written when the caller has a mark on it (as before, R2.1-8), when it comes with
-- the well-known mark (TMDB's most-voted list, which "New for both" stores), when it is stored as well known already,
-- or when one of the caller's own Liked or Loved titles recommends it (a seed); the others are skipped. The listing
-- fields are written with fetched_at, the details with details_at, each only when sent ("each write sets the time of
-- the group of fields it writes and no other"); well_known is only ever set, never cleared (the purge clears it with
-- the listing). Listings no mark refers to (well-known titles and seeds among them) are cleared at a full catalog
-- (_save_listings, R2.2-3).
create or replace function app_movie_recommender.save_titles(p_me uuid, p_items jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := app_movie_recommender._me();
  it jsonb;
  mine jsonb;
  adding integer;
begin
  if p_me is distinct from me then return app_movie_recommender._no('session_changed'); end if;
  if not exists (select 1 from app_movie_recommender.members m where m.user_id = me) then
    return app_movie_recommender._no('not_member');
  end if;
  if not app_movie_recommender._valid_keys(p_items, 40) then return app_movie_recommender._no('bad_input'); end if;
  for it in select e from pg_catalog.jsonb_array_elements(p_items) e loop
    -- both flags' types first, so that no cast below can raise (R4.2-2)
    if coalesce(pg_catalog.jsonb_typeof(it -> 'gone'), 'null') not in ('null', 'boolean') then return app_movie_recommender._no('bad_input'); end if;
    if coalesce(pg_catalog.jsonb_typeof(it -> 'well_known'), 'null') not in ('null', 'boolean') then return app_movie_recommender._no('bad_input'); end if;
    if coalesce((it ->> 'gone')::boolean, false) then
      -- a title TMDB no longer knows (R4.1-3): nothing else comes with it
      if coalesce(pg_catalog.jsonb_typeof(it -> 'title'), 'null') <> 'null' or coalesce(pg_catalog.jsonb_typeof(it -> 'details'), 'null') <> 'null'
         or coalesce((it ->> 'well_known')::boolean, false) then return app_movie_recommender._no('bad_input'); end if;
      continue;
    end if;
    if not app_movie_recommender._valid_title(it -> 'title') then return app_movie_recommender._no('bad_input'); end if;
    if coalesce(pg_catalog.jsonb_typeof(it -> 'details'), 'null') <> 'null' and not app_movie_recommender._valid_details(it -> 'details') then
      return app_movie_recommender._no('bad_input');
    end if;
  end loop;
  select coalesce(pg_catalog.jsonb_agg(e), '[]'::jsonb) into mine
  from pg_catalog.jsonb_array_elements(p_items) e
  where exists (select 1 from app_movie_recommender.marks m
                where m.user_id = me and m.media = e ->> 'media' and m.tmdb_id = (e ->> 'id')::numeric::integer)
     or coalesce((e ->> 'well_known')::boolean, false)
     or exists (select 1 from app_movie_recommender.titles t
                where t.media = e ->> 'media' and t.tmdb_id = (e ->> 'id')::numeric::integer and t.well_known)
     or exists (select 1 from app_movie_recommender.marks m
                  join app_movie_recommender.titles t on t.media = m.media and t.tmdb_id = m.tmdb_id
                where m.user_id = me and m.media = e ->> 'media' and m.rating >= 3 and (e ->> 'id')::numeric::integer = any (t.rec_ids));
  if not app_movie_recommender._save_listings(mine) then return app_movie_recommender._no('catalog_full'); end if;
  -- under the catalog lock _save_listings took
  update app_movie_recommender.titles t set
    runtime = (e #>> '{details,runtime}')::numeric::integer,
    maker_ids = array(select g::text::numeric::integer from pg_catalog.jsonb_array_elements(e #> '{details,makers}') g),
    cast_ids = array(select g::text::numeric::integer from pg_catalog.jsonb_array_elements(e #> '{details,cast}') g),
    rec_ids = array(select g::text::numeric::integer from pg_catalog.jsonb_array_elements(e #> '{details,recs}') g),
    details_at = pg_catalog.now()
  from pg_catalog.jsonb_array_elements(mine) e
  where t.media = e ->> 'media' and t.tmdb_id = (e ->> 'id')::numeric::integer and pg_catalog.jsonb_typeof(e -> 'details') = 'object';
  update app_movie_recommender.titles t set well_known = true
  from pg_catalog.jsonb_array_elements(mine) e
  where t.media = e ->> 'media' and t.tmdb_id = (e ->> 'id')::numeric::integer and coalesce((e ->> 'well_known')::boolean, false) and not t.well_known;
  -- R4.1-3: a title TMDB no longer knows is recorded as checked, with no details (and no listing when none is stored),
  -- so it is not asked again at every visit; the purge removes the record after 180 days like any details
  if exists (select 1 from pg_catalog.jsonb_array_elements(mine) e where coalesce((e ->> 'gone')::boolean, false)) then
    perform app_movie_recommender._lock_catalog();
    update app_movie_recommender.titles t set runtime = null, maker_ids = '{}', cast_ids = '{}', rec_ids = '{}', details_at = pg_catalog.now()
    from pg_catalog.jsonb_array_elements(mine) e
    where t.media = e ->> 'media' and t.tmdb_id = (e ->> 'id')::numeric::integer and coalesce((e ->> 'gone')::boolean, false);
    select count(*) into adding
    from pg_catalog.jsonb_array_elements(mine) e
    where coalesce((e ->> 'gone')::boolean, false)
      and not exists (select 1 from app_movie_recommender.titles t where t.media = e ->> 'media' and t.tmdb_id = (e ->> 'id')::numeric::integer);
    -- a record of a missing title is not worth a listing's room: only while the catalog has room for it
    if adding > 0 and (select count(*) from app_movie_recommender.titles) + adding <= 50000 then
      insert into app_movie_recommender.titles (media, tmdb_id, maker_ids, cast_ids, rec_ids, details_at)
      select e ->> 'media', (e ->> 'id')::numeric::integer, '{}', '{}', '{}', pg_catalog.now()
      from pg_catalog.jsonb_array_elements(mine) e
      where coalesce((e ->> 'gone')::boolean, false)
        and not exists (select 1 from app_movie_recommender.titles t where t.media = e ->> 'media' and t.tmdb_id = (e ->> 'id')::numeric::integer)
      order by e ->> 'media', (e ->> 'id')::numeric::integer
      on conflict (media, tmdb_id) do nothing;
    end if;
  end if;
  return pg_catalog.jsonb_build_object('ok', true, 'saved', pg_catalog.jsonb_array_length(mine));
end $$;

-- AC-52: the caller's own rated titles whose details are not stored (never fetched, or blanked by the purge), at most
-- 40, the latest changed first, so a title just rated is completed at the next visit. p_skip (DEVIATION, D-110): at
-- most 200 keys {media, id}, none twice (as my_marks' keys), that the page already tried in this run and could not
-- fetch; they are passed over, so titles failing at the head do not hide the older ones (R4.1-3 reopened). Absent:
-- none.
create or replace function app_movie_recommender.missing_details(p_skip jsonb default '[]'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := app_movie_recommender._me();
begin
  if not exists (select 1 from app_movie_recommender.members m where m.user_id = me) then
    return app_movie_recommender._no('not_member');
  end if;
  if not app_movie_recommender._valid_keys(p_skip, 200) then return app_movie_recommender._no('bad_input'); end if;
  return pg_catalog.jsonb_build_object('ok', true, 'me', me, 'items', coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('media', q.media, 'id', q.tmdb_id) order by q.updated_at desc, q.media, q.tmdb_id)
    from (
      select m.media, m.tmdb_id, m.updated_at
      from app_movie_recommender.marks m
        left join app_movie_recommender.titles t on t.media = m.media and t.tmdb_id = m.tmdb_id
      where m.user_id = me and m.rating is not null and t.details_at is null
        and not exists (select 1 from pg_catalog.jsonb_array_elements(p_skip) k
                        where k ->> 'media' = m.media and (k ->> 'id')::numeric::integer = m.tmdb_id)
      order by m.updated_at desc, m.media, m.tmdb_id
      limit 40
    ) q), '[]'::jsonb));
end $$;

-- AC-52: ids, the titles the caller's own Liked or Loved titles of a kind recommend (at most 500, most recommended
-- first), and missing (DEVIATION, D-93): the caller's candidates of that kind whose details are not stored (a
-- listing alone blanked is not asked for, R4.1-6, D-105), at most 100, seeds first (most recommended first), then well-known titles by votes; titles the caller marked seen
-- or "Not for me" left out. The page fetches those (at most 100 a visit) before it asks new_for_both.
create or replace function app_movie_recommender.my_seeds(p_media text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := app_movie_recommender._me();
begin
  if not exists (select 1 from app_movie_recommender.members m where m.user_id = me) then
    return app_movie_recommender._no('not_member');
  end if;
  if p_media is null or p_media not in ('movie', 'tv') then return app_movie_recommender._no('bad_input'); end if;
  return pg_catalog.jsonb_build_object('ok', true, 'me', me,
    'ids', coalesce((select pg_catalog.jsonb_agg(s.tmdb_id order by s.n desc, s.tmdb_id) from app_movie_recommender._seeds(me, p_media) s), '[]'::jsonb),
    'missing', coalesce((
      select pg_catalog.jsonb_agg(q.id order by q.grp, q.rank)
      from (
        select d.id, d.grp, d.rank
        from (
          select distinct on (c.id) c.id, c.grp, c.rank
          from (
            select s.tmdb_id as id, 0 as grp, row_number() over (order by s.n desc, s.tmdb_id) as rank from app_movie_recommender._seeds(me, p_media) s
            union all
            select w.tmdb_id, 1, row_number() over (order by t.vote_count desc nulls last, w.tmdb_id)
            from app_movie_recommender._well_known(p_media) w
              join app_movie_recommender.titles t on t.media = p_media and t.tmdb_id = w.tmdb_id
          ) c
          order by c.id, c.grp, c.rank
        ) d
          left join app_movie_recommender.titles t on t.media = p_media and t.tmdb_id = d.id
        where t.details_at is null
          and not exists (select 1 from app_movie_recommender.marks x
                          where x.user_id = me and x.media = p_media and x.tmdb_id = d.id and (x.seen or x.intent = 'not_for_me'))
        order by d.grp, d.rank
        limit 100
      ) q), '[]'::jsonb));
end $$;

-- AC-52 to AC-58: "New for both" for one kind. Shown only when both have rated at least 20 films (10 series); before
-- that ready is false, need_mine is how many more the caller needs and partner_ready whether the other has enough
-- (yes or no, never a number). Then: the caller's candidates with a stored name, that neither has marked seen or "Not
-- for me", that both score above 0; at most 30, by the caller's own score, then votes. tested is true only when both
-- people's tests of this kind pass. Each item is a card with its reasons and the caller's own "Want to see".
create or replace function app_movie_recommender.new_for_both(p_media text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := app_movie_recommender._me();
  other uuid;
  need integer;
  mine_n integer;
  theirs_n integer;
  ids integer[];
  got jsonb;
  tested boolean := false;
begin
  if not exists (select 1 from app_movie_recommender.members m where m.user_id = me) then
    return app_movie_recommender._no('not_member');
  end if;
  if p_media is null or p_media not in ('movie', 'tv') then return app_movie_recommender._no('bad_input'); end if;
  other := app_movie_recommender._partner_of(me);
  if other is null then return app_movie_recommender._no('no_partner'); end if;
  need := case when p_media = 'movie' then 20 else 10 end;
  select count(*) into mine_n from app_movie_recommender.marks m where m.user_id = me and m.media = p_media and m.rating is not null;
  select count(*) into theirs_n from app_movie_recommender.marks m where m.user_id = other and m.media = p_media and m.rating is not null;
  if mine_n < need or theirs_n < need then
    return pg_catalog.jsonb_build_object('ok', true, 'me', me, 'ready', false, 'need_mine', greatest(need - mine_n, 0),
      'partner_ready', theirs_n >= need, 'tested', false, 'items', '[]'::jsonb);
  end if;
  select array_agg(c.tmdb_id) into ids
  from app_movie_recommender._candidates(me, p_media) c
    join app_movie_recommender.titles t on t.media = p_media and t.tmdb_id = c.tmdb_id
  where t.name is not null
    and not exists (select 1 from app_movie_recommender.marks x
                    where x.user_id in (me, other) and x.media = p_media and x.tmdb_id = c.tmdb_id and (x.seen or x.intent = 'not_for_me'));
  select coalesce(pg_catalog.jsonb_agg(app_movie_recommender._card(p_media, q.tmdb_id)
           || pg_catalog.jsonb_build_object(
                'reasons', app_movie_recommender._reasons(me, other, p_media, q.tmdb_id),
                'want', exists (select 1 from app_movie_recommender.marks w where w.user_id = me and w.media = p_media and w.tmdb_id = q.tmdb_id and w.intent = 'want'))
           order by q.score desc, q.votes desc nulls last, q.tmdb_id), '[]'::jsonb) into got
  from (
    select a.tmdb_id, a.score, t.vote_count as votes
    from app_movie_recommender._scores(me, p_media, ids) a
      join app_movie_recommender._scores(other, p_media, ids) b on b.tmdb_id = a.tmdb_id
      join app_movie_recommender.titles t on t.media = p_media and t.tmdb_id = a.tmdb_id
    where a.score > 0 and b.score > 0
    order by a.score desc, t.vote_count desc nulls last, a.tmdb_id
    limit 30
  ) q;
  -- the other's test only when the caller's passes: tested is one yes or no for both
  if (app_movie_recommender._test(me, p_media) ->> 'passes')::boolean then
    tested := (app_movie_recommender._test(other, p_media) ->> 'passes')::boolean;
  end if;
  return pg_catalog.jsonb_build_object('ok', true, 'me', me, 'ready', true, 'need_mine', 0, 'partner_ready', true, 'tested', tested, 'items', got);
end $$;

-- AC-56, AC-57: the caller's own test of one kind: liked, not_liked, ours, popular, passes (the caller's rows only;
-- each person sees only their own numbers).
create or replace function app_movie_recommender.test_suggestions(p_media text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := app_movie_recommender._me();
begin
  if not exists (select 1 from app_movie_recommender.members m where m.user_id = me) then
    return app_movie_recommender._no('not_member');
  end if;
  if p_media is null or p_media not in ('movie', 'tv') then return app_movie_recommender._no('bad_input'); end if;
  return pg_catalog.jsonb_build_object('ok', true, 'me', me) || app_movie_recommender._test(me, p_media);
end $$;

-- ---- Grants (milestone 4) --------------------------------------------------------------------------------------
-- Each new function is revoked from public, anon and authenticated first, then granted as section 5 says.

revoke all on function app_movie_recommender._weight(smallint) from public, anon, authenticated;
revoke all on function app_movie_recommender._score_of(numeric, numeric, numeric, numeric, numeric) from public, anon, authenticated;
revoke all on function app_movie_recommender._valid_details(jsonb) from public, anon, authenticated;
revoke all on function app_movie_recommender._seeds(uuid, text) from public, anon, authenticated;
revoke all on function app_movie_recommender._well_known(text) from public, anon, authenticated;
revoke all on function app_movie_recommender._candidates(uuid, text) from public, anon, authenticated;
revoke all on function app_movie_recommender._scores(uuid, text, integer[]) from public, anon, authenticated;
revoke all on function app_movie_recommender._test(uuid, text) from public, anon, authenticated;
revoke all on function app_movie_recommender._reasons(uuid, uuid, text, integer) from public, anon, authenticated;
revoke all on function app_movie_recommender.missing_details(jsonb) from public, anon, authenticated;
revoke all on function app_movie_recommender.my_seeds(text) from public, anon, authenticated;
revoke all on function app_movie_recommender.new_for_both(text) from public, anon, authenticated;
revoke all on function app_movie_recommender.test_suggestions(text) from public, anon, authenticated;

grant execute on function app_movie_recommender.missing_details(jsonb) to authenticated;
grant execute on function app_movie_recommender.my_seeds(text) to authenticated;
grant execute on function app_movie_recommender.new_for_both(text) to authenticated;
grant execute on function app_movie_recommender.test_suggestions(text) to authenticated;
