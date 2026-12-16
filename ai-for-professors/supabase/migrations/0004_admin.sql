-- AI for Professors: the admin view of learners (the owner's request of 16 December 2026, relayed by PManager:
-- "an admin panel so I can see who has signed in and how many modules they have completed").
--
-- Adds one function and changes nothing else. Read-only. Only people in platform.admins get anything back
-- (app_ai_for_professors.is_admin(), from 0001); everyone else, signed in or not, gets an error and no rows.
--
-- Who is listed: anyone with a row in this course's own tables (module_progress, learners or shared_items),
-- so only people who used this course signed in, never the rest of auth.users, which other HintWise apps share.
-- A learners row alone is not enough to find everyone: sync_progress() writes it only when the browser has
-- something to say about the certificate or the capstone. Someone who signed in but opened no module, or only
-- voted or reported, is not listed (the page says so).
--
-- Which modules count is the site's curriculum, not the database's, so the page passes the core slugs (the
-- certificate's 20) and the optional ones (Part 6) in. A pass of any other slug, such as one a browser made up,
-- counts for neither.
--
-- First and last seen are this course's activity only: never auth.users.last_sign_in_at, which every HintWise
-- app updates (review of #30). The visit times come from the browser (sync_progress() stores them as sent), so a
-- time later than now is ignored; the server's own times (when a row was last written, when an item was shared)
-- still count.
--
-- The name: the name the sign-in sent (Google's full_name or name), else the name the person last shared in the
-- gallery with, else the part of the email address before the @, as the About page describes the account.
--
-- The totals ride on every row and are counted before the row limit, so they stay right when the list is cut
-- short (here at 5,000 rows, or sooner by the API's own row cap); the page says when it shows fewer rows.

create or replace function app_ai_for_professors.admin_learners(p_core text[], p_optional text[])
returns table (
  display_name text,
  email text,
  first_seen timestamptz,
  last_seen timestamptz,
  core_passed integer,
  optional_passed integer,
  capstone_done boolean,
  cert_name text,
  total_learners integer,
  total_passed_one integer,
  total_passed_all integer,
  total_certificate integer
)
language plpgsql stable security definer set search_path = '' as $$
declare
  n_core integer;
begin
  if not app_ai_for_professors.is_admin() then
    raise exception 'admin-only' using errcode = '42501';
  end if;
  if p_core is null or p_optional is null or cardinality(p_core) > 100 or cardinality(p_optional) > 100 then
    raise exception 'bad_modules' using errcode = '22023';
  end if;
  select count(distinct c) into n_core from unnest(p_core) c;
  return query
  with people as (
    select l.user_id from app_ai_for_professors.learners l
    union
    select m.user_id from app_ai_for_professors.module_progress m
    union
    select i.user_id from app_ai_for_professors.shared_items i
  ),
  prog as (
    select m.user_id,
      count(*) filter (where m.passed_at is not null and m.module = any (p_core)) as core_passed,
      count(*) filter (where m.passed_at is not null and m.module = any (p_optional) and not (m.module = any (p_core))) as optional_passed,
      min(case when m.first_visit <= now() then m.first_visit end) as first_visit,
      max(greatest(case when m.last_visit <= now() then m.last_visit end, m.updated_at)) as last_activity
    from app_ai_for_professors.module_progress m
    group by m.user_id
  ),
  shares as (
    select i.user_id, min(i.created_at) as first_share, max(i.created_at) as last_share,
      (array_agg(i.display_name order by i.created_at desc))[1] as name
    from app_ai_for_professors.shared_items i
    group by i.user_id
  ),
  listed as (
    select
      coalesce(
        nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
        nullif(btrim(u.raw_user_meta_data ->> 'name'), ''),
        s.name,
        split_part(u.email::text, '@', 1)
      )::text as name,
      u.email::text as address,
      least(pr.first_visit, s.first_share, l.updated_at) as first_raw,
      greatest(pr.last_activity, s.last_share, l.updated_at) as last_raw,
      coalesce(pr.core_passed, 0)::integer as core_n,
      coalesce(pr.optional_passed, 0)::integer as optional_n,
      coalesce(l.capstone_done, false) as capstone,
      l.cert_name as certificate_name
    from people p
    join auth.users u on u.id = p.user_id
    left join prog pr on pr.user_id = p.user_id
    left join shares s on s.user_id = p.user_id
    left join app_ai_for_professors.learners l on l.user_id = p.user_id
  ),
  -- A server time is never later than now, but make sure; least() would turn a missing time into now.
  clamped as (
    select y.*,
      case when y.first_raw > now() then now() else y.first_raw end as first_at,
      case when y.last_raw > now() then now() else y.last_raw end as last_at
    from listed y
  )
  select x.name, x.address, x.first_at, x.last_at, x.core_n, x.optional_n, x.capstone, x.certificate_name,
    (count(*) over ())::integer,
    (count(*) filter (where x.core_n > 0) over ())::integer,
    (count(*) filter (where n_core > 0 and x.core_n >= n_core) over ())::integer,
    (count(*) filter (where n_core > 0 and x.core_n >= n_core and x.capstone) over ())::integer
  from clamped x
  order by x.last_at desc nulls last, x.address
  limit 5000;
end;
$$;
comment on function app_ai_for_professors.admin_learners(text[], text[]) is 'Admins only (platform.admins): this course''s signed-in learners with name, email, first and last activity in this course, core and optional modules passed, capstone and certificate name, plus totals over everyone listed. Read-only; at most 5,000 rows (security definer, search_path empty).';

revoke all on function app_ai_for_professors.admin_learners(text[], text[]) from public, anon, authenticated;
grant execute on function app_ai_for_professors.admin_learners(text[], text[]) to authenticated;
