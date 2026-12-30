-- Line Break: the first and only migration (SPEC section 5). It holds every table, function, trigger, grant, policy
-- and ceiling of every milestone, because a migration after the first deploy needs the owner's yes. Applied by the
-- Deploy workflow (deploy/target.yml `supabase: true`) through `node platform/supabase-admin.mjs migrate line-break`,
-- then the schema is exposed and check-schema runs. It creates, alters, grants and inserts only in app_line_break; its
-- functions read auth.users, platform.admins and platform.profiles. It creates no extension. Written to run twice: an
-- applied file never changes.
--
-- What decides what:
--   * `progress`, `rules`, `classes` and `people` hold a person's rows, each with a foreign key to auth.users on delete
--     cascade and row level security with own-row policies (classes: select and delete only; people: select only);
--   * `answers`, `counters`, `class_members` and `class_answers` have row level security on and no policy: only the
--     security definer functions below read or write them (check-schema warns "RLS is on but has no policy" for these
--     four, by design: SPEC section 6);
--   * `anon` has `usage` on the schema and `execute` on record_answer, level_answers, set_answers, class_info,
--     join_class, record_class_answer, class_level_answers and leave_class, and nothing else.
--
-- The database stores break positions, never a score: the function `api` scores every answer it reads with the level
-- data it was deployed with and leaves out the ones that are not allowed (AC-19, AC-20).
--
-- Clearing a flood: remove rows with `delete`, never `truncate`. The delete triggers below keep the counts true; a
-- truncate fires no delete trigger and would leave every count where it was (the table would stay `full`), so the two
-- tables that are counted refuse it (S3-5 c; build/DECISIONS.md).
--
-- The numbers (each one is in src/core/limits.ts too; test/schema.test.ts checks each at its ceiling):
--   answer shape: a level key's answer is an array of at most 120 ascending integers from 1 to 4,000; a set key's is
--     an array of exactly 10 such arrays;
--   moves from 0 to 10,000 for a level key and null for a set key; steps from 0 to 1,000,000,000 for a set key and
--     null for a level key (S3-5 b);
--   answers: 20 different answers of one hash on one key; 20,000 rows on one level key (measured on a local Postgres:
--     build/DECISIONS.md), 5,000 on a set key; 1,000,000 rows and 100,000,000 bytes of answers in all (R1a.1-3: the
--     rows alone let the largest answers fill 6.5 GB);
--   class_answers: 20 different answers of one member on one key; 200 rows a member; across one person's classes,
--     30,000 rows and 5,000,000 bytes of answers (S3-1: lowered from 40,000 rows, and the bytes added, so that
--     class_results and export_my_data stay under 10 MB at the ceilings; build/DECISIONS.md), both counted from the rows;
--     200,000 rows and 100,000,000 bytes of answers in all;
--   both tables together: 600 rows a minute, 100,000 rows and 20,000,000 bytes of answers a UTC day;
--   the public reads (level_answers, set_answers, class_level_answers) list at most 5,000,000 bytes of answers and count
--     the rest in `omitted` (R1a.1-4);
--   classes: 20 a person, 200 members a class; progress: 200 rows a person, 4 KB an answer; rules: 20,000 characters.

create schema if not exists app_line_break;
comment on schema app_line_break is 'Line Break: anonymous answers for the histograms, signed-in progress and rules, instructors'' classes; dropping the schema retires the app.';

-- ---------------------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------------------

create table if not exists app_line_break.answers (
  level_key text not null
    constraint answers_level_key_check check (level_key ~ '^(w[123]-(0[1-9]|[1-9][0-9])|w4-set)\.[0123456789abcdef]{8}$'),
  player_hash text not null constraint answers_player_hash_check check (player_hash ~ '^[0123456789abcdef]{64}$'),
  answer jsonb not null,
  answer_md5 text not null constraint answers_answer_md5_check check (answer_md5 ~ '^[0123456789abcdef]{32}$'),
  -- The answer's size as text, for the byte ceilings (R1a.1-3) and the public reads' byte bound (R1a.1-4).
  answer_bytes integer generated always as (octet_length(answer::text)) stored,
  moves integer constraint answers_moves_check check (moves between 0 and 10000),
  steps bigint constraint answers_steps_check check (steps between 0 and 1000000000),
  created_at timestamptz not null default now(),
  constraint answers_pkey primary key (level_key, player_hash, answer_md5)
);
comment on table app_line_break.answers is 'One anonymous answer: break positions, the moves or steps the browser counted, and a hash of a random device id and the key. Written only by record_answer; read only through level_answers, set_answers and admin_stats.';
create index if not exists answers_key_player_time_idx on app_line_break.answers (level_key, player_hash, created_at);

create table if not exists app_line_break.counters (
  scope text primary key,
  period text not null default '',
  n bigint not null default 0 constraint counters_n_check check (n >= 0)
);
comment on table app_line_break.counters is 'Running counts for the ceilings: ''minute'', ''day'' and ''day_bytes'' (with the period they count), ''answers'' and ''class_answers'' (rows in all), ''answers_bytes'' and ''class_answers_bytes'' (bytes of answers in all), and one row per level key (its rows). Written by the record functions and the delete triggers.';
-- The four fixed rows the delete triggers lower exist from the start, so that a trigger's first update always locks
-- its row and the lock order holds before the first answer (R1a.F1-1). Never delete them.
insert into app_line_break.counters (scope) values ('answers'), ('answers_bytes'), ('class_answers'), ('class_answers_bytes')
  on conflict (scope) do nothing;

create table if not exists app_line_break.progress (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  level_id text not null constraint progress_level_id_check check (level_id ~ '^(w[123]-(0[1-9]|[1-9][0-9])|w4-set)$'),
  level_key text not null
    constraint progress_level_key_check check (level_key ~ '^(w[123]-(0[1-9]|[1-9][0-9])|w4-set)\.[0123456789abcdef]{8}$'),
  answer jsonb not null constraint progress_answer_check check (octet_length(answer::text) <= 4096),
  moves integer constraint progress_moves_check check (moves between 0 and 10000),
  updated_at timestamptz not null default now(),
  constraint progress_pkey primary key (user_id, level_id),
  constraint progress_key_matches_check check (split_part(level_key, '.', 1) = level_id)
);
comment on table app_line_break.progress is 'A signed-in person''s best answer for each level, under the key it was set on. At most 200 rows a person (progress_cap).';

create table if not exists app_line_break.rules (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  source text not null constraint rules_source_check check (char_length(source) <= 20000),
  updated_at timestamptz not null default now()
);
comment on table app_line_break.rules is 'A signed-in person''s World 4 rule, as they typed it.';

create table if not exists app_line_break.classes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  code text not null constraint classes_code_key unique
    constraint classes_code_check check (code ~ '^[23456789abcdefghjkmnpqrstuvwxyz]{8}$'),
  name text not null constraint classes_name_check check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now()
);
comment on table app_line_break.classes is 'An instructor''s class link. Made only by create_class; the owner reads and deletes their own; anyone with the code learns the name through class_info.';
create index if not exists classes_user_idx on app_line_break.classes (user_id);

create table if not exists app_line_break.class_members (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references app_line_break.classes(id) on delete cascade,
  member_hash text not null constraint class_members_hash_check check (member_hash ~ '^[0123456789abcdef]{64}$'),
  adjective integer not null constraint class_members_adjective_check check (adjective between 0 and 63),
  noun integer not null constraint class_members_noun_check check (noun between 0 and 63),
  joined_at timestamptz not null default now(),
  constraint class_members_hash_key unique (class_id, member_hash),
  constraint class_members_name_key unique (class_id, adjective, noun)
);
comment on table app_line_break.class_members is 'A class member: a hash of a device id and the class code, and a nickname as two word numbers (the words ship with the app). Written by join_class, leave_class and remove_member.';

create table if not exists app_line_break.class_answers (
  member_id uuid not null references app_line_break.class_members(id) on delete cascade,
  level_key text not null
    constraint class_answers_level_key_check check (level_key ~ '^(w[123]-(0[1-9]|[1-9][0-9])|w4-set)\.[0123456789abcdef]{8}$'),
  answer jsonb not null,
  answer_md5 text not null constraint class_answers_answer_md5_check check (answer_md5 ~ '^[0123456789abcdef]{32}$'),
  -- The answer's size as text, for the per-person ceiling of 5,000,000 bytes (S3-1).
  answer_bytes integer generated always as (octet_length(answer::text)) stored,
  moves integer constraint class_answers_moves_check check (moves between 0 and 10000),
  steps bigint constraint class_answers_steps_check check (steps between 0 and 1000000000),
  created_at timestamptz not null default now(),
  constraint class_answers_pkey primary key (member_id, level_key, answer_md5)
);
comment on table app_line_break.class_answers is 'A class member''s answer. Written only by record_class_answer; read by class_results (the owner) and, grouped and unnamed, by class_level_answers.';
create index if not exists class_answers_member_time_idx on app_line_break.class_answers (member_id, created_at);

create table if not exists app_line_break.people (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now()
);
comment on table app_line_break.people is 'One row per person who used the app signed in: when they were first and last seen. Written only by touch_person.';

alter table app_line_break.answers enable row level security;
alter table app_line_break.counters enable row level security;
alter table app_line_break.progress enable row level security;
alter table app_line_break.rules enable row level security;
alter table app_line_break.classes enable row level security;
alter table app_line_break.class_members enable row level security;
alter table app_line_break.class_answers enable row level security;
alter table app_line_break.people enable row level security;

-- ---------------------------------------------------------------------------------------------------------------
-- Policies: own rows only.
-- ---------------------------------------------------------------------------------------------------------------

drop policy if exists progress_select_own on app_line_break.progress;
create policy progress_select_own on app_line_break.progress for select to authenticated using (user_id = auth.uid());
drop policy if exists progress_insert_own on app_line_break.progress;
create policy progress_insert_own on app_line_break.progress for insert to authenticated with check (user_id = auth.uid());
drop policy if exists progress_update_own on app_line_break.progress;
create policy progress_update_own on app_line_break.progress for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists progress_delete_own on app_line_break.progress;
create policy progress_delete_own on app_line_break.progress for delete to authenticated using (user_id = auth.uid());

drop policy if exists rules_select_own on app_line_break.rules;
create policy rules_select_own on app_line_break.rules for select to authenticated using (user_id = auth.uid());
drop policy if exists rules_insert_own on app_line_break.rules;
create policy rules_insert_own on app_line_break.rules for insert to authenticated with check (user_id = auth.uid());
drop policy if exists rules_update_own on app_line_break.rules;
create policy rules_update_own on app_line_break.rules for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists rules_delete_own on app_line_break.rules;
create policy rules_delete_own on app_line_break.rules for delete to authenticated using (user_id = auth.uid());

drop policy if exists classes_select_own on app_line_break.classes;
create policy classes_select_own on app_line_break.classes for select to authenticated using (user_id = auth.uid());
drop policy if exists classes_delete_own on app_line_break.classes;
create policy classes_delete_own on app_line_break.classes for delete to authenticated using (user_id = auth.uid());

drop policy if exists people_select_own on app_line_break.people;
create policy people_select_own on app_line_break.people for select to authenticated using (user_id = auth.uid());

-- ---------------------------------------------------------------------------------------------------------------
-- Helpers, granted to no role. Only the security definer functions below call them.
-- ---------------------------------------------------------------------------------------------------------------

create or replace function app_line_break.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (select 1 from platform.admins a where a.user_id = auth.uid())
$$;

-- 'level' for w1-01.0a1b2c3d to w3-99.…, 'set' for w4-set.…, null for anything else.
create or replace function app_line_break.key_kind(k text) returns text
language sql immutable security definer set search_path = '' as $$
  select case
    when k ~ '^w[123]-(0[1-9]|[1-9][0-9])\.[0123456789abcdef]{8}$' then 'level'
    when k ~ '^w4-set\.[0123456789abcdef]{8}$' then 'set'
  end
$$;

create or replace function app_line_break.valid_hash(h text) returns boolean
language sql immutable security definer set search_path = '' as $$
  select h is not null and h ~ '^[0123456789abcdef]{64}$'
$$;

-- One answer to one paragraph: an array of at most 120 ascending integers from 1 to 4,000, each written as a plain
-- integer (no sign, fraction, exponent or leading zero), so that one answer has one text and one md5. The length is
-- checked before the loop, so the work is bounded.
create or replace function app_line_break.valid_breaks(a jsonb) returns boolean
language plpgsql immutable security definer set search_path = '' as $$
declare
  e jsonb;
  prev integer := 0;
  v integer;
begin
  if a is null or jsonb_typeof(a) <> 'array' or jsonb_array_length(a) > 120 then
    return false;
  end if;
  for e in select value from jsonb_array_elements(a) loop
    if jsonb_typeof(e) <> 'number' or e::text !~ '^[1-9][0-9]{0,3}$' then
      return false;
    end if;
    v := e::text::integer;
    if v <= prev or v > 4000 then
      return false;
    end if;
    prev := v;
  end loop;
  return true;
end $$;

-- S3-5 b: for a level key, an answer of valid_breaks, moves from 0 to 10,000 and steps null; for a set key, an array
-- of exactly 10 answers of valid_breaks, steps from 0 to 1,000,000,000 and moves null; anything else is bad input.
create or replace function app_line_break.valid_answer(level_key text, answer jsonb, moves integer, steps bigint) returns boolean
language plpgsql immutable security definer set search_path = '' as $$
declare
  kind text := app_line_break.key_kind(level_key);
  e jsonb;
begin
  if kind = 'level' then
    return moves is not null and moves between 0 and 10000 and steps is null and app_line_break.valid_breaks(answer);
  elsif kind = 'set' then
    if moves is not null or steps is null or steps not between 0 and 1000000000
      or answer is null or jsonb_typeof(answer) <> 'array' or jsonb_array_length(answer) <> 10 then
      return false;
    end if;
    for e in select value from jsonb_array_elements(answer) loop
      if not app_line_break.valid_breaks(e) then
        return false;
      end if;
    end loop;
    return true;
  end if;
  return false;
end $$;

-- The minute and the UTC day a row is counted in.
create or replace function app_line_break.minute_now() returns text
language sql stable security definer set search_path = '' as $$
  select to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI')
$$;

create or replace function app_line_break.day_now() returns text
language sql stable security definer set search_path = '' as $$
  select to_char(now() at time zone 'utc', 'YYYY-MM-DD')
$$;

-- A counter's value; for 'minute' and 'day', 0 when the stored period is not the current one.
create or replace function app_line_break.counter(scope_ text) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when c.scope = 'minute' and c.period <> app_line_break.minute_now() then 0
      when c.scope in ('day', 'day_bytes') and c.period <> app_line_break.day_now() then 0
      else c.n end
    from app_line_break.counters c where c.scope = scope_), 0)
$$;

-- Adds `by_` to a counter; 'minute', 'day' and 'day_bytes' start again from `by_` in a new period.
create or replace function app_line_break.add_count(scope_ text, by_ bigint) returns void
language sql volatile security definer set search_path = '' as $$
  insert into app_line_break.counters as c (scope, period, n)
  values (scope_, case when scope_ = 'minute' then app_line_break.minute_now() when scope_ in ('day', 'day_bytes') then app_line_break.day_now() else '' end, by_)
  on conflict (scope) do update
    set n = case when c.period = excluded.period then c.n + by_ else by_ end,
        period = excluded.period
$$;

-- Adds one to a counter.
create or replace function app_line_break.bump(scope_ text) returns void
language sql volatile security definer set search_path = '' as $$
  select app_line_break.add_count(scope_, 1)
$$;

-- The one advisory lock both record functions take before they read any count, so that two calls at the same moment
-- cannot both pass a ceiling. The two-number form keeps it apart from other apps' locks in the shared database.
create or replace function app_line_break.lock_records() returns void
language sql volatile security definer set search_path = '' as $$
  select pg_advisory_xact_lock(hashtext('app_line_break'), 1)
$$;

-- Eight random bytes from gen_random_uuid() (bytes 0 to 5, 7 and 9, which carry no version or variant bits). A
-- function of its own so that a test can replace it and force a collision.
create or replace function app_line_break.code_bytes() returns bytea
language sql volatile security definer set search_path = '' as $$
  select substr(b, 1, 6) || substr(b, 8, 1) || substr(b, 10, 1) from (select uuid_send(gen_random_uuid()) as b) x
$$;

-- An 8-character class code from the 31-letter alphabet (no 0, 1, i, l or o). Bytes of 248 and above are drawn again
-- so that each letter is equally likely; a code already in use is drawn again.
create or replace function app_line_break.new_class_code() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  alphabet constant text := '23456789abcdefghjkmnpqrstuvwxyz';
  code_ text;
  b bytea;
  i integer;
  v integer;
begin
  loop
    code_ := '';
    while char_length(code_) < 8 loop
      b := app_line_break.code_bytes();
      for i in 0 .. length(b) - 1 loop
        v := get_byte(b, i);
        if v < 248 and char_length(code_) < 8 then
          code_ := code_ || substr(alphabet, (v % 31) + 1, 1);
        end if;
      end loop;
    end loop;
    exit when not exists (select 1 from app_line_break.classes c where c.code = code_);
  end loop;
  return code_;
end $$;

-- The members of a class as class_results and export_my_data return them (S3-1): for each member, the earliest row
-- of each of their newest 60 level keys (newest by that earliest row), and the newest row of each of their newest 5
-- set keys. `with_ids` adds member_id (class_results) or leaves it out (the export). At most 200 members.
create or replace function app_line_break.members_json(class_id_ uuid, with_ids boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(
    (case when with_ids then jsonb_build_object('member_id', m.id) else '{}'::jsonb end)
    || jsonb_build_object(
      'adjective', m.adjective, 'noun', m.noun, 'joined_at', m.joined_at,
      'levels', coalesce((
        select jsonb_agg(jsonb_build_object('level_key', l.level_key, 'answer', l.answer, 'moves', l.moves, 'created_at', l.created_at)
          order by l.level_key)
        from (
          select e.* from (
            select distinct on (a.level_key) a.level_key, a.answer, a.moves, a.created_at
            from app_line_break.class_answers a
            where a.member_id = m.id and app_line_break.key_kind(a.level_key) = 'level'
            order by a.level_key, a.created_at, a.answer_md5
          ) e
          order by e.created_at desc, e.level_key
          limit 60
        ) l), '[]'::jsonb),
      'runs', coalesce((
        select jsonb_agg(jsonb_build_object('level_key', r.level_key, 'answer', r.answer, 'steps', r.steps, 'created_at', r.created_at)
          order by r.created_at desc, r.level_key)
        from (
          select e.* from (
            select distinct on (a.level_key) a.level_key, a.answer, a.steps, a.created_at
            from app_line_break.class_answers a
            where a.member_id = m.id and app_line_break.key_kind(a.level_key) = 'set'
            order by a.level_key, a.created_at desc, a.answer_md5
          ) e
          order by e.created_at desc, e.level_key
          limit 5
        ) r), '[]'::jsonb))
    order by m.joined_at, m.id), '[]'::jsonb)
  from (
    select * from app_line_break.class_members x where x.class_id = class_id_ order by x.joined_at, x.id limit 200
  ) m
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Delete triggers: every way rows go (a class deleted, leave_class, remove_member, delete_my_data, a deleted account,
-- a clean-up) frees its room. Statement triggers with a transition table, security definer, executable by no role.
-- The minute and day counts are never lowered.
-- ---------------------------------------------------------------------------------------------------------------

-- answers_deleted takes the counter rows in record_answer's order (answers, then the level key, then answers_bytes;
-- several keys in the order of their names), one update each, so a clean-up delete under traffic cannot deadlock
-- with record_answer (R1a.T-1). One update over all of them would lock the rows in the plan's order.
create or replace function app_line_break.answers_deleted() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  k record;
begin
  update app_line_break.counters c set n = greatest(0, c.n - (select count(*) from gone)) where c.scope = 'answers';
  for k in select o.level_key as scope, count(*) as n from gone o group by o.level_key order by o.level_key loop
    update app_line_break.counters c set n = greatest(0, c.n - k.n) where c.scope = k.scope;
  end loop;
  update app_line_break.counters c set n = greatest(0, c.n - (select coalesce(sum(o.answer_bytes), 0) from gone o)) where c.scope = 'answers_bytes';
  return null;
end $$;

create or replace function app_line_break.class_answers_deleted() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update app_line_break.counters c set n = greatest(0, c.n - (select count(*) from gone)) where c.scope = 'class_answers';
  update app_line_break.counters c set n = greatest(0, c.n - (select coalesce(sum(o.answer_bytes), 0) from gone o)) where c.scope = 'class_answers_bytes';
  return null;
end $$;

create or replace function app_line_break.refuse_truncate() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'remove rows from %.% with delete, not truncate: the delete trigger keeps the counts true', tg_table_schema, tg_table_name
    using errcode = '0A000';
end $$;

drop trigger if exists answers_deleted on app_line_break.answers;
create trigger answers_deleted after delete on app_line_break.answers
  referencing old table as gone for each statement execute function app_line_break.answers_deleted();
drop trigger if exists class_answers_deleted on app_line_break.class_answers;
create trigger class_answers_deleted after delete on app_line_break.class_answers
  referencing old table as gone for each statement execute function app_line_break.class_answers_deleted();
drop trigger if exists answers_no_truncate on app_line_break.answers;
create trigger answers_no_truncate before truncate on app_line_break.answers
  for each statement execute function app_line_break.refuse_truncate();
drop trigger if exists class_answers_no_truncate on app_line_break.class_answers;
create trigger class_answers_no_truncate before truncate on app_line_break.class_answers
  for each statement execute function app_line_break.refuse_truncate();

-- progress_cap: at most 200 rows a person. A plain trigger (it runs as the caller). It takes the person's lock first,
-- lets a row that already exists through to the primary key (an upsert of a saved level), and only then counts, so a
-- person at the cap can still save a level they have (knowledge/README.md, 2026-12-26).
create or replace function app_line_break.progress_cap() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('app_line_break.progress'), hashtext(new.user_id::text));
  if exists (select 1 from app_line_break.progress p where p.user_id = new.user_id and p.level_id = new.level_id) then
    return new;
  end if;
  if (select count(*) from app_line_break.progress p where p.user_id = new.user_id) >= 200 then
    raise exception 'at most 200 progress rows a person' using errcode = '54000';
  end if;
  return new;
end $$;

drop trigger if exists progress_cap on app_line_break.progress;
create trigger progress_cap before insert on app_line_break.progress
  for each row execute function app_line_break.progress_cap();

-- ---------------------------------------------------------------------------------------------------------------
-- Functions for everyone (anon and authenticated). Each returns one jsonb: {"ok": true, ...} or
-- {"ok": false, "error": "<code>"} (SPEC section 5, the contract).
-- ---------------------------------------------------------------------------------------------------------------

create or replace function app_line_break.record_answer(level_key text, player_hash text, answer jsonb, moves integer, steps bigint)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  key_ text := record_answer.level_key;
  hash_ text := record_answer.player_hash;
  md5_ text;
  bytes_ integer;
  cap bigint;
begin
  if not app_line_break.valid_hash(hash_) or not app_line_break.valid_answer(key_, record_answer.answer, record_answer.moves, record_answer.steps) then
    return jsonb_build_object('ok', false, 'error', 'bad_input');
  end if;
  md5_ := md5(record_answer.answer::text);
  bytes_ := octet_length(record_answer.answer::text);
  perform app_line_break.lock_records();
  if exists (select 1 from app_line_break.answers a where a.level_key = key_ and a.player_hash = hash_ and a.answer_md5 = md5_) then
    return jsonb_build_object('ok', true, 'added', false);
  end if;
  if (select count(*) from app_line_break.answers a where a.level_key = key_ and a.player_hash = hash_) >= 20 then
    return jsonb_build_object('ok', false, 'error', 'limit');
  end if;
  cap := case app_line_break.key_kind(key_) when 'set' then 5000 else 20000 end;
  if app_line_break.counter(key_) >= cap or app_line_break.counter('answers') >= 1000000
    or app_line_break.counter('answers_bytes') + bytes_ > 100000000 then
    return jsonb_build_object('ok', false, 'error', 'full');
  end if;
  if app_line_break.counter('minute') >= 600 or app_line_break.counter('day') >= 100000
    or app_line_break.counter('day_bytes') + bytes_ > 20000000 then
    return jsonb_build_object('ok', false, 'error', 'busy');
  end if;
  insert into app_line_break.answers (level_key, player_hash, answer, answer_md5, moves, steps)
  values (key_, hash_, record_answer.answer, md5_, record_answer.moves, record_answer.steps);
  perform app_line_break.bump('minute');
  perform app_line_break.bump('day');
  perform app_line_break.bump('answers');
  perform app_line_break.bump(key_);
  perform app_line_break.add_count('answers_bytes', bytes_);
  perform app_line_break.add_count('day_bytes', bytes_);
  return jsonb_build_object('ok', true, 'added', true);
end $$;

-- The earliest answer of each hash on a level key: how many there are (total), the distinct answers most frequent
-- first (at most max_entries, never more than the key's cap, which null or a larger number also means, and stopping
-- before the listed answers' text would pass 5,000,000 bytes), every move count, and how many of the counted answers
-- the list leaves out (omitted). No hash and no time.
create or replace function app_line_break.level_answers(level_key text, max_entries integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  key_ text := level_answers.level_key;
  lim integer;
  result jsonb;
begin
  if app_line_break.key_kind(key_) is distinct from 'level' then
    return jsonb_build_object('ok', false, 'error', 'bad_input');
  end if;
  lim := least(greatest(coalesce(max_entries, 20000), 0), 20000);
  with firsts as (
    select distinct on (a.player_hash) a.answer, a.answer_md5, a.answer_bytes, a.moves
    from app_line_break.answers a where a.level_key = key_
    order by a.player_hash, a.created_at, a.answer_md5
  ), grouped as (
    select min(f.answer::text)::jsonb as answer, count(*) as cnt, f.answer_md5, min(f.answer_bytes) as bytes from firsts f group by f.answer_md5
  ), listed as (
    select r.* from (
      select g.*, sum(g.bytes) over (order by g.cnt desc, g.answer_md5 rows unbounded preceding) as run from grouped g
    ) r where r.run <= 5000000 order by r.cnt desc, r.answer_md5 limit lim
  )
  select jsonb_build_object('ok', true,
    'total', (select count(*) from firsts),
    'omitted', (select count(*) from firsts) - coalesce((select sum(l.cnt) from listed l), 0),
    'answers', coalesce((select jsonb_agg(jsonb_build_object('answer', l.answer, 'count', l.cnt) order by l.cnt desc, l.answer_md5) from listed l), '[]'::jsonb),
    'moves', coalesce((select jsonb_agg(jsonb_build_object('moves', m.moves, 'count', m.cnt) order by m.moves)
      from (select f.moves, count(*) as cnt from firsts f group by f.moves) m), '[]'::jsonb))
  into result;
  return result;
end $$;

-- Each hash's 3 newest rows on a set key, newest first, at most max_rows of them and never more than 5,000 (which null
-- or a larger number also means), stopping before the listed answers' text would pass 5,000,000 bytes; `player` is a
-- number that is stable within the one result, never the hash; omitted counts the rows of those 3-a-hash that the list
-- leaves out.
create or replace function app_line_break.set_answers(set_key text, max_rows integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  key_ text := set_answers.set_key;
  lim integer;
  result jsonb;
begin
  if app_line_break.key_kind(key_) is distinct from 'set' then
    return jsonb_build_object('ok', false, 'error', 'bad_input');
  end if;
  lim := least(greatest(coalesce(max_rows, 5000), 0), 5000);
  with ranked as (
    select a.player_hash, a.answer, a.steps, a.created_at, a.answer_md5, a.answer_bytes,
      row_number() over (partition by a.player_hash order by a.created_at desc, a.answer_md5) as rn
    from app_line_break.answers a where a.level_key = key_
  ), kept as (
    select r.* from ranked r where r.rn <= 3
  ), players as (
    select k.player_hash, row_number() over (order by max(k.created_at) desc, k.player_hash) as player
    from kept k group by k.player_hash
  ), listed as (
    select r.* from (
      select k.*, p.player, sum(k.answer_bytes) over (order by k.created_at desc, p.player, k.answer_md5 rows unbounded preceding) as run
      from kept k join players p on p.player_hash = k.player_hash
    ) r where r.run <= 5000000 order by r.created_at desc, r.player, r.answer_md5 limit lim
  )
  select jsonb_build_object('ok', true,
    'omitted', (select count(*) from kept) - (select count(*) from listed),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('player', l.player, 'answer', l.answer, 'steps', l.steps)
      order by l.created_at desc, l.player, l.answer_md5) from listed l), '[]'::jsonb))
  into result;
  return result;
end $$;

create or replace function app_line_break.class_info(code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select jsonb_build_object('ok', true, 'name', c.name) from app_line_break.classes c where c.code = class_info.code),
    jsonb_build_object('ok', false, 'error', 'not_found'))
$$;

-- Joins a class with a nickname (two word numbers). The class's row is locked before counting. A repeat by the same
-- hash changes nothing and returns the pair stored first.
create or replace function app_line_break.join_class(code text, member_hash text, adjective integer, noun integer) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  cls uuid;
  m record;
begin
  if not app_line_break.valid_hash(join_class.member_hash)
    or join_class.adjective is null or join_class.adjective not between 0 and 63
    or join_class.noun is null or join_class.noun not between 0 and 63 then
    return jsonb_build_object('ok', false, 'error', 'bad_input');
  end if;
  select c.id into cls from app_line_break.classes c where c.code = join_class.code for update;
  if cls is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  select x.adjective, x.noun into m from app_line_break.class_members x where x.class_id = cls and x.member_hash = join_class.member_hash;
  if found then
    return jsonb_build_object('ok', true, 'adjective', m.adjective, 'noun', m.noun);
  end if;
  if (select count(*) from app_line_break.class_members x where x.class_id = cls) >= 200 then
    return jsonb_build_object('ok', false, 'error', 'full');
  end if;
  if exists (select 1 from app_line_break.class_members x where x.class_id = cls and x.adjective = join_class.adjective and x.noun = join_class.noun) then
    return jsonb_build_object('ok', false, 'error', 'name_taken');
  end if;
  insert into app_line_break.class_members (class_id, member_hash, adjective, noun)
  values (cls, join_class.member_hash, join_class.adjective, join_class.noun);
  return jsonb_build_object('ok', true, 'adjective', join_class.adjective, 'noun', join_class.noun);
end $$;

-- A class member's answer: the answer rules of record_answer, the member's row locked before judging, and the same
-- minute and day ceilings.
create or replace function app_line_break.record_class_answer(code text, member_hash text, level_key text, answer jsonb, moves integer, steps bigint)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  key_ text := record_class_answer.level_key;
  md5_ text;
  mem uuid;
  owner_ uuid;
  person_rows bigint;
  person_bytes bigint;
  bytes_ integer;
begin
  if not app_line_break.valid_hash(record_class_answer.member_hash)
    or not app_line_break.valid_answer(key_, record_class_answer.answer, record_class_answer.moves, record_class_answer.steps) then
    return jsonb_build_object('ok', false, 'error', 'bad_input');
  end if;
  md5_ := md5(record_class_answer.answer::text);
  bytes_ := octet_length(record_class_answer.answer::text);
  perform app_line_break.lock_records();
  select x.id, c.user_id into mem, owner_
  from app_line_break.class_members x join app_line_break.classes c on c.id = x.class_id
  where c.code = record_class_answer.code and x.member_hash = record_class_answer.member_hash
  for update of x;
  if mem is null then
    return jsonb_build_object('ok', false, 'error', 'not_member');
  end if;
  if exists (select 1 from app_line_break.class_answers a where a.member_id = mem and a.level_key = key_ and a.answer_md5 = md5_) then
    return jsonb_build_object('ok', true, 'added', false);
  end if;
  if (select count(*) from app_line_break.class_answers a where a.member_id = mem and a.level_key = key_) >= 20 then
    return jsonb_build_object('ok', false, 'error', 'limit');
  end if;
  select count(*), coalesce(sum(a.answer_bytes), 0) into person_rows, person_bytes
  from app_line_break.class_answers a
    join app_line_break.class_members x on x.id = a.member_id
    join app_line_break.classes c on c.id = x.class_id
  where c.user_id = owner_;
  if (select count(*) from app_line_break.class_answers a where a.member_id = mem) >= 200
    or person_rows >= 30000
    or person_bytes + bytes_ > 5000000
    or app_line_break.counter('class_answers') >= 200000
    or app_line_break.counter('class_answers_bytes') + bytes_ > 100000000 then
    return jsonb_build_object('ok', false, 'error', 'full');
  end if;
  if app_line_break.counter('minute') >= 600 or app_line_break.counter('day') >= 100000
    or app_line_break.counter('day_bytes') + bytes_ > 20000000 then
    return jsonb_build_object('ok', false, 'error', 'busy');
  end if;
  insert into app_line_break.class_answers (member_id, level_key, answer, answer_md5, moves, steps)
  values (mem, key_, record_class_answer.answer, md5_, record_class_answer.moves, record_class_answer.steps);
  perform app_line_break.bump('minute');
  perform app_line_break.bump('day');
  perform app_line_break.bump('class_answers');
  perform app_line_break.add_count('class_answers_bytes', bytes_);
  perform app_line_break.add_count('day_bytes', bytes_);
  return jsonb_build_object('ok', true, 'added', true);
end $$;

-- A class's answers for everyone in it, grouped and unnamed: for a level key, level_answers' fields over each
-- member's earliest row; for a set key, set_answers' fields over each member's 3 newest rows, `player` a number that
-- is not the hash. No hash and no nickname.
create or replace function app_line_break.class_level_answers(code text, level_key text, max_entries integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  key_ text := class_level_answers.level_key;
  kind text := app_line_break.key_kind(class_level_answers.level_key);
  cls uuid;
  lim integer;
  result jsonb;
begin
  if kind is null then
    return jsonb_build_object('ok', false, 'error', 'bad_input');
  end if;
  select c.id into cls from app_line_break.classes c where c.code = class_level_answers.code;
  if cls is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if kind = 'level' then
    lim := least(greatest(coalesce(max_entries, 20000), 0), 20000);
    with firsts as (
      select distinct on (a.member_id) a.answer, a.answer_md5, a.answer_bytes, a.moves
      from app_line_break.class_answers a join app_line_break.class_members x on x.id = a.member_id
      where x.class_id = cls and a.level_key = key_
      order by a.member_id, a.created_at, a.answer_md5
    ), grouped as (
      select min(f.answer::text)::jsonb as answer, count(*) as cnt, f.answer_md5, min(f.answer_bytes) as bytes from firsts f group by f.answer_md5
    ), listed as (
      select r.* from (
        select g.*, sum(g.bytes) over (order by g.cnt desc, g.answer_md5 rows unbounded preceding) as run from grouped g
      ) r where r.run <= 5000000 order by r.cnt desc, r.answer_md5 limit lim
    )
    select jsonb_build_object('ok', true,
      'total', (select count(*) from firsts),
      'omitted', (select count(*) from firsts) - coalesce((select sum(l.cnt) from listed l), 0),
      'answers', coalesce((select jsonb_agg(jsonb_build_object('answer', l.answer, 'count', l.cnt) order by l.cnt desc, l.answer_md5) from listed l), '[]'::jsonb),
      'moves', coalesce((select jsonb_agg(jsonb_build_object('moves', m.moves, 'count', m.cnt) order by m.moves)
        from (select f.moves, count(*) as cnt from firsts f group by f.moves) m), '[]'::jsonb))
    into result;
  else
    lim := least(greatest(coalesce(max_entries, 5000), 0), 5000);
    with ranked as (
      select a.member_id, a.answer, a.steps, a.created_at, a.answer_md5, a.answer_bytes,
        row_number() over (partition by a.member_id order by a.created_at desc, a.answer_md5) as rn
      from app_line_break.class_answers a join app_line_break.class_members x on x.id = a.member_id
      where x.class_id = cls and a.level_key = key_
    ), kept as (
      select r.* from ranked r where r.rn <= 3
    ), players as (
      select k.member_id, row_number() over (order by max(k.created_at) desc, k.member_id) as player
      from kept k group by k.member_id
    ), listed as (
      select r.* from (
        select k.*, p.player, sum(k.answer_bytes) over (order by k.created_at desc, p.player, k.answer_md5 rows unbounded preceding) as run
        from kept k join players p on p.member_id = k.member_id
      ) r where r.run <= 5000000 order by r.created_at desc, r.player, r.answer_md5 limit lim
    )
    select jsonb_build_object('ok', true,
      'omitted', (select count(*) from kept) - (select count(*) from listed),
      'rows', coalesce((select jsonb_agg(jsonb_build_object('player', l.player, 'answer', l.answer, 'steps', l.steps)
        order by l.created_at desc, l.player, l.answer_md5) from listed l), '[]'::jsonb))
    into result;
  end if;
  return result;
end $$;

-- Leaves a class: the member and their class answers go (the answers by cascade, the class total by the trigger).
create or replace function app_line_break.leave_class(code text, member_hash text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  gone_ integer;
begin
  delete from app_line_break.class_members x
  using app_line_break.classes c
  where c.id = x.class_id and c.code = leave_class.code and x.member_hash = leave_class.member_hash;
  get diagnostics gone_ = row_count;
  if gone_ = 0 then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Functions for a signed-in person (authenticated only). Each acts on auth.uid()'s rows.
-- ---------------------------------------------------------------------------------------------------------------

create or replace function app_line_break.create_class(name text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  clean text := btrim(create_class.name, E' \t\r\n');
  id_ uuid;
  code_ text;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if clean is null or char_length(clean) not between 1 and 60 then
    return jsonb_build_object('ok', false, 'error', 'bad_name');
  end if;
  perform pg_advisory_xact_lock(hashtext('app_line_break.person'), hashtext(me::text));
  if (select count(*) from app_line_break.classes c where c.user_id = me) >= 20 then
    return jsonb_build_object('ok', false, 'error', 'limit');
  end if;
  code_ := app_line_break.new_class_code();
  insert into app_line_break.classes (user_id, code, name) values (me, code_, clean) returning id into id_;
  return jsonb_build_object('ok', true, 'id', id_, 'code', code_);
end $$;

create or replace function app_line_break.class_results(class_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c record;
begin
  select x.id, x.user_id, x.name into c from app_line_break.classes x where x.id = class_results.class_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if c.user_id is distinct from auth.uid() then
    return jsonb_build_object('ok', false, 'error', 'not_owner');
  end if;
  return jsonb_build_object('ok', true, 'name', c.name, 'members', app_line_break.members_json(c.id, true));
end $$;

create or replace function app_line_break.remove_member(member_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  owner_ uuid;
begin
  select c.user_id into owner_
  from app_line_break.class_members x join app_line_break.classes c on c.id = x.class_id
  where x.id = remove_member.member_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if owner_ is distinct from auth.uid() then
    return jsonb_build_object('ok', false, 'error', 'not_owner');
  end if;
  delete from app_line_break.class_members x where x.id = remove_member.member_id;
  return jsonb_build_object('ok', true);
end $$;

-- Records that the person used the app: a people row the first time, then last_seen at most once an hour.
create or replace function app_line_break.touch_person() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  insert into app_line_break.people as p (user_id) values (me)
  on conflict (user_id) do update set last_seen = now() where p.last_seen < now() - interval '1 hour';
  return jsonb_build_object('ok', true);
end $$;

create or replace function app_line_break.export_my_data() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  return jsonb_build_object('ok', true,
    'format', 'line-break-export-1',
    'person', (select jsonb_build_object('first_seen', p.first_seen, 'last_seen', p.last_seen) from app_line_break.people p where p.user_id = me),
    'progress', coalesce((select jsonb_agg(jsonb_build_object('level_id', g.level_id, 'level_key', g.level_key, 'answer', g.answer,
        'moves', g.moves, 'updated_at', g.updated_at) order by g.level_id) from app_line_break.progress g where g.user_id = me), '[]'::jsonb),
    'rule', (select jsonb_build_object('source', r.source, 'updated_at', r.updated_at) from app_line_break.rules r where r.user_id = me),
    'classes', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'code', c.code, 'created_at', c.created_at,
        'members', app_line_break.members_json(c.id, false)) order by c.created_at, c.id)
      from app_line_break.classes c where c.user_id = me), '[]'::jsonb));
end $$;

-- Deletes the person's progress, rule and classes (their members and class answers by cascade) and says how many of
-- each went. The people row stays (it goes with the account).
create or replace function app_line_break.delete_my_data() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  n_progress integer;
  n_rules integer;
  n_classes integer;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  delete from app_line_break.progress p where p.user_id = me;
  get diagnostics n_progress = row_count;
  delete from app_line_break.rules r where r.user_id = me;
  get diagnostics n_rules = row_count;
  delete from app_line_break.classes c where c.user_id = me;
  get diagnostics n_classes = row_count;
  return jsonb_build_object('ok', true, 'progress', n_progress, 'rules', n_rules, 'classes', n_classes);
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Admin functions: `authenticated` may execute them, and each refuses anyone not in platform.admins with not_admin.
-- ---------------------------------------------------------------------------------------------------------------

create or replace function app_line_break.admin_users() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app_line_break.is_admin() then
    return jsonb_build_object('ok', false, 'error', 'not_admin');
  end if;
  return jsonb_build_object('ok', true, 'users', coalesce((
    select jsonb_agg(jsonb_build_object('user_id', l.user_id, 'email', l.email, 'display_name', l.display_name,
      'first_seen', l.first_seen, 'last_seen', l.last_seen) order by l.first_seen desc, l.user_id)
    from (
      select p.user_id, u.email::text as email,
        coalesce(nullif(pr.display_name, ''), u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name') as display_name,
        p.first_seen, p.last_seen
      from app_line_break.people p
        join auth.users u on u.id = p.user_id
        left join platform.profiles pr on pr.id = p.user_id
      order by p.first_seen desc, p.user_id
      limit 2000
    ) l), '[]'::jsonb));
end $$;

-- The 200 level keys with the most rows, each with its rows and distinct hashes; then the number of other keys and
-- their rows; the rows of answers and class_answers in all, today's count (so that a flood is seen), and the numbers
-- of classes and members.
create or replace function app_line_break.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
begin
  if not app_line_break.is_admin() then
    return jsonb_build_object('ok', false, 'error', 'not_admin');
  end if;
  with per_key as (
    select a.level_key, count(*) as rows_, count(distinct a.player_hash) as players
    from app_line_break.answers a group by a.level_key
  ), top as (
    select k.* from per_key k order by k.rows_ desc, k.level_key limit 200
  )
  select jsonb_build_object('ok', true,
    'keys', coalesce((select jsonb_agg(jsonb_build_object('level_key', t.level_key, 'rows', t.rows_, 'players', t.players)
      order by t.rows_ desc, t.level_key) from top t), '[]'::jsonb),
    'other_keys', (select count(*) from per_key) - (select count(*) from top),
    'other_rows', coalesce((select sum(k.rows_) from per_key k), 0) - coalesce((select sum(t.rows_) from top t), 0),
    'total_rows', (select count(*) from app_line_break.answers),
    'class_rows', (select count(*) from app_line_break.class_answers),
    'today_rows', app_line_break.counter('day'),
    'classes', (select count(*) from app_line_break.classes),
    'members', (select count(*) from app_line_break.class_members))
  into result;
  return result;
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Grants. Revoke everything first (PostgreSQL grants execute on new functions to public), then give each role only
-- what section 5 lists.
-- ---------------------------------------------------------------------------------------------------------------

revoke all on schema app_line_break from public, anon, authenticated;
revoke all on all tables in schema app_line_break from public, anon, authenticated;
revoke all on all functions in schema app_line_break from public, anon, authenticated;
grant usage on schema app_line_break to anon, authenticated;

grant select, insert, update, delete on app_line_break.progress to authenticated;
grant select, insert, update, delete on app_line_break.rules to authenticated;
grant select, delete on app_line_break.classes to authenticated;
grant select on app_line_break.people to authenticated;

grant execute on function app_line_break.record_answer(text, text, jsonb, integer, bigint) to anon, authenticated;
grant execute on function app_line_break.level_answers(text, integer) to anon, authenticated;
grant execute on function app_line_break.set_answers(text, integer) to anon, authenticated;
grant execute on function app_line_break.class_info(text) to anon, authenticated;
grant execute on function app_line_break.join_class(text, text, integer, integer) to anon, authenticated;
grant execute on function app_line_break.record_class_answer(text, text, text, jsonb, integer, bigint) to anon, authenticated;
grant execute on function app_line_break.class_level_answers(text, text, integer) to anon, authenticated;
grant execute on function app_line_break.leave_class(text, text) to anon, authenticated;

grant execute on function app_line_break.create_class(text) to authenticated;
grant execute on function app_line_break.class_results(uuid) to authenticated;
grant execute on function app_line_break.remove_member(uuid) to authenticated;
grant execute on function app_line_break.touch_person() to authenticated;
grant execute on function app_line_break.export_my_data() to authenticated;
grant execute on function app_line_break.delete_my_data() to authenticated;
grant execute on function app_line_break.admin_users() to authenticated;
grant execute on function app_line_break.admin_stats() to authenticated;
