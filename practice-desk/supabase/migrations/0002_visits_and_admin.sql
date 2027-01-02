-- Practice Desk: the second migration. The owner, 2 January 2027: "Add an admin panel so I can see who has logged in,
-- how much time they spent on the site etc".
--   * `visits`: one row for each signed-in person and day (UTC): when they first and last did something, and for how
--     many seconds they were active. No pages, no clicks, no address, nothing about people who aren't signed in.
--     Written only by visit(). A person can read their own rows.
--   * visit(seconds): called by the page after a sign-in and about once a minute while somebody is active.
--   * is_admin(): whether the caller is a HintWise admin (platform.admins, one list for every app).
--   * admin_panel(): everything the admin page shows, in one answer. Anybody else gets 42501 and no data.
-- `visits` goes with the account (on delete cascade), like the other two tables.
--
-- It creates, alters, grants and revokes only in app_practice_desk, and can run twice. Outside that schema,
-- admin_panel() reads auth.users (email), platform.profiles (name), platform.admins, and the visit counter's
-- platform.app_events, as sums by day. It writes nothing there.

create table if not exists app_practice_desk.visits (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day date not null,
  -- Null when the browser asks not to be tracked: then only the visit is known, and not how long it was.
  seconds integer constraint visits_seconds_check check (seconds between 0 and 86400),
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  constraint visits_pkey primary key (user_id, day)
);
comment on table app_practice_desk.visits is 'One row per signed-in person and UTC day: first and last time seen, and active seconds. Written only by visit(); admins read it through admin_panel().';

alter table app_practice_desk.visits enable row level security;
drop policy if exists visits_select_own on app_practice_desk.visits;
create policy visits_select_own on app_practice_desk.visits for select to authenticated using (user_id = (select auth.uid()));

-- Adds seconds to the caller's day. The page does the counting, so the number proves nothing, but it can never be more
-- than the time since this person was last heard of: two open tabs don't count twice, and nothing counts from before
-- the sign-in. The first call of all is therefore worth 0 seconds.
create or replace function app_practice_desk.visit(p_seconds integer default null) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  before timestamptz;
  seen timestamptz;
  counted integer;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('app_practice_desk.visits:' || me::text, 0));
  seen := pg_catalog.clock_timestamp();
  select max(v.last_at) into before from app_practice_desk.visits v where v.user_id = me;
  if p_seconds is not null then
    counted := greatest(0, least(p_seconds, 86400, coalesce(ceil(extract(epoch from seen - before)), 0)));
  end if;
  insert into app_practice_desk.visits as v (user_id, day, seconds, first_at, last_at)
  values (me, (seen at time zone 'utc')::date, counted, seen, seen)
  on conflict (user_id, day) do update set
    last_at = excluded.last_at,
    seconds = case when excluded.seconds is null then v.seconds else least(86400, coalesce(v.seconds, 0) + excluded.seconds) end;
end $$;

create or replace function app_practice_desk.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (select 1 from platform.admins a where a.user_id = auth.uid())
$$;

-- One jsonb value, so that the Data API's row limit can't cut it:
--   since   when the first visit was recorded, or null
--   people  everybody with a visit, a week or a certificate, the last one seen first, at most 2000. From before
--           `visits` there are only the dates of weeks and certificates.
--   days    the visit counter's last 30 days (UTC), signed in or not: visitors, and seconds with the page in view
-- `state` and `scores` come from people's browsers, so nothing in them is trusted to be a number.
create or replace function app_practice_desk.admin_panel() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
begin
  if not app_practice_desk.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  with v as (
    select x.user_id, min(x.first_at) as first_at, max(x.last_at) as last_at, sum(x.seconds) as seconds, count(*) as days
    from app_practice_desk.visits x group by x.user_id
  ),
  w as (
    select x.user_id, min(least(x.updated_at, now())) as first_at, max(least(x.updated_at, now())) as last_at,
      jsonb_agg(jsonb_build_object(
        'desk', x.desk,
        'mode', case when x.state ->> 'mode' in ('fix', 'live') then x.state ->> 'mode' end,
        'day', case when x.state ->> 'dayN' ~ '^[0-9]$' then (x.state ->> 'dayN')::integer + 1 end
      ) order by x.updated_at desc, x.desk) as list
    from app_practice_desk.weeks x group by x.user_id
  ),
  c as (
    select x.user_id, min(x.done) as first_at, max(x.done) as last_at,
      jsonb_agg(jsonb_build_object(
        'desk', x.desk,
        'mode', x.mode,
        'level', x.level,
        'percent', case when jsonb_typeof(x.scores -> 'percent') = 'number' then x.scores -> 'percent' end,
        'done', x.done
      ) order by x.done desc, x.id) as list
    from app_practice_desk.certificates x group by x.user_id
  ),
  people as (
    select u.email::text as email, nullif(p.display_name, '') as name,
      least(v.first_at, w.first_at, c.first_at) as first_at,
      greatest(v.last_at, w.last_at, c.last_at) as last_at,
      v.seconds, coalesce(v.days, 0) as days,
      coalesce(w.list, '[]'::jsonb) as weeks, coalesce(c.list, '[]'::jsonb) as certificates,
      u.id = auth.uid() as you, u.id
    from (select v.user_id from v union select w.user_id from w union select c.user_id from c) as known
      join auth.users u on u.id = known.user_id
      left join v on v.user_id = u.id
      left join w on w.user_id = u.id
      left join c on c.user_id = u.id
      left join platform.profiles p on p.id = u.id
    order by last_at desc, u.id
    limit 2000
  ),
  days as (
    select (e.at at time zone 'utc')::date as day, count(distinct e.visitor) as visitors,
      coalesce(sum(e.value) filter (where e.name = 'engaged'), 0) as seconds
    from platform.app_events e
    where e.app = 'practice-desk' and e.at >= ((now() at time zone 'utc')::date - 29)::timestamp at time zone 'utc'
    group by 1
  )
  select jsonb_build_object(
    'since', (select min(x.first_at) from app_practice_desk.visits x),
    'people', (select coalesce(jsonb_agg(to_jsonb(people) - 'id' order by people.last_at desc, people.id), '[]'::jsonb) from people),
    'days', (select coalesce(jsonb_agg(to_jsonb(days) order by days.day desc), '[]'::jsonb) from days)
  ) into result;
  return result;
end $$;

-- As in 0001: everything new is taken from everybody first, and then only what the page needs is given back.
revoke all on app_practice_desk.visits from public, anon, authenticated;
revoke all on function app_practice_desk.visit(integer), app_practice_desk.is_admin(), app_practice_desk.admin_panel() from public, anon, authenticated;
grant select on app_practice_desk.visits to authenticated;
grant execute on function app_practice_desk.visit(integer), app_practice_desk.is_admin(), app_practice_desk.admin_panel() to authenticated;

-- The Data API learns about the new functions.
notify pgrst, 'reload schema';
