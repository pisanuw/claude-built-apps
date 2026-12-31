-- Read-only, counts only (the Actions log is public): is one app's traffic people or
-- automated browsers? Last 7 days of platform.app_events for the app in the first line.
-- No visitor id, IP, user agent or full path is printed: paths are cut to their first
-- segment, referrer hosts need 20 or more pageviews to be named, and the busiest
-- visitor-days are shown as numbers only.
-- Signs of automation it shows: many pageviews per visitor-day, pageviews with no
-- "engaged" event (a real tab reports seconds visible when it is hidden or closed),
-- no referrer, an even spread over all 24 hours, and a few visitor-days carrying most views.
-- Run: Supabase admin, command sql, arg platform/supabase/ops/app-events-traffic.sql
with params as (select 'myuni'::text as app, now() - interval '7 days' as since),
e as (
  select a.* from platform.app_events a, params p
  where a.app = p.app and a.at >= p.since
),
vd as (
  select visitor, date_trunc('day', at) as day,
         count(*) filter (where name = 'pageview') as pv,
         count(*) filter (where name = 'engaged') as eng,
         coalesce(sum(value) filter (where name = 'engaged'), 0) as eng_seconds,
         count(*) filter (where name = 'pageview' and referrer is not null) as pv_ref
  from e group by 1, 2
),
buckets as (
  select case when pv = 0 then '0' when pv = 1 then '1' when pv <= 5 then '2-5'
              when pv <= 20 then '6-20' when pv <= 100 then '21-100'
              when pv <= 1000 then '101-1000' else '>1000' end as b,
         count(*) as visitor_days, sum(pv) as pageviews,
         count(*) filter (where eng = 0) as with_no_engaged,
         round(avg(eng_seconds)::numeric, 1) as avg_engaged_seconds,
         count(*) filter (where pv_ref > 0) as with_a_referrer
  from vd group by 1
)
select jsonb_pretty(jsonb_build_object(
  'app', (select app from params),
  'per_day', (select jsonb_agg(x order by x->>'day') from (
      select jsonb_build_object(
        'day', to_char(day, 'YYYY-MM-DD'),
        'pageviews', sum(pv), 'visitor_days', count(*),
        'visitor_days_with_engaged', count(*) filter (where eng > 0),
        'pageviews_per_visitor', round(sum(pv)::numeric / nullif(count(*), 0), 1)) x
      from vd group by day) d),
  'pageviews_per_visitor_day', (select jsonb_object_agg(b, jsonb_build_object(
      'visitor_days', visitor_days, 'pageviews', pageviews, 'with_no_engaged', with_no_engaged,
      'avg_engaged_seconds', avg_engaged_seconds, 'with_a_referrer', with_a_referrer)) from buckets),
  'busiest_20_visitor_days', (select jsonb_agg(jsonb_build_array(pv, eng, round(eng_seconds::numeric))) from (
      select pv, eng, eng_seconds from vd order by pv desc limit 20) t),
  'busiest_note', '[pageviews, engaged events, engaged seconds] for the 20 visitor-days with most pageviews',
  'events', (select jsonb_object_agg(name, n) from (select name, count(*) n from e group by 1) t),
  'device', (select jsonb_object_agg(coalesce(device, 'none'), n) from (
      select device, count(*) n from e where name = 'pageview' group by 1) t),
  'hour_utc', (select jsonb_object_agg(h, n) from (
      select extract(hour from at)::int h, count(*) n from e where name = 'pageview' group by 1) t),
  'referrer', (select jsonb_object_agg(r, n) from (
      select coalesce(referrer, '(none)') r, count(*) n from e where name = 'pageview'
      group by referrer having count(*) >= 20 or referrer is null order by 2 desc limit 12) t),
  'path_first_segment', (select jsonb_object_agg(s, n) from (
      select '/' || coalesce(nullif(split_part(path, '/', 2), ''), '') s, count(*) n
      from e where name = 'pageview' group by 1 order by 2 desc limit 12) t),
  'engaged_seconds_median', (select round((percentile_cont(0.5) within group (order by value))::numeric, 1)
      from e where name = 'engaged')
))::text as traffic;
