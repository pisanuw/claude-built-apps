-- Reservations for the LLM gateway (hintwise-workflow
-- inbox/2026-12-28-gateway-cap-race). The gateway used to read the spend,
-- decide, call the model, and only then write the llm_usage row, so calls
-- made at the same time all read the same sums and could pass a cap together.
-- Now each call first reserves its place: under a lock per app and per person,
-- one function reads the sums, counts what other calls in flight hold, decides
-- and inserts the reservation. The reservation counts toward every cap until
-- the call is settled (replaced by its llm_usage row, or released) or expires.
--
--   platform.llm_reservations     one row per call in flight
--   platform.llm_spend_and_held   0008's sums with the reservations added, and
--                                 how much of each is held (also check mode)
--   platform.llm_reserve          lock, read, decide, insert
--   platform.llm_settle           insert the llm_usage row and delete the
--                                 reservation, in one transaction
--
-- The rule is the gateway's own (decide() in platform/src/gateway/caps.ts): a
-- call is refused once the spend or the count has REACHED a cap. So on a
-- person's own caps, once their earlier calls have settled, the size of a
-- reservation refuses nobody. Holds can refuse a call that the ledger alone
-- would allow when other calls are in flight: on the app's caps, anyone's; for
-- a stand-in user (0013), any visitor's; for one person, an earlier call still
-- running (a page closed or given up on) or one that was never settled.
-- platform/test/gateway-reserve-db.test.ts compares the two on random cases.
--
-- Security: row level security on with no policies; the functions run as the
-- caller and only service_role may call them.
--
-- A gateway deployed before this file calls none of these and keeps working as
-- before: llm_spend_and_calls (0007, 0008) and the credit functions are not
-- changed. A gateway deployed after it needs this file (its calls answer 500
-- without it). Order: apply-shared (this file), then deploy-gateway.
-- Idempotent: safe to re-run.

create table if not exists platform.llm_reservations (
  id bigint generated always as identity primary key,
  app text not null references platform.llm_apps(slug) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  amount_usd numeric(10,6) not null check (amount_usd >= 0),
  paid_with_credit boolean not null default false,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
comment on table platform.llm_reservations is 'LLM gateway calls in flight: each holds what its call may cost, and one call, against the caps until llm_settle removes it or expires_at passes. Service role only.';
comment on column platform.llm_reservations.amount_usd is 'What the call may cost, estimated high (holdUsd in platform/src/gateway/reserve.ts).';
comment on column platform.llm_reservations.paid_with_credit is 'As llm_usage.paid_with_credit: counted for the app''s caps, not for the person''s.';
comment on column platform.llm_reservations.expires_at is 'Ten minutes after the call began. A worker lives at most 400 s, so only a call that was never settled gets this far; it stops counting then, and the next llm_settle, for any app, removes the row.';
create index if not exists llm_reservations_app_idx on platform.llm_reservations (app);
create index if not exists llm_reservations_user_idx on platform.llm_reservations (user_id);

alter table platform.llm_reservations enable row level security;
revoke all on table platform.llm_reservations from public, anon, authenticated;
-- update: for llm_settle's "for update skip locked"; no function changes a row.
grant select, insert, update, delete on table platform.llm_reservations to service_role;

-- One statement, so a call settled meanwhile is seen either as its reservation
-- or as its llm_usage row, never as neither. An active reservation counts in
-- every window, whenever it was made: its llm_usage row will be dated when it
-- is settled. clock_timestamp(), not now(): llm_reserve may have waited for its
-- lock since its transaction began.
create or replace function platform.llm_spend_and_held(p_app text, p_user uuid)
returns table (
  app_day numeric,
  app_week numeric,
  app_month numeric,
  user_day numeric,
  app_user_day numeric,
  app_user_week numeric,
  app_user_day_calls bigint,
  app_user_week_calls bigint,
  held_app numeric,
  held_user numeric,
  held_app_user numeric,
  held_app_user_calls bigint,
  held_until timestamptz
)
language sql
stable
set search_path = ''
as $$
  with c as materialized (
    select clock_timestamp() as t
  ),
  b as (
    select c.t,
           date_trunc('day', c.t, 'UTC') as d,
           date_trunc('week', c.t, 'UTC') as w,
           date_trunc('month', c.t, 'UTC') as m
    from c
  ),
  s as (
    select
      coalesce(sum(u.cost_usd) filter (where u.app = p_app and u.created_at >= b.d), 0) as app_day,
      coalesce(sum(u.cost_usd) filter (where u.app = p_app and u.created_at >= b.w), 0) as app_week,
      coalesce(sum(u.cost_usd) filter (where u.app = p_app and u.created_at >= b.m), 0) as app_month,
      coalesce(sum(u.cost_usd) filter (where u.user_id = p_user and not u.paid_with_credit and u.created_at >= b.d), 0) as user_day,
      coalesce(sum(u.cost_usd) filter (where u.app = p_app and u.user_id = p_user and not u.paid_with_credit and u.created_at >= b.d), 0) as app_user_day,
      coalesce(sum(u.cost_usd) filter (where u.app = p_app and u.user_id = p_user and not u.paid_with_credit and u.created_at >= b.w), 0) as app_user_week,
      count(*) filter (where u.app = p_app and u.user_id = p_user and u.ok and not u.paid_with_credit and u.created_at >= b.d) as app_user_day_calls,
      count(*) filter (where u.app = p_app and u.user_id = p_user and u.ok and not u.paid_with_credit and u.created_at >= b.w) as app_user_week_calls
    from b
    left join platform.llm_usage u
      on u.created_at >= least(b.w, b.m)
     and (u.app = p_app or u.user_id = p_user)
  ),
  h as (
    select
      coalesce(sum(r.amount_usd) filter (where r.app = p_app), 0) as app,
      coalesce(sum(r.amount_usd) filter (where r.user_id = p_user and not r.paid_with_credit), 0) as usr,
      coalesce(sum(r.amount_usd) filter (where r.app = p_app and r.user_id = p_user and not r.paid_with_credit), 0) as app_usr,
      count(*) filter (where r.app = p_app and r.user_id = p_user and not r.paid_with_credit) as app_usr_calls,
      max(r.expires_at) as until
    from b
    join platform.llm_reservations r
      on r.expires_at > b.t
     and (r.app = p_app or r.user_id = p_user)
  )
  select s.app_day + h.app, s.app_week + h.app, s.app_month + h.app,
         s.user_day + h.usr,
         s.app_user_day + h.app_usr, s.app_user_week + h.app_usr,
         s.app_user_day_calls + h.app_usr_calls, s.app_user_week_calls + h.app_usr_calls,
         h.app, h.usr, h.app_usr, h.app_usr_calls, h.until
  from s cross join h;
$$;
comment on function platform.llm_spend_and_held(text, uuid) is 'As llm_spend_and_calls, with the calls in flight (llm_reservations) added to every sum and count; the held_ columns say how much of each is only reserved, and held_until when the last of it expires. Used by llm_reserve and by the gateway''s check mode.';

-- Reserve a call. reservation_id is null when a cap refuses it; scope then
-- names the cap, in decide()'s order. With p_credit only the app's own caps are
-- checked (a credit pays past the person's caps, never past the app's).
create or replace function platform.llm_reserve(p_app text, p_user uuid, p_amount numeric, p_credit boolean)
returns table (
  reservation_id bigint,
  scope text,
  app_day numeric,
  app_week numeric,
  app_month numeric,
  user_day numeric,
  app_user_day numeric,
  app_user_week numeric,
  app_user_day_calls bigint,
  app_user_week_calls bigint,
  held_app numeric,
  held_user numeric,
  held_app_user numeric,
  held_app_user_calls bigint,
  held_until timestamptz
)
language plpgsql
volatile
set search_path = ''
as $$
#variable_conflict use_column
declare
  a platform.llm_apps;
  s record;
  v_scope text;
  v_id bigint;
begin
  -- The app's lock, then the person's, always in this order: no deadlock. They
  -- are released when this call's transaction ends, long before the model call.
  perform pg_advisory_xact_lock(hashtext('platform.llm_reserve:app'), hashtext(p_app));
  perform pg_advisory_xact_lock(hashtext('platform.llm_reserve:user'), hashtext(p_user::text));

  -- Each statement here has its own snapshot (read committed), so these see
  -- every reservation made by the calls this one waited for.
  select * into a from platform.llm_apps l where l.slug = p_app;
  select * into s from platform.llm_spend_and_held(p_app, p_user);

  -- An app that is not registered has a cap of 0, so it is refused.
  v_scope := case
    when s.app_month >= coalesce(a.cap_month_usd, 0) then 'app-month'
    when s.app_week >= a.cap_week_usd then 'app-week'
    when s.app_day >= a.cap_day_usd then 'app-day'
    when p_credit then null
    when s.app_user_week_calls >= a.cap_app_user_week_calls then 'app-user-week-calls'
    when s.app_user_week >= a.cap_app_user_week_usd then 'app-user-week'
    when s.app_user_day_calls >= a.cap_app_user_day_calls then 'app-user-day-calls'
    when s.app_user_day >= a.cap_app_user_day_usd then 'app-user-day'
    when s.user_day >= a.cap_user_day_usd then 'user-day'
  end;

  if v_scope is null then
    insert into platform.llm_reservations as r (app, user_id, amount_usd, paid_with_credit, expires_at)
    values (p_app, p_user, p_amount, p_credit, clock_timestamp() + interval '10 minutes')
    returning r.id into v_id;
  end if;

  return query select v_id, v_scope,
    s.app_day, s.app_week, s.app_month, s.user_day, s.app_user_day, s.app_user_week,
    s.app_user_day_calls, s.app_user_week_calls,
    s.held_app, s.held_user, s.held_app_user, s.held_app_user_calls, s.held_until;
end;
$$;
comment on function platform.llm_reserve(text, uuid, numeric, boolean) is 'Gateway: before a model call, decide under a lock per app and per person whether the caps allow it, calls in flight included, and if so reserve p_amount and one call. Returns the reservation id, or the scope that refuses, with the sums from before.';

-- Settle a reservation: p_row is the call's llm_usage row, or null to release
-- it without one. The row is written even when the reservation is gone
-- (expired), so the ledger never loses a call.
--
-- The order matters. The insert locks the person's auth.users row (its foreign
-- key), then the delete locks the reservation: the order in which deleting the
-- account takes them, so the two cannot deadlock.
create or replace function platform.llm_settle(p_reservation bigint, p_row jsonb)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  u platform.llm_usage;
begin
  if jsonb_typeof(p_row) = 'object' then
    u := jsonb_populate_record(null::platform.llm_usage, p_row);
    begin
      insert into platform.llm_usage (app, user_id, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, ok, error, paid_with_credit)
      values (u.app, u.user_id, u.model, u.input_tokens, u.output_tokens, u.cache_read_tokens, u.cache_write_tokens, u.cost_usd, u.ok, u.error, u.paid_with_credit);
    exception when foreign_key_violation then
      -- The account was deleted during the call: keep the cost without the
      -- person, as llm_usage does for the account's older rows.
      insert into platform.llm_usage (app, user_id, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, ok, error, paid_with_credit)
      values (u.app, null, u.model, u.input_tokens, u.output_tokens, u.cache_read_tokens, u.cache_write_tokens, u.cost_usd, u.ok, u.error, u.paid_with_credit);
    end;
  end if;

  delete from platform.llm_reservations r where r.id = p_reservation;

  -- Remove expired reservations of every app. Last, and past locked rows, so
  -- this never waits while it holds one.
  delete from platform.llm_reservations r
   where r.id in (select x.id from platform.llm_reservations x where x.expires_at <= clock_timestamp() limit 100 for update skip locked);
end;
$$;
comment on function platform.llm_settle(bigint, jsonb) is 'Gateway: after a model call, write its llm_usage row (without the person if the account is gone) and remove its reservation in one transaction; with a null row, only release the reservation. Also removes expired reservations.';

revoke all on function platform.llm_spend_and_held(text, uuid) from public, anon, authenticated;
revoke all on function platform.llm_reserve(text, uuid, numeric, boolean) from public, anon, authenticated;
revoke all on function platform.llm_settle(bigint, jsonb) from public, anon, authenticated;
grant execute on function platform.llm_spend_and_held(text, uuid) to service_role;
grant execute on function platform.llm_reserve(text, uuid, numeric, boolean) to service_role;
grant execute on function platform.llm_settle(bigint, jsonb) to service_role;
