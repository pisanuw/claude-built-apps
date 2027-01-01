-- Practice Desk: the first migration. Two tables in app_practice_desk, each row owned by the signed-in person:
--   * `weeks`: the week somebody has under way at a desk, one per person and desk, so that it can go on in another
--     browser. Gone once the certificate is made, or when they start over.
--   * `certificates`: one row for every finished week. Nothing is ever overwritten: a second week at the same desk
--     is a second row. The date is the database's own, and there is no update, so a stored certificate never changes.
-- Row level security lets people read, add and delete only their own rows. `anon` can do nothing. Both tables go
-- with the account (on delete cascade), which is how "Delete my account" removes them.
--
-- The scores come from the browser, so they say what the player's page reported and prove nothing more. The checks
-- below keep the rows sane. They don't make them true.
--
-- It creates, alters, grants and revokes only in app_practice_desk, and can run twice.

create schema if not exists app_practice_desk;
comment on schema app_practice_desk is 'Practice Desk: weeks under way and certificates of signed-in players; dropping the schema retires them.';

create table if not exists app_practice_desk.weeks (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  desk text not null constraint weeks_desk_check check (desk ~ '^[a-z]{2,20}$'),
  state jsonb not null constraint weeks_state_check check (jsonb_typeof(state) = 'object' and octet_length(state::text) <= 60000),
  updated_at timestamptz not null default now(),
  constraint weeks_pkey primary key (user_id, desk)
);
comment on table app_practice_desk.weeks is 'The week a signed-in player has under way at a desk: choices and minutes, nothing they typed.';

create table if not exists app_practice_desk.certificates (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  desk text not null constraint certificates_desk_check check (desk ~ '^[a-z]{2,20}$'),
  mode text not null constraint certificates_mode_check check (mode in ('fix', 'live')),
  level text not null constraint certificates_level_check check (level in ('Beginner', 'Skilled', 'Expert')),
  name text not null constraint certificates_name_check check (char_length(name) between 1 and 60 and name = btrim(name)),
  scores jsonb not null constraint certificates_scores_check check (jsonb_typeof(scores) = 'object' and octet_length(scores::text) <= 1000),
  done timestamptz not null default now(),
  constraint certificates_pkey primary key (id),
  -- Only a week in which nothing could be taken back can reach Expert.
  constraint certificates_expert_check check (level <> 'Expert' or mode = 'live')
);
comment on table app_practice_desk.certificates is 'One row for every finished week of a signed-in player, with the name they typed for it.';
create index if not exists certificates_by_person on app_practice_desk.certificates (user_id, done desc);

alter table app_practice_desk.weeks enable row level security;
alter table app_practice_desk.certificates enable row level security;

drop policy if exists weeks_select_own on app_practice_desk.weeks;
create policy weeks_select_own on app_practice_desk.weeks for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists weeks_insert_own on app_practice_desk.weeks;
create policy weeks_insert_own on app_practice_desk.weeks for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists weeks_update_own on app_practice_desk.weeks;
create policy weeks_update_own on app_practice_desk.weeks for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists weeks_delete_own on app_practice_desk.weeks;
create policy weeks_delete_own on app_practice_desk.weeks for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists certificates_select_own on app_practice_desk.certificates;
create policy certificates_select_own on app_practice_desk.certificates for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists certificates_insert_own on app_practice_desk.certificates;
create policy certificates_insert_own on app_practice_desk.certificates for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists certificates_delete_own on app_practice_desk.certificates;
create policy certificates_delete_own on app_practice_desk.certificates for delete to authenticated using (user_id = (select auth.uid()));

-- No more than 300 certificates per person, so that a script can't fill the table. Runs as the caller, who sees only
-- their own rows. The lock keeps two inserts at once from both passing the count.
create or replace function app_practice_desk.certificates_limit() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('app_practice_desk.certificates:' || new.user_id::text, 0));
  if (select count(*) from app_practice_desk.certificates c where c.user_id = new.user_id) >= 300 then
    raise exception 'certificate_limit' using errcode = 'P0001', hint = 'This person already has 300 certificates.';
  end if;
  return new;
end $$;
drop trigger if exists certificates_limit on app_practice_desk.certificates;
create trigger certificates_limit before insert on app_practice_desk.certificates
  for each row execute function app_practice_desk.certificates_limit();

-- Everything is revoked first: the shared project may have default privileges, and a new function can be run by PUBLIC.
revoke all on schema app_practice_desk from public, anon, authenticated;
revoke all on all tables in schema app_practice_desk from public, anon, authenticated;
revoke all on all functions in schema app_practice_desk from public, anon, authenticated;
grant usage on schema app_practice_desk to authenticated;
grant select, insert, update, delete on app_practice_desk.weeks to authenticated;
-- `done` and `id` can't be set by the page: the date on a certificate is the day it was stored.
grant select, delete on app_practice_desk.certificates to authenticated;
grant insert (user_id, desk, mode, level, name, scores) on app_practice_desk.certificates to authenticated;
