-- Term Puzzle Season: the first migration. It holds every table, trigger, grant and policy of SPEC section 5 and the
-- functions of milestones 1 and 2 (`0002_board_and_data.sql`, milestone 3, adds functions only). Applied by the
-- Deploy workflow (deploy/target.yml `supabase: true`) through `node platform/supabase-admin.mjs migrate
-- term-puzzle-season`, then the schema is exposed. It touches only app_term_puzzle_season, reads auth.uid() and
-- references auth.users and platform.admins. Written to run twice: an applied file never changes.
--
-- What decides what (SPEC section 5):
--   * row level security on every table, and grants by column: `groups.join_code`, `seasons.share_code` and
--     `season_puzzles.statement` are granted to no role for select; updates are granted only on the columns an
--     organiser may change (S2-1), so no row can be moved under another parent or owner;
--   * `pool` has no select policy and no select grant: only the security definer functions read a seed, a salt or a
--     hash; `assignments`, `attempts`, `solves`, `members` and `join_failures` are written only by functions;
--   * `anon` has nothing in this schema, and `execute` on a function is granted only where section 5 says.

create schema if not exists app_term_puzzle_season;
comment on schema app_term_puzzle_season is 'Term Puzzle Season: groups, seasons, per-player puzzle inputs, solves; dropping the schema retires the app.';

-- ---------------------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------------------

create table if not exists app_term_puzzle_season.groups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null constraint groups_name_check check (char_length(name) between 1 and 60 and name = btrim(name, E' \t\r\n')),
  join_code text not null constraint groups_join_code_key unique
    constraint groups_join_code_check check (join_code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$'),
  tz text not null constraint groups_tz_check check (char_length(tz) between 1 and 64 and tz ~ '^[A-Za-z0-9_+/-]+$'),
  max_players integer not null default 100 constraint groups_max_players_check check (max_players between 1 and 200),
  retention_days integer not null default 30 constraint groups_retention_days_check check (retention_days between 7 and 365),
  purged_at timestamptz,
  created_at timestamptz not null default now()
);
comment on table app_term_puzzle_season.groups is 'A group run by its organiser (user_id); players join with join_code, which no role may select.';
create index if not exists groups_user_idx on app_term_puzzle_season.groups (user_id);

create table if not exists app_term_puzzle_season.members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references app_term_puzzle_season.groups(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nickname text not null constraint members_nickname_check check (char_length(nickname) between 2 and 20 and nickname = btrim(nickname, E' \t\r\n')),
  age_confirmed_at timestamptz not null,
  joined_at timestamptz not null default now(),
  constraint members_group_user_key unique (group_id, user_id)
);
comment on table app_term_puzzle_season.members is 'A player in a group: a nickname, never an email; written only by join_group.';
create unique index if not exists members_group_nickname_key on app_term_puzzle_season.members (group_id, lower(nickname));
create index if not exists members_user_idx on app_term_puzzle_season.members (user_id);

create table if not exists app_term_puzzle_season.seasons (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references app_term_puzzle_season.groups(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null constraint seasons_name_check check (char_length(name) between 1 and 60 and name = btrim(name, E' \t\r\n')),
  cadence text not null default 'daily' constraint seasons_cadence_check check (cadence in ('daily', 'weekly')),
  ai_policy text constraint seasons_ai_policy_check check (ai_policy in ('allowed', 'with_credit', 'not_allowed')),
  ai_note text constraint seasons_ai_note_check check (char_length(ai_note) <= 300),
  show_times boolean not null default false,
  share_code text constraint seasons_share_code_key unique constraint seasons_share_code_check check (share_code ~ '^[0-9a-f]{20}$'),
  created_at timestamptz not null default now()
);
comment on table app_term_puzzle_season.seasons is 'A season of a group; at most 5 a group (trigger). share_code is granted to no role.';
create index if not exists seasons_group_idx on app_term_puzzle_season.seasons (group_id);

create table if not exists app_term_puzzle_season.season_puzzles (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references app_term_puzzle_season.seasons(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  position integer not null constraint season_puzzles_position_check check (position between 1 and 30),
  kind text not null constraint season_puzzles_kind_check check (kind in ('library', 'upload')),
  puzzle_key text constraint season_puzzles_puzzle_key_check check (puzzle_key ~ '^[a-z0-9-]{1,40}$'),
  title text not null constraint season_puzzles_title_check check (char_length(title) between 1 and 80 and title = btrim(title, E' \t\r\n')),
  statement text constraint season_puzzles_statement_check check (char_length(statement) <= 4000),
  stages integer not null default 2 constraint season_puzzles_stages_check check (stages in (1, 2)),
  open_at timestamptz not null,
  close_at timestamptz not null,
  constraint season_puzzles_times_check check (close_at > open_at),
  -- A library puzzle names its generator and has no stored statement; an upload has a statement and no key.
  constraint season_puzzles_kind_fields_check check (
    (kind = 'library' and puzzle_key is not null and statement is null) or (kind = 'upload' and puzzle_key is null)
  ),
  -- Deferrable to the end of each statement, so one statement can swap two positions (D-6).
  constraint season_puzzles_position_key unique (season_id, position) deferrable initially immediate,
  constraint season_puzzles_puzzle_key_key unique (season_id, puzzle_key)
);
comment on table app_term_puzzle_season.season_puzzles is 'A puzzle of a season with its window; statement (uploads) is granted to no role and read through puzzle_statement.';

create table if not exists app_term_puzzle_season.pool (
  id uuid primary key default gen_random_uuid(),
  season_puzzle_id uuid not null references app_term_puzzle_season.season_puzzles(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  idx integer not null constraint pool_idx_check check (idx between 0 and 9999),
  seed bigint constraint pool_seed_check check (seed between 1 and 2147483647),
  input_text text constraint pool_input_text_check check (octet_length(input_text) <= 20480),
  salt text not null constraint pool_salt_check check (salt ~ '^[0-9a-f]{32}$'),
  hash1 text not null constraint pool_hash1_check check (hash1 ~ '^[0-9a-f]{64}$'),
  hash2 text constraint pool_hash2_check check (hash2 ~ '^[0-9a-f]{64}$'),
  input_hash text constraint pool_input_hash_check check (input_hash ~ '^[0-9a-f]{64}$'),
  constraint pool_seed_or_text_check check ((seed is null) <> (input_text is null)),
  -- An upload's input_hash is the sha256 of its text, so the unique key below really refuses the same input twice.
  constraint pool_input_hash_matches_check check (
    (input_text is null and input_hash is null)
    or (input_text is not null and input_hash = encode(sha256(convert_to(input_text, 'UTF8')), 'hex'))
  ),
  constraint pool_idx_key unique (season_puzzle_id, idx),
  constraint pool_seed_key unique (season_puzzle_id, seed),
  constraint pool_input_hash_key unique (season_puzzle_id, input_hash)
);
comment on table app_term_puzzle_season.pool is 'The inputs a season puzzle can hand out, with salted answer hashes; no role may select it.';

create table if not exists app_term_puzzle_season.assignments (
  id uuid primary key default gen_random_uuid(),
  season_puzzle_id uuid not null references app_term_puzzle_season.season_puzzles(id) on delete cascade,
  member_id uuid not null references app_term_puzzle_season.members(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  pool_id uuid not null constraint assignments_pool_key unique references app_term_puzzle_season.pool(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint assignments_member_puzzle_key unique (season_puzzle_id, member_id)
);
comment on table app_term_puzzle_season.assignments is 'Which pool row a member holds for a season puzzle; written only by assign_input.';
create index if not exists assignments_member_idx on app_term_puzzle_season.assignments (member_id);
create index if not exists assignments_user_idx on app_term_puzzle_season.assignments (user_id);

create table if not exists app_term_puzzle_season.attempts (
  id uuid primary key default gen_random_uuid(),
  season_puzzle_id uuid not null references app_term_puzzle_season.season_puzzles(id) on delete cascade,
  member_id uuid not null references app_term_puzzle_season.members(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  stage integer not null constraint attempts_stage_check check (stage in (1, 2)),
  at timestamptz not null default now()
);
comment on table app_term_puzzle_season.attempts is 'Wrong answers only, for the limit of 5 in 10 minutes; written only by record_answer.';
create index if not exists attempts_member_puzzle_at_idx on app_term_puzzle_season.attempts (member_id, season_puzzle_id, at);
create index if not exists attempts_user_idx on app_term_puzzle_season.attempts (user_id);

create table if not exists app_term_puzzle_season.solves (
  id uuid primary key default gen_random_uuid(),
  season_puzzle_id uuid not null references app_term_puzzle_season.season_puzzles(id) on delete cascade,
  member_id uuid not null references app_term_puzzle_season.members(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  stage integer not null constraint solves_stage_check check (stage in (1, 2)),
  solved_at timestamptz not null default now(),
  constraint solves_member_puzzle_stage_key unique (member_id, season_puzzle_id, stage)
);
comment on table app_term_puzzle_season.solves is 'One row per stage solved; written only by record_answer.';
create index if not exists solves_puzzle_idx on app_term_puzzle_season.solves (season_puzzle_id);
create index if not exists solves_user_idx on app_term_puzzle_season.solves (user_id);

create table if not exists app_term_puzzle_season.join_failures (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  at timestamptz not null default now()
);
comment on table app_term_puzzle_season.join_failures is 'Unknown join codes, for the limit of 10 in 10 minutes; read and written only by join_group.';
create index if not exists join_failures_user_at_idx on app_term_puzzle_season.join_failures (user_id, at);

create table if not exists app_term_puzzle_season.visits (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now()
);
comment on table app_term_puzzle_season.visits is 'When each person first and last used the app; written only by touch_visit.';

alter table app_term_puzzle_season.groups enable row level security;
alter table app_term_puzzle_season.members enable row level security;
alter table app_term_puzzle_season.seasons enable row level security;
alter table app_term_puzzle_season.season_puzzles enable row level security;
alter table app_term_puzzle_season.pool enable row level security;
alter table app_term_puzzle_season.assignments enable row level security;
alter table app_term_puzzle_season.attempts enable row level security;
alter table app_term_puzzle_season.solves enable row level security;
alter table app_term_puzzle_season.join_failures enable row level security;
alter table app_term_puzzle_season.visits enable row level security;

-- ---------------------------------------------------------------------------------------------------------------
-- Triggers: the limits per parent and the identity of a season puzzle that has inputs. Each counts under an
-- advisory lock on the parent, so two inserts at once cannot both pass the last free place.
-- ---------------------------------------------------------------------------------------------------------------

create or replace function app_term_puzzle_season.tg_seasons_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tps-seasons:' || new.group_id::text, 0));
  if (select count(*) from app_term_puzzle_season.seasons s where s.group_id = new.group_id) >= 5 then
    raise exception 'too_many_seasons' using errcode = '23514', detail = 'A group can have 5 seasons.';
  end if;
  return new;
end $$;
drop trigger if exists seasons_limit on app_term_puzzle_season.seasons;
create trigger seasons_limit before insert on app_term_puzzle_season.seasons
  for each row execute function app_term_puzzle_season.tg_seasons_limit();

create or replace function app_term_puzzle_season.tg_season_puzzles_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tps-puzzles:' || new.season_id::text, 0));
  if (select count(*) from app_term_puzzle_season.season_puzzles p where p.season_id = new.season_id) >= 30 then
    raise exception 'too_many_puzzles' using errcode = '23514', detail = 'A season can have 30 puzzles.';
  end if;
  return new;
end $$;
drop trigger if exists season_puzzles_limit on app_term_puzzle_season.season_puzzles;
create trigger season_puzzles_limit before insert on app_term_puzzle_season.season_puzzles
  for each row execute function app_term_puzzle_season.tg_season_puzzles_limit();

create or replace function app_term_puzzle_season.tg_season_puzzles_identity() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (new.kind, new.puzzle_key, new.stages) is distinct from (old.kind, old.puzzle_key, old.stages)
     and exists (select 1 from app_term_puzzle_season.pool p where p.season_puzzle_id = old.id) then
    raise exception 'puzzle_in_use' using errcode = '23514', detail = 'This puzzle already has inputs; remove them before changing it.';
  end if;
  return new;
end $$;
drop trigger if exists season_puzzles_identity on app_term_puzzle_season.season_puzzles;
create trigger season_puzzles_identity before update on app_term_puzzle_season.season_puzzles
  for each row execute function app_term_puzzle_season.tg_season_puzzles_identity();

create or replace function app_term_puzzle_season.tg_pool_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tps-pool:' || new.season_puzzle_id::text, 0));
  if (select count(*) from app_term_puzzle_season.pool p where p.season_puzzle_id = new.season_puzzle_id) >= 500 then
    raise exception 'too_many_inputs' using errcode = '23514', detail = 'A puzzle can have 500 inputs.';
  end if;
  return new;
end $$;
drop trigger if exists pool_limit on app_term_puzzle_season.pool;
create trigger pool_limit before insert on app_term_puzzle_season.pool
  for each row execute function app_term_puzzle_season.tg_pool_limit();

-- ---------------------------------------------------------------------------------------------------------------
-- Functions (SPEC section 5): all security definer with an empty search_path. Refusals come back as
-- { ok: false, code, ... }, never as an exception.
-- ---------------------------------------------------------------------------------------------------------------

create or replace function app_term_puzzle_season.is_member(group_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from app_term_puzzle_season.members m
    where m.group_id = is_member.group_id and m.user_id = auth.uid()
  )
$$;

create or replace function app_term_puzzle_season.normalise_answer(answer text) returns text
language plpgsql immutable security definer set search_path = '' as $$
declare
  s text := coalesce(answer, '');
  m text[];
  digits text;
begin
  -- White space is exactly space, tab, carriage return and line feed (SPEC section 4, "Normalise"; src/core/normalise.ts).
  s := pg_catalog.regexp_replace(s, '^[ \t\r\n]+|[ \t\r\n]+$', '', 'g');
  s := pg_catalog.regexp_replace(s, '[ \t\r\n]+', ' ', 'g');
  s := pg_catalog.translate(s, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz');
  m := pg_catalog.regexp_match(s, '^([+-]?)([0-9]+)$');
  if m is null then
    return s;
  end if;
  digits := pg_catalog.ltrim(m[2], '0');
  if digits = '' then
    digits := '0';
  end if;
  if m[1] = '-' and digits <> '0' then
    return '-' || digits;
  end if;
  return digits;
end $$;

create or replace function app_term_puzzle_season.touch_visit() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    return jsonb_build_object('ok', false, 'code', 'not_allowed');
  end if;
  insert into app_term_puzzle_season.visits as v (user_id, first_seen, last_seen)
  values (uid, now(), now())
  on conflict (user_id) do update set last_seen = now()
  where v.last_seen < now() - interval '1 hour';
  return jsonb_build_object('ok', true);
end $$;

-- A join code: 8 characters from ABCDEFGHJKMNPQRSTUVWXYZ23456789, the randomness from gen_random_uuid() (122 random
-- bits a draw). Bytes 6 and 8 carry the version and variant, so only the other 14 are used, and a byte of 248 or more
-- is drawn again so that every character is equally likely (248 = 8 x 31).
create or replace function app_term_puzzle_season.new_code() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  out text := '';
  b bytea;
  v integer;
begin
  while pg_catalog.char_length(out) < 8 loop
    b := pg_catalog.uuid_send(gen_random_uuid());
    for i in 0..15 loop
      continue when i in (6, 8);
      v := pg_catalog.get_byte(b, i);
      continue when v >= 248;
      out := out || pg_catalog.substr(alphabet, (v % 31) + 1, 1);
      exit when pg_catalog.char_length(out) = 8;
    end loop;
  end loop;
  return out;
end $$;

create or replace function app_term_puzzle_season.create_group(name text, tz text, organiser_confirmed boolean) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  clean_name text := pg_catalog.regexp_replace(coalesce(create_group.name, ''), '^[ \t\r\n]+|[ \t\r\n]+$', '', 'g');
  gid uuid;
  sid uuid;
  spid uuid;
  code text;
  tries integer := 0;
begin
  if uid is null then
    return jsonb_build_object('ok', false, 'code', 'not_allowed');
  end if;
  if coalesce(create_group.organiser_confirmed, false) is not true then
    return jsonb_build_object('ok', false, 'code', 'age_not_confirmed');
  end if;
  if pg_catalog.char_length(clean_name) < 1 or pg_catalog.char_length(clean_name) > 60 then
    return jsonb_build_object('ok', false, 'code', 'bad_name');
  end if;
  if create_group.tz is null or pg_catalog.char_length(create_group.tz) > 64 or create_group.tz !~ '^[A-Za-z0-9_+/-]+$' then
    return jsonb_build_object('ok', false, 'code', 'bad_zone');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tps-groups-of:' || uid::text, 0));
  if (select count(*) from app_term_puzzle_season.groups g where g.user_id = uid) >= 10 then
    return jsonb_build_object('ok', false, 'code', 'too_many_groups');
  end if;
  loop
    code := app_term_puzzle_season.new_code();
    begin
      insert into app_term_puzzle_season.groups (user_id, name, join_code, tz)
      values (uid, clean_name, code, create_group.tz)
      returning id into gid;
      exit;
    exception when unique_violation then
      tries := tries + 1;
      if tries >= 20 then
        raise;
      end if;
    end;
  end loop;
  insert into app_term_puzzle_season.seasons (group_id, user_id, name, cadence)
  values (gid, uid, 'Warm-up', 'daily')
  returning id into sid;
  insert into app_term_puzzle_season.season_puzzles (season_id, user_id, position, kind, puzzle_key, title, stages, open_at, close_at)
  values (sid, uid, 1, 'library', 'p01', 'Lantern Row', 2, now(), now() + interval '14 days')
  returning id into spid;
  return jsonb_build_object('ok', true, 'group_id', gid, 'season_id', sid, 'season_puzzle_id', spid, 'join_code', code);
end $$;

create or replace function app_term_puzzle_season.join_code_of(group_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  code text;
begin
  select g.join_code into code from app_term_puzzle_season.groups g
  where g.id = join_code_of.group_id and g.user_id = auth.uid();
  if code is null then
    return jsonb_build_object('ok', false, 'code', 'not_allowed');
  end if;
  return jsonb_build_object('ok', true, 'join_code', code);
end $$;

create or replace function app_term_puzzle_season.join_group(code text, nickname text, age_ok boolean) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  clean_code text := pg_catalog.upper(pg_catalog.regexp_replace(coalesce(join_group.code, ''), '[[:space:]-]+', '', 'g'));
  nick text := pg_catalog.regexp_replace(coalesce(join_group.nickname, ''), '^[ \t\r\n]+|[ \t\r\n]+$', '', 'g');
  failures timestamptz[];
  g app_term_puzzle_season.groups;
  mem app_term_puzzle_season.members;
  policies jsonb;
begin
  if uid is null then
    return jsonb_build_object('ok', false, 'code', 'not_allowed');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tps-joins-of:' || uid::text, 0));
  -- An unknown code is kept only as long as the limit needs it (10 minutes; review R1.1-7).
  delete from app_term_puzzle_season.join_failures j where j.user_id = uid and j.at <= now() - interval '10 minutes';
  select pg_catalog.array_agg(f.at order by f.at) into failures from (
    select j.at from app_term_puzzle_season.join_failures j
    where j.user_id = uid and j.at > now() - interval '10 minutes'
    order by j.at desc limit 10
  ) f;
  if coalesce(pg_catalog.cardinality(failures), 0) >= 10 then
    return jsonb_build_object('ok', false, 'code', 'wait', 'retry_at', failures[1] + interval '10 minutes');
  end if;
  if pg_catalog.char_length(clean_code) <> 8 then
    g := null;
  else
    select * into g from app_term_puzzle_season.groups x where x.join_code = clean_code;
  end if;
  if g.id is null then
    insert into app_term_puzzle_season.join_failures (user_id, at) values (uid, now());
    return jsonb_build_object('ok', false, 'code', 'no_such_group');
  end if;
  select coalesce(pg_catalog.jsonb_agg(jsonb_build_object('season_id', s.id, 'name', s.name, 'ai_policy', s.ai_policy, 'ai_note', s.ai_note) order by s.created_at desc), '[]'::jsonb)
    into policies from app_term_puzzle_season.seasons s where s.group_id = g.id;
  select * into mem from app_term_puzzle_season.members m where m.group_id = g.id and m.user_id = uid;
  if mem.id is not null then
    return jsonb_build_object('ok', true, 'group_id', g.id, 'group_name', g.name, 'member_id', mem.id,
      'nickname', mem.nickname, 'seasons', policies, 'already', true);
  end if;
  if coalesce(join_group.age_ok, false) is not true then
    return jsonb_build_object('ok', false, 'code', 'age_not_confirmed');
  end if;
  -- Letters of any script, digits, space, _ - . and never a first combining mark (D-9, D-23; src/core/nickname.ts
  -- reads it the same way).
  if pg_catalog.char_length(nick) < 2 or pg_catalog.char_length(nick) > 20
     or nick ~ '[^A-Za-z0-9 _.\u0080-\U0010FFFF-]'
     or nick ~ '[\u0080-\u00BF\u00D7\u00F7\u034F\u061C\u115F-\u1160\u2000-\u206F\u20A0-\u2BFF\u2E00-\u2E7F\u3000-\u303F\u3164\uE000-\uF8FF\uFE00-\uFE1F\uFE30-\uFE6F\uFEFF\uFF00-\uFF0F\uFF1A-\uFF20\uFF3B-\uFF40\uFF5B-\uFF65\uFFA0\uFFF0-\uFFFF\U0001F000-\U0001FBFF\U000E0000-\U0010FFFF]'
     or nick ~ '^[\u0300-\u036F]' then
    return jsonb_build_object('ok', false, 'code', 'bad_nickname');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tps-members-of:' || g.id::text, 0));
  if exists (select 1 from app_term_puzzle_season.members m where m.group_id = g.id and pg_catalog.lower(m.nickname) = pg_catalog.lower(nick)) then
    return jsonb_build_object('ok', false, 'code', 'nickname_taken');
  end if;
  if (select count(*) from app_term_puzzle_season.members m where m.user_id = uid) >= 20 then
    return jsonb_build_object('ok', false, 'code', 'too_many_groups');
  end if;
  if (select count(*) from app_term_puzzle_season.members m where m.group_id = g.id) >= g.max_players then
    return jsonb_build_object('ok', false, 'code', 'group_full');
  end if;
  insert into app_term_puzzle_season.members (group_id, user_id, nickname, age_confirmed_at)
  values (g.id, uid, nick, now())
  returning * into mem;
  return jsonb_build_object('ok', true, 'group_id', g.id, 'group_name', g.name, 'member_id', mem.id,
    'nickname', mem.nickname, 'seasons', policies, 'already', false);
end $$;

create or replace function app_term_puzzle_season.assign_input(season_puzzle_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  sp app_term_puzzle_season.season_puzzles;
  gid uuid;
  mid uuid;
  row_ app_term_puzzle_season.pool;
begin
  select * into sp from app_term_puzzle_season.season_puzzles x where x.id = assign_input.season_puzzle_id;
  if sp.id is not null then
    select s.group_id into gid from app_term_puzzle_season.seasons s where s.id = sp.season_id;
    select m.id into mid from app_term_puzzle_season.members m where m.group_id = gid and m.user_id = uid;
  end if;
  if uid is null or mid is null then
    return jsonb_build_object('ok', false, 'code', 'not_member');
  end if;
  if now() < sp.open_at then
    return jsonb_build_object('ok', false, 'code', 'not_open', 'open_at', sp.open_at);
  end if;
  select p.* into row_ from app_term_puzzle_season.assignments a join app_term_puzzle_season.pool p on p.id = a.pool_id
  where a.season_puzzle_id = sp.id and a.member_id = mid;
  if row_.id is null then
    if now() >= sp.close_at then
      return jsonb_build_object('ok', false, 'code', 'closed');
    end if;
    -- One claim at a time per season puzzle: the next statement's snapshot sees every claim committed before it.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tps-pool:' || sp.id::text, 0));
    select p.* into row_ from app_term_puzzle_season.assignments a join app_term_puzzle_season.pool p on p.id = a.pool_id
    where a.season_puzzle_id = sp.id and a.member_id = mid;
    if row_.id is null then
      select p.* into row_ from app_term_puzzle_season.pool p
      where p.season_puzzle_id = sp.id
        and not exists (select 1 from app_term_puzzle_season.assignments a where a.pool_id = p.id)
      order by p.idx limit 1;
      if row_.id is null then
        return jsonb_build_object('ok', false, 'code', 'no_input_left');
      end if;
      insert into app_term_puzzle_season.assignments (season_puzzle_id, member_id, user_id, pool_id)
      values (sp.id, mid, uid, row_.id);
    end if;
  end if;
  if row_.seed is not null then
    return jsonb_build_object('ok', true, 'kind', 'seed', 'puzzle_key', sp.puzzle_key, 'seed', row_.seed);
  end if;
  return jsonb_build_object('ok', true, 'kind', 'text', 'input', row_.input_text);
end $$;

create or replace function app_term_puzzle_season.record_answer(season_puzzle_id uuid, stage integer, answer text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  sp app_term_puzzle_season.season_puzzles;
  gid uuid;
  mid uuid;
  row_ app_term_puzzle_season.pool;
  wrong timestamptz[];
  expected text;
  given text;
begin
  select * into sp from app_term_puzzle_season.season_puzzles x where x.id = record_answer.season_puzzle_id;
  if sp.id is not null then
    select s.group_id into gid from app_term_puzzle_season.seasons s where s.id = sp.season_id;
    select m.id into mid from app_term_puzzle_season.members m where m.group_id = gid and m.user_id = uid;
  end if;
  if uid is null or mid is null then
    return jsonb_build_object('ok', false, 'code', 'not_member');
  end if;
  if record_answer.stage is null or record_answer.stage < 1 or record_answer.stage > sp.stages then
    return jsonb_build_object('ok', false, 'code', 'bad_stage');
  end if;
  if now() < sp.open_at then
    return jsonb_build_object('ok', false, 'code', 'not_open', 'open_at', sp.open_at);
  end if;
  if now() >= sp.close_at then
    return jsonb_build_object('ok', false, 'code', 'closed');
  end if;
  select p.* into row_ from app_term_puzzle_season.assignments a join app_term_puzzle_season.pool p on p.id = a.pool_id
  where a.season_puzzle_id = sp.id and a.member_id = mid;
  if row_.id is null then
    return jsonb_build_object('ok', false, 'code', 'no_input');
  end if;
  -- One answer at a time per member and puzzle, so the count of wrong answers below cannot be raced past.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tps-answers:' || mid::text || ':' || sp.id::text, 0));
  if exists (select 1 from app_term_puzzle_season.solves v where v.member_id = mid and v.season_puzzle_id = sp.id and v.stage = record_answer.stage) then
    return jsonb_build_object('ok', false, 'code', 'already_solved');
  end if;
  if record_answer.stage = 2 and not exists (select 1 from app_term_puzzle_season.solves v where v.member_id = mid and v.season_puzzle_id = sp.id and v.stage = 1) then
    return jsonb_build_object('ok', false, 'code', 'stage1_first');
  end if;
  select pg_catalog.array_agg(w.at order by w.at) into wrong from (
    select t.at from app_term_puzzle_season.attempts t
    where t.member_id = mid and t.season_puzzle_id = sp.id and t.at > now() - interval '10 minutes'
    order by t.at desc limit 5
  ) w;
  if coalesce(pg_catalog.cardinality(wrong), 0) >= 5 then
    return jsonb_build_object('ok', false, 'code', 'wait', 'retry_at', wrong[1] + interval '10 minutes');
  end if;
  expected := case when record_answer.stage = 1 then row_.hash1 else row_.hash2 end;
  -- An answer is at most 1,000 characters (src/core/limits.json answerMaxChars); a longer one is wrong unread.
  if record_answer.answer is not null and pg_catalog.char_length(record_answer.answer) <= 1000 then
    given := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
      row_.salt || '|' || record_answer.stage::text || '|' || app_term_puzzle_season.normalise_answer(record_answer.answer), 'UTF8')), 'hex');
  end if;
  if expected is not null and given = expected then
    insert into app_term_puzzle_season.solves (season_puzzle_id, member_id, user_id, stage, solved_at)
    values (sp.id, mid, uid, record_answer.stage, now());
    return jsonb_build_object('ok', true, 'correct', true, 'stage', record_answer.stage);
  end if;
  insert into app_term_puzzle_season.attempts (season_puzzle_id, member_id, user_id, stage, at)
  values (sp.id, mid, uid, record_answer.stage, now());
  return jsonb_build_object('ok', true, 'correct', false);
end $$;

create or replace function app_term_puzzle_season.group_progress(group_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  players jsonb;
begin
  if uid is null or not exists (
    select 1 from app_term_puzzle_season.groups g
    where g.id = group_progress.group_id
      and (g.user_id = uid or exists (select 1 from app_term_puzzle_season.members m where m.group_id = g.id and m.user_id = uid))
  ) then
    return jsonb_build_object('ok', false, 'code', 'not_member');
  end if;
  select coalesce(pg_catalog.jsonb_agg(jsonb_build_object('member_id', x.id, 'nickname', x.nickname, 'stages_solved', x.n)
    order by pg_catalog.lower(x.nickname), x.nickname), '[]'::jsonb)
  into players from (
    select m.id, m.nickname, (select count(*) from app_term_puzzle_season.solves v where v.member_id = m.id)::integer as n
    from app_term_puzzle_season.members m where m.group_id = group_progress.group_id
  ) x;
  return jsonb_build_object('ok', true, 'players', players);
end $$;

create or replace function app_term_puzzle_season.puzzle_statement(season_puzzle_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  sp app_term_puzzle_season.season_puzzles;
  g app_term_puzzle_season.groups;
begin
  select * into sp from app_term_puzzle_season.season_puzzles x where x.id = puzzle_statement.season_puzzle_id;
  if sp.id is not null then
    select gg.* into g from app_term_puzzle_season.seasons s join app_term_puzzle_season.groups gg on gg.id = s.group_id where s.id = sp.season_id;
  end if;
  if uid is null or g.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_member');
  end if;
  if g.user_id = uid then
    return jsonb_build_object('ok', true, 'statement', sp.statement);
  end if;
  if not exists (select 1 from app_term_puzzle_season.members m where m.group_id = g.id and m.user_id = uid) then
    return jsonb_build_object('ok', false, 'code', 'not_member');
  end if;
  if now() < sp.open_at then
    return jsonb_build_object('ok', false, 'code', 'not_open', 'open_at', sp.open_at);
  end if;
  return jsonb_build_object('ok', true, 'statement', sp.statement);
end $$;

create or replace function app_term_puzzle_season.pool_status(season_puzzle_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  owner_ uuid;
begin
  select g.user_id into owner_ from app_term_puzzle_season.season_puzzles sp
    join app_term_puzzle_season.seasons s on s.id = sp.season_id
    join app_term_puzzle_season.groups g on g.id = s.group_id
  where sp.id = pool_status.season_puzzle_id;
  if owner_ is null or owner_ is distinct from auth.uid() then
    return jsonb_build_object('ok', false, 'code', 'not_allowed');
  end if;
  return jsonb_build_object('ok', true,
    'total', (select count(*) from app_term_puzzle_season.pool p where p.season_puzzle_id = pool_status.season_puzzle_id),
    'claimed', (select count(*) from app_term_puzzle_season.assignments a where a.season_puzzle_id = pool_status.season_puzzle_id));
end $$;

create or replace function app_term_puzzle_season.reset_pool(season_puzzle_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  owner_ uuid;
  n integer;
begin
  select g.user_id into owner_ from app_term_puzzle_season.season_puzzles sp
    join app_term_puzzle_season.seasons s on s.id = sp.season_id
    join app_term_puzzle_season.groups g on g.id = s.group_id
  where sp.id = reset_pool.season_puzzle_id;
  if owner_ is null or owner_ is distinct from auth.uid() then
    return jsonb_build_object('ok', false, 'code', 'not_allowed');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tps-pool:' || reset_pool.season_puzzle_id::text, 0));
  if exists (select 1 from app_term_puzzle_season.assignments a where a.season_puzzle_id = reset_pool.season_puzzle_id) then
    return jsonb_build_object('ok', false, 'code', 'already_claimed');
  end if;
  delete from app_term_puzzle_season.pool p where p.season_puzzle_id = reset_pool.season_puzzle_id;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'deleted', n);
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Row level security policies (SPEC section 5, "Row level security, in words"). Every insert and update policy
-- checks the row's owner and the owner of its parent.
-- ---------------------------------------------------------------------------------------------------------------

drop policy if exists groups_select on app_term_puzzle_season.groups;
create policy groups_select on app_term_puzzle_season.groups for select to authenticated
  using (user_id = auth.uid() or app_term_puzzle_season.is_member(id));
drop policy if exists groups_update on app_term_puzzle_season.groups;
create policy groups_update on app_term_puzzle_season.groups for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists members_select on app_term_puzzle_season.members;
create policy members_select on app_term_puzzle_season.members for select to authenticated
  using (user_id = auth.uid());

drop policy if exists seasons_select on app_term_puzzle_season.seasons;
create policy seasons_select on app_term_puzzle_season.seasons for select to authenticated
  using (
    exists (select 1 from app_term_puzzle_season.groups g where g.id = group_id and g.user_id = auth.uid())
    or app_term_puzzle_season.is_member(group_id)
  );
drop policy if exists seasons_insert on app_term_puzzle_season.seasons;
create policy seasons_insert on app_term_puzzle_season.seasons for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from app_term_puzzle_season.groups g where g.id = group_id and g.user_id = auth.uid()));
drop policy if exists seasons_update on app_term_puzzle_season.seasons;
create policy seasons_update on app_term_puzzle_season.seasons for update to authenticated
  using (user_id = auth.uid() and exists (select 1 from app_term_puzzle_season.groups g where g.id = group_id and g.user_id = auth.uid()))
  with check (user_id = auth.uid() and exists (select 1 from app_term_puzzle_season.groups g where g.id = group_id and g.user_id = auth.uid()));
drop policy if exists seasons_delete on app_term_puzzle_season.seasons;
create policy seasons_delete on app_term_puzzle_season.seasons for delete to authenticated
  using (user_id = auth.uid() and exists (select 1 from app_term_puzzle_season.groups g where g.id = group_id and g.user_id = auth.uid()));

drop policy if exists season_puzzles_select on app_term_puzzle_season.season_puzzles;
create policy season_puzzles_select on app_term_puzzle_season.season_puzzles for select to authenticated
  using (exists (
    select 1 from app_term_puzzle_season.seasons s join app_term_puzzle_season.groups g on g.id = s.group_id
    where s.id = season_id and (g.user_id = auth.uid() or app_term_puzzle_season.is_member(g.id))
  ));
drop policy if exists season_puzzles_insert on app_term_puzzle_season.season_puzzles;
create policy season_puzzles_insert on app_term_puzzle_season.season_puzzles for insert to authenticated
  with check (user_id = auth.uid() and exists (
    select 1 from app_term_puzzle_season.seasons s join app_term_puzzle_season.groups g on g.id = s.group_id
    where s.id = season_id and g.user_id = auth.uid()
  ));
drop policy if exists season_puzzles_update on app_term_puzzle_season.season_puzzles;
create policy season_puzzles_update on app_term_puzzle_season.season_puzzles for update to authenticated
  using (user_id = auth.uid() and exists (
    select 1 from app_term_puzzle_season.seasons s join app_term_puzzle_season.groups g on g.id = s.group_id
    where s.id = season_id and g.user_id = auth.uid()
  ))
  with check (user_id = auth.uid() and exists (
    select 1 from app_term_puzzle_season.seasons s join app_term_puzzle_season.groups g on g.id = s.group_id
    where s.id = season_id and g.user_id = auth.uid()
  ));
drop policy if exists season_puzzles_delete on app_term_puzzle_season.season_puzzles;
create policy season_puzzles_delete on app_term_puzzle_season.season_puzzles for delete to authenticated
  using (user_id = auth.uid() and exists (
    select 1 from app_term_puzzle_season.seasons s join app_term_puzzle_season.groups g on g.id = s.group_id
    where s.id = season_id and g.user_id = auth.uid()
  ));

drop policy if exists pool_insert on app_term_puzzle_season.pool;
create policy pool_insert on app_term_puzzle_season.pool for insert to authenticated
  with check (user_id = auth.uid() and exists (
    select 1 from app_term_puzzle_season.season_puzzles sp
      join app_term_puzzle_season.seasons s on s.id = sp.season_id
      join app_term_puzzle_season.groups g on g.id = s.group_id
    where sp.id = season_puzzle_id and g.user_id = auth.uid()
  ));

drop policy if exists assignments_select on app_term_puzzle_season.assignments;
create policy assignments_select on app_term_puzzle_season.assignments for select to authenticated using (user_id = auth.uid());
drop policy if exists attempts_select on app_term_puzzle_season.attempts;
create policy attempts_select on app_term_puzzle_season.attempts for select to authenticated using (user_id = auth.uid());
drop policy if exists solves_select on app_term_puzzle_season.solves;
create policy solves_select on app_term_puzzle_season.solves for select to authenticated using (user_id = auth.uid());
drop policy if exists visits_select on app_term_puzzle_season.visits;
create policy visits_select on app_term_puzzle_season.visits for select to authenticated using (user_id = auth.uid());

-- ---------------------------------------------------------------------------------------------------------------
-- Grants. Everything is revoked first (the shared project may have default privileges), then only what section 5's
-- "Who reads" and "Who writes" columns name is granted, column by column where a column is secret or fixed.
-- ---------------------------------------------------------------------------------------------------------------

revoke all on schema app_term_puzzle_season from public, anon;
revoke all on all tables in schema app_term_puzzle_season from public, anon, authenticated;
revoke all on all functions in schema app_term_puzzle_season from public, anon, authenticated;
grant usage on schema app_term_puzzle_season to authenticated;

grant select (id, user_id, name, tz, max_players, retention_days, purged_at, created_at) on app_term_puzzle_season.groups to authenticated;
grant update (name, tz, max_players, retention_days) on app_term_puzzle_season.groups to authenticated;

grant select on app_term_puzzle_season.members to authenticated;

grant select (id, group_id, user_id, name, cadence, ai_policy, ai_note, show_times, created_at) on app_term_puzzle_season.seasons to authenticated;
grant insert (group_id, name, cadence, ai_policy, ai_note, show_times) on app_term_puzzle_season.seasons to authenticated;
grant update (name, cadence, ai_policy, ai_note, show_times) on app_term_puzzle_season.seasons to authenticated;
grant delete on app_term_puzzle_season.seasons to authenticated;

grant select (id, season_id, user_id, position, kind, puzzle_key, title, stages, open_at, close_at) on app_term_puzzle_season.season_puzzles to authenticated;
grant insert (season_id, position, kind, puzzle_key, title, statement, stages, open_at, close_at) on app_term_puzzle_season.season_puzzles to authenticated;
grant update (title, position, open_at, close_at, statement, kind, puzzle_key, stages) on app_term_puzzle_season.season_puzzles to authenticated;
grant delete on app_term_puzzle_season.season_puzzles to authenticated;

grant insert (season_puzzle_id, idx, seed, input_text, salt, hash1, hash2, input_hash) on app_term_puzzle_season.pool to authenticated;

grant select on app_term_puzzle_season.assignments to authenticated;
grant select on app_term_puzzle_season.attempts to authenticated;
grant select on app_term_puzzle_season.solves to authenticated;
grant select on app_term_puzzle_season.visits to authenticated;

grant execute on function app_term_puzzle_season.is_member(uuid) to authenticated;
grant execute on function app_term_puzzle_season.touch_visit() to authenticated;
grant execute on function app_term_puzzle_season.create_group(text, text, boolean) to authenticated;
grant execute on function app_term_puzzle_season.join_group(text, text, boolean) to authenticated;
grant execute on function app_term_puzzle_season.join_code_of(uuid) to authenticated;
grant execute on function app_term_puzzle_season.assign_input(uuid) to authenticated;
grant execute on function app_term_puzzle_season.record_answer(uuid, integer, text) to authenticated;
grant execute on function app_term_puzzle_season.group_progress(uuid) to authenticated;
grant execute on function app_term_puzzle_season.puzzle_statement(uuid) to authenticated;
grant execute on function app_term_puzzle_season.pool_status(uuid) to authenticated;
grant execute on function app_term_puzzle_season.reset_pool(uuid) to authenticated;
