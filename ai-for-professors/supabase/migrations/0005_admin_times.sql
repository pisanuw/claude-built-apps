-- AI for Professors: the admin view's times, bounded on both sides (#30 review minors, relayed by PManager).
--
-- Replaces app_ai_for_professors.admin_learners(text[], text[]) from 0004 with the same signature, the same
-- columns and the same grants; nothing else changes. 0004 is applied, so it stays as it is.
--
-- 1. A visit time from the browser before the course existed (its first commit, 16 December 2026)
--    is ignored, as one later than now already was, so a made-up 1970 cannot become someone's first seen.
-- 2. First seen is never blank for anyone listed: the earliest server time a person's rows carry (a progress
--    row's write, a share, the learners row) also counts, so a learner whose browser times were all ignored
--    still has one. Everyone listed has at least one such row.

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
  course_start constant timestamptz := '2026-12-16T00:00:00Z';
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
      min(case when m.first_visit between course_start and now() then m.first_visit end) as first_visit,
      min(m.updated_at) as first_write,
      max(greatest(case when m.last_visit between course_start and now() then m.last_visit end, m.updated_at)) as last_activity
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
      least(pr.first_visit, pr.first_write, s.first_share, l.updated_at) as first_raw,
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
