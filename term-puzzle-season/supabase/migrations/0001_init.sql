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
  name text not null constraint groups_name_check check (char_length(name) between 1 and 60 and name !~ '^[\u0009-\u000D\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028-\u2029\u202F\u205F\u3000]|[\u0009-\u000D\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028-\u2029\u202F\u205F\u3000]$' and name ~ '[^\u0009-\u000D\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028-\u2029\u202F\u205F\u3000\u00AD\u034F\u061C\u115F-\u1160\u17B4-\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFF8\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0000-\U000E0FFF]'),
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
  nickname text not null constraint members_nickname_check check (char_length(nickname) between 2 and 20 and nickname !~ '^[\u0009-\u000D\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028-\u2029\u202F\u205F\u3000]|[\u0009-\u000D\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028-\u2029\u202F\u205F\u3000]$'),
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
  name text not null constraint seasons_name_check check (char_length(name) between 1 and 60 and name !~ '^[\u0009-\u000D\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028-\u2029\u202F\u205F\u3000]|[\u0009-\u000D\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028-\u2029\u202F\u205F\u3000]$' and name ~ '[^\u0009-\u000D\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028-\u2029\u202F\u205F\u3000\u00AD\u034F\u061C\u115F-\u1160\u17B4-\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFF8\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0000-\U000E0FFF]'),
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
  title text not null constraint season_puzzles_title_check check (char_length(title) between 1 and 80 and title !~ '^[\u0009-\u000D\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028-\u2029\u202F\u205F\u3000]|[\u0009-\u000D\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028-\u2029\u202F\u205F\u3000]$' and title ~ '[^\u0009-\u000D\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028-\u2029\u202F\u205F\u3000\u00AD\u034F\u061C\u115F-\u1160\u17B4-\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFF8\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0000-\U000E0FFF]'),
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
  clean_name text := pg_catalog.regexp_replace(coalesce(create_group.name, ''), '^[\u0009-\u000D\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028-\u2029\u202F\u205F\u3000]+|[\u0009-\u000D\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028-\u2029\u202F\u205F\u3000]+$', '', 'g');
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
  if pg_catalog.char_length(clean_name) > 60 or clean_name !~ '[^\u0009-\u000D\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028-\u2029\u202F\u205F\u3000\u00AD\u034F\u061C\u115F-\u1160\u17B4-\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFF8\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0000-\U000E0FFF]' then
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
  nick text := pg_catalog.regexp_replace(coalesce(join_group.nickname, ''), '^[\u0009-\u000D\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028-\u2029\u202F\u205F\u3000]+|[\u0009-\u000D\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028-\u2029\u202F\u205F\u3000]+$', '', 'g');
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
  -- ASCII letters, digits, space, _ - . and beyond ASCII the letters, marks and decimal digits of any script that are
  -- not Default_Ignorable; never a mark first (D-27; src/core/unicode-ranges.ts holds the same ranges).
  if pg_catalog.char_length(nick) < 2 or pg_catalog.char_length(nick) > 20
     or nick !~ '^[A-Za-z0-9 _.\u00AA\u00B5\u00BA\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u02C1\u02C6-\u02D1\u02E0-\u02E4\u02EC\u02EE\u0300-\u034E\u0350-\u0374\u0376-\u0377\u037A-\u037D\u037F\u0386\u0388-\u038A\u038C\u038E-\u03A1\u03A3-\u03F5\u03F7-\u0481\u0483-\u052F\u0531-\u0556\u0559\u0560-\u0588\u0591-\u05BD\u05BF\u05C1-\u05C2\u05C4-\u05C5\u05C7\u05D0-\u05EA\u05EF-\u05F2\u0610-\u061A\u0620-\u0669\u066E-\u06D3\u06D5-\u06DC\u06DF-\u06E8\u06EA-\u06FC\u06FF\u0710-\u074A\u074D-\u07B1\u07C0-\u07F5\u07FA\u07FD\u0800-\u082D\u0840-\u085B\u0860-\u086A\u0870-\u0887\u0889-\u088F\u0897-\u08E1\u08E3-\u0963\u0966-\u096F\u0971-\u0983\u0985-\u098C\u098F-\u0990\u0993-\u09A8\u09AA-\u09B0\u09B2\u09B6-\u09B9\u09BC-\u09C4\u09C7-\u09C8\u09CB-\u09CE\u09D7\u09DC-\u09DD\u09DF-\u09E3\u09E6-\u09F1\u09FC\u09FE\u0A01-\u0A03\u0A05-\u0A0A\u0A0F-\u0A10\u0A13-\u0A28\u0A2A-\u0A30\u0A32-\u0A33\u0A35-\u0A36\u0A38-\u0A39\u0A3C\u0A3E-\u0A42\u0A47-\u0A48\u0A4B-\u0A4D\u0A51\u0A59-\u0A5C\u0A5E\u0A66-\u0A75\u0A81-\u0A83\u0A85-\u0A8D\u0A8F-\u0A91\u0A93-\u0AA8\u0AAA-\u0AB0\u0AB2-\u0AB3\u0AB5-\u0AB9\u0ABC-\u0AC5\u0AC7-\u0AC9\u0ACB-\u0ACD\u0AD0\u0AE0-\u0AE3\u0AE6-\u0AEF\u0AF9-\u0AFF\u0B01-\u0B03\u0B05-\u0B0C\u0B0F-\u0B10\u0B13-\u0B28\u0B2A-\u0B30\u0B32-\u0B33\u0B35-\u0B39\u0B3C-\u0B44\u0B47-\u0B48\u0B4B-\u0B4D\u0B55-\u0B57\u0B5C-\u0B5D\u0B5F-\u0B63\u0B66-\u0B6F\u0B71\u0B82-\u0B83\u0B85-\u0B8A\u0B8E-\u0B90\u0B92-\u0B95\u0B99-\u0B9A\u0B9C\u0B9E-\u0B9F\u0BA3-\u0BA4\u0BA8-\u0BAA\u0BAE-\u0BB9\u0BBE-\u0BC2\u0BC6-\u0BC8\u0BCA-\u0BCD\u0BD0\u0BD7\u0BE6-\u0BEF\u0C00-\u0C0C\u0C0E-\u0C10\u0C12-\u0C28\u0C2A-\u0C39\u0C3C-\u0C44\u0C46-\u0C48\u0C4A-\u0C4D\u0C55-\u0C56\u0C58-\u0C5A\u0C5C-\u0C5D\u0C60-\u0C63\u0C66-\u0C6F\u0C80-\u0C83\u0C85-\u0C8C\u0C8E-\u0C90\u0C92-\u0CA8\u0CAA-\u0CB3\u0CB5-\u0CB9\u0CBC-\u0CC4\u0CC6-\u0CC8\u0CCA-\u0CCD\u0CD5-\u0CD6\u0CDC-\u0CDE\u0CE0-\u0CE3\u0CE6-\u0CEF\u0CF1-\u0CF3\u0D00-\u0D0C\u0D0E-\u0D10\u0D12-\u0D44\u0D46-\u0D48\u0D4A-\u0D4E\u0D54-\u0D57\u0D5F-\u0D63\u0D66-\u0D6F\u0D7A-\u0D7F\u0D81-\u0D83\u0D85-\u0D96\u0D9A-\u0DB1\u0DB3-\u0DBB\u0DBD\u0DC0-\u0DC6\u0DCA\u0DCF-\u0DD4\u0DD6\u0DD8-\u0DDF\u0DE6-\u0DEF\u0DF2-\u0DF3\u0E01-\u0E3A\u0E40-\u0E4E\u0E50-\u0E59\u0E81-\u0E82\u0E84\u0E86-\u0E8A\u0E8C-\u0EA3\u0EA5\u0EA7-\u0EBD\u0EC0-\u0EC4\u0EC6\u0EC8-\u0ECE\u0ED0-\u0ED9\u0EDC-\u0EDF\u0F00\u0F18-\u0F19\u0F20-\u0F29\u0F35\u0F37\u0F39\u0F3E-\u0F47\u0F49-\u0F6C\u0F71-\u0F84\u0F86-\u0F97\u0F99-\u0FBC\u0FC6\u1000-\u1049\u1050-\u109D\u10A0-\u10C5\u10C7\u10CD\u10D0-\u10FA\u10FC-\u115E\u1161-\u1248\u124A-\u124D\u1250-\u1256\u1258\u125A-\u125D\u1260-\u1288\u128A-\u128D\u1290-\u12B0\u12B2-\u12B5\u12B8-\u12BE\u12C0\u12C2-\u12C5\u12C8-\u12D6\u12D8-\u1310\u1312-\u1315\u1318-\u135A\u135D-\u135F\u1380-\u138F\u13A0-\u13F5\u13F8-\u13FD\u1401-\u166C\u166F-\u167F\u1681-\u169A\u16A0-\u16EA\u16F1-\u16F8\u1700-\u1715\u171F-\u1734\u1740-\u1753\u1760-\u176C\u176E-\u1770\u1772-\u1773\u1780-\u17B3\u17B6-\u17D3\u17D7\u17DC-\u17DD\u17E0-\u17E9\u1810-\u1819\u1820-\u1878\u1880-\u18AA\u18B0-\u18F5\u1900-\u191E\u1920-\u192B\u1930-\u193B\u1946-\u196D\u1970-\u1974\u1980-\u19AB\u19B0-\u19C9\u19D0-\u19D9\u1A00-\u1A1B\u1A20-\u1A5E\u1A60-\u1A7C\u1A7F-\u1A89\u1A90-\u1A99\u1AA7\u1AB0-\u1ADD\u1AE0-\u1AEB\u1B00-\u1B4C\u1B50-\u1B59\u1B6B-\u1B73\u1B80-\u1BF3\u1C00-\u1C37\u1C40-\u1C49\u1C4D-\u1C7D\u1C80-\u1C8A\u1C90-\u1CBA\u1CBD-\u1CBF\u1CD0-\u1CD2\u1CD4-\u1CFA\u1D00-\u1F15\u1F18-\u1F1D\u1F20-\u1F45\u1F48-\u1F4D\u1F50-\u1F57\u1F59\u1F5B\u1F5D\u1F5F-\u1F7D\u1F80-\u1FB4\u1FB6-\u1FBC\u1FBE\u1FC2-\u1FC4\u1FC6-\u1FCC\u1FD0-\u1FD3\u1FD6-\u1FDB\u1FE0-\u1FEC\u1FF2-\u1FF4\u1FF6-\u1FFC\u2071\u207F\u2090-\u209C\u20D0-\u20F0\u2102\u2107\u210A-\u2113\u2115\u2119-\u211D\u2124\u2126\u2128\u212A-\u212D\u212F-\u2139\u213C-\u213F\u2145-\u2149\u214E\u2183-\u2184\u2C00-\u2CE4\u2CEB-\u2CF3\u2D00-\u2D25\u2D27\u2D2D\u2D30-\u2D67\u2D6F\u2D7F-\u2D96\u2DA0-\u2DA6\u2DA8-\u2DAE\u2DB0-\u2DB6\u2DB8-\u2DBE\u2DC0-\u2DC6\u2DC8-\u2DCE\u2DD0-\u2DD6\u2DD8-\u2DDE\u2DE0-\u2DFF\u2E2F\u3005-\u3006\u302A-\u302F\u3031-\u3035\u303B-\u303C\u3041-\u3096\u3099-\u309A\u309D-\u309F\u30A1-\u30FA\u30FC-\u30FF\u3105-\u312F\u3131-\u3163\u3165-\u318E\u31A0-\u31BF\u31F0-\u31FF\u3400-\u4DBF\u4E00-\uA48C\uA4D0-\uA4FD\uA500-\uA60C\uA610-\uA62B\uA640-\uA672\uA674-\uA67D\uA67F-\uA6E5\uA6F0-\uA6F1\uA717-\uA71F\uA722-\uA788\uA78B-\uA7DC\uA7F1-\uA827\uA82C\uA840-\uA873\uA880-\uA8C5\uA8D0-\uA8D9\uA8E0-\uA8F7\uA8FB\uA8FD-\uA92D\uA930-\uA953\uA960-\uA97C\uA980-\uA9C0\uA9CF-\uA9D9\uA9E0-\uA9FE\uAA00-\uAA36\uAA40-\uAA4D\uAA50-\uAA59\uAA60-\uAA76\uAA7A-\uAAC2\uAADB-\uAADD\uAAE0-\uAAEF\uAAF2-\uAAF6\uAB01-\uAB06\uAB09-\uAB0E\uAB11-\uAB16\uAB20-\uAB26\uAB28-\uAB2E\uAB30-\uAB5A\uAB5C-\uAB69\uAB70-\uABEA\uABEC-\uABED\uABF0-\uABF9\uAC00-\uD7A3\uD7B0-\uD7C6\uD7CB-\uD7FB\uF900-\uFA6D\uFA70-\uFAD9\uFB00-\uFB06\uFB13-\uFB17\uFB1D-\uFB28\uFB2A-\uFB36\uFB38-\uFB3C\uFB3E\uFB40-\uFB41\uFB43-\uFB44\uFB46-\uFBB1\uFBD3-\uFD3D\uFD50-\uFD8F\uFD92-\uFDC7\uFDF0-\uFDFB\uFE20-\uFE2F\uFE70-\uFE74\uFE76-\uFEFC\uFF10-\uFF19\uFF21-\uFF3A\uFF41-\uFF5A\uFF66-\uFF9F\uFFA1-\uFFBE\uFFC2-\uFFC7\uFFCA-\uFFCF\uFFD2-\uFFD7\uFFDA-\uFFDC\U00010000-\U0001000B\U0001000D-\U00010026\U00010028-\U0001003A\U0001003C-\U0001003D\U0001003F-\U0001004D\U00010050-\U0001005D\U00010080-\U000100FA\U000101FD\U00010280-\U0001029C\U000102A0-\U000102D0\U000102E0\U00010300-\U0001031F\U0001032D-\U00010340\U00010342-\U00010349\U00010350-\U0001037A\U00010380-\U0001039D\U000103A0-\U000103C3\U000103C8-\U000103CF\U00010400-\U0001049D\U000104A0-\U000104A9\U000104B0-\U000104D3\U000104D8-\U000104FB\U00010500-\U00010527\U00010530-\U00010563\U00010570-\U0001057A\U0001057C-\U0001058A\U0001058C-\U00010592\U00010594-\U00010595\U00010597-\U000105A1\U000105A3-\U000105B1\U000105B3-\U000105B9\U000105BB-\U000105BC\U000105C0-\U000105F3\U00010600-\U00010736\U00010740-\U00010755\U00010760-\U00010767\U00010780-\U00010785\U00010787-\U000107B0\U000107B2-\U000107BA\U00010800-\U00010805\U00010808\U0001080A-\U00010835\U00010837-\U00010838\U0001083C\U0001083F-\U00010855\U00010860-\U00010876\U00010880-\U0001089E\U000108E0-\U000108F2\U000108F4-\U000108F5\U00010900-\U00010915\U00010920-\U00010939\U00010940-\U00010959\U00010980-\U000109B7\U000109BE-\U000109BF\U00010A00-\U00010A03\U00010A05-\U00010A06\U00010A0C-\U00010A13\U00010A15-\U00010A17\U00010A19-\U00010A35\U00010A38-\U00010A3A\U00010A3F\U00010A60-\U00010A7C\U00010A80-\U00010A9C\U00010AC0-\U00010AC7\U00010AC9-\U00010AE6\U00010B00-\U00010B35\U00010B40-\U00010B55\U00010B60-\U00010B72\U00010B80-\U00010B91\U00010C00-\U00010C48\U00010C80-\U00010CB2\U00010CC0-\U00010CF2\U00010D00-\U00010D27\U00010D30-\U00010D39\U00010D40-\U00010D65\U00010D69-\U00010D6D\U00010D6F-\U00010D85\U00010E80-\U00010EA9\U00010EAB-\U00010EAC\U00010EB0-\U00010EB1\U00010EC2-\U00010EC7\U00010EFA-\U00010F1C\U00010F27\U00010F30-\U00010F50\U00010F70-\U00010F85\U00010FB0-\U00010FC4\U00010FE0-\U00010FF6\U00011000-\U00011046\U00011066-\U00011075\U0001107F-\U000110BA\U000110C2\U000110D0-\U000110E8\U000110F0-\U000110F9\U00011100-\U00011134\U00011136-\U0001113F\U00011144-\U00011147\U00011150-\U00011173\U00011176\U00011180-\U000111C4\U000111C9-\U000111CC\U000111CE-\U000111DA\U000111DC\U00011200-\U00011211\U00011213-\U00011237\U0001123E-\U00011241\U00011280-\U00011286\U00011288\U0001128A-\U0001128D\U0001128F-\U0001129D\U0001129F-\U000112A8\U000112B0-\U000112EA\U000112F0-\U000112F9\U00011300-\U00011303\U00011305-\U0001130C\U0001130F-\U00011310\U00011313-\U00011328\U0001132A-\U00011330\U00011332-\U00011333\U00011335-\U00011339\U0001133B-\U00011344\U00011347-\U00011348\U0001134B-\U0001134D\U00011350\U00011357\U0001135D-\U00011363\U00011366-\U0001136C\U00011370-\U00011374\U00011380-\U00011389\U0001138B\U0001138E\U00011390-\U000113B5\U000113B7-\U000113C0\U000113C2\U000113C5\U000113C7-\U000113CA\U000113CC-\U000113D3\U000113E1-\U000113E2\U00011400-\U0001144A\U00011450-\U00011459\U0001145E-\U00011461\U00011480-\U000114C5\U000114C7\U000114D0-\U000114D9\U00011580-\U000115B5\U000115B8-\U000115C0\U000115D8-\U000115DD\U00011600-\U00011640\U00011644\U00011650-\U00011659\U00011680-\U000116B8\U000116C0-\U000116C9\U000116D0-\U000116E3\U00011700-\U0001171A\U0001171D-\U0001172B\U00011730-\U00011739\U00011740-\U00011746\U00011800-\U0001183A\U000118A0-\U000118E9\U000118FF-\U00011906\U00011909\U0001190C-\U00011913\U00011915-\U00011916\U00011918-\U00011935\U00011937-\U00011938\U0001193B-\U00011943\U00011950-\U00011959\U000119A0-\U000119A7\U000119AA-\U000119D7\U000119DA-\U000119E1\U000119E3-\U000119E4\U00011A00-\U00011A3E\U00011A47\U00011A50-\U00011A99\U00011A9D\U00011AB0-\U00011AF8\U00011B60-\U00011B67\U00011BC0-\U00011BE0\U00011BF0-\U00011BF9\U00011C00-\U00011C08\U00011C0A-\U00011C36\U00011C38-\U00011C40\U00011C50-\U00011C59\U00011C72-\U00011C8F\U00011C92-\U00011CA7\U00011CA9-\U00011CB6\U00011D00-\U00011D06\U00011D08-\U00011D09\U00011D0B-\U00011D36\U00011D3A\U00011D3C-\U00011D3D\U00011D3F-\U00011D47\U00011D50-\U00011D59\U00011D60-\U00011D65\U00011D67-\U00011D68\U00011D6A-\U00011D8E\U00011D90-\U00011D91\U00011D93-\U00011D98\U00011DA0-\U00011DA9\U00011DB0-\U00011DDB\U00011DE0-\U00011DE9\U00011EE0-\U00011EF6\U00011F00-\U00011F10\U00011F12-\U00011F3A\U00011F3E-\U00011F42\U00011F50-\U00011F5A\U00011FB0\U00012000-\U00012399\U00012480-\U00012543\U00012F90-\U00012FF0\U00013000-\U0001342F\U00013440-\U00013455\U00013460-\U000143FA\U00014400-\U00014646\U00016100-\U00016139\U00016800-\U00016A38\U00016A40-\U00016A5E\U00016A60-\U00016A69\U00016A70-\U00016ABE\U00016AC0-\U00016AC9\U00016AD0-\U00016AED\U00016AF0-\U00016AF4\U00016B00-\U00016B36\U00016B40-\U00016B43\U00016B50-\U00016B59\U00016B63-\U00016B77\U00016B7D-\U00016B8F\U00016D40-\U00016D6C\U00016D70-\U00016D79\U00016E40-\U00016E7F\U00016EA0-\U00016EB8\U00016EBB-\U00016ED3\U00016F00-\U00016F4A\U00016F4F-\U00016F87\U00016F8F-\U00016F9F\U00016FE0-\U00016FE1\U00016FE3-\U00016FE4\U00016FF0-\U00016FF3\U00017000-\U00018CD5\U00018CFF-\U00018D1E\U00018D80-\U00018DF2\U0001AFF0-\U0001AFF3\U0001AFF5-\U0001AFFB\U0001AFFD-\U0001AFFE\U0001B000-\U0001B122\U0001B132\U0001B150-\U0001B152\U0001B155\U0001B164-\U0001B167\U0001B170-\U0001B2FB\U0001BC00-\U0001BC6A\U0001BC70-\U0001BC7C\U0001BC80-\U0001BC88\U0001BC90-\U0001BC99\U0001BC9D-\U0001BC9E\U0001CCF0-\U0001CCF9\U0001CF00-\U0001CF2D\U0001CF30-\U0001CF46\U0001D165-\U0001D169\U0001D16D-\U0001D172\U0001D17B-\U0001D182\U0001D185-\U0001D18B\U0001D1AA-\U0001D1AD\U0001D242-\U0001D244\U0001D400-\U0001D454\U0001D456-\U0001D49C\U0001D49E-\U0001D49F\U0001D4A2\U0001D4A5-\U0001D4A6\U0001D4A9-\U0001D4AC\U0001D4AE-\U0001D4B9\U0001D4BB\U0001D4BD-\U0001D4C3\U0001D4C5-\U0001D505\U0001D507-\U0001D50A\U0001D50D-\U0001D514\U0001D516-\U0001D51C\U0001D51E-\U0001D539\U0001D53B-\U0001D53E\U0001D540-\U0001D544\U0001D546\U0001D54A-\U0001D550\U0001D552-\U0001D6A5\U0001D6A8-\U0001D6C0\U0001D6C2-\U0001D6DA\U0001D6DC-\U0001D6FA\U0001D6FC-\U0001D714\U0001D716-\U0001D734\U0001D736-\U0001D74E\U0001D750-\U0001D76E\U0001D770-\U0001D788\U0001D78A-\U0001D7A8\U0001D7AA-\U0001D7C2\U0001D7C4-\U0001D7CB\U0001D7CE-\U0001D7FF\U0001DA00-\U0001DA36\U0001DA3B-\U0001DA6C\U0001DA75\U0001DA84\U0001DA9B-\U0001DA9F\U0001DAA1-\U0001DAAF\U0001DF00-\U0001DF1E\U0001DF25-\U0001DF2A\U0001E000-\U0001E006\U0001E008-\U0001E018\U0001E01B-\U0001E021\U0001E023-\U0001E024\U0001E026-\U0001E02A\U0001E030-\U0001E06D\U0001E08F\U0001E100-\U0001E12C\U0001E130-\U0001E13D\U0001E140-\U0001E149\U0001E14E\U0001E290-\U0001E2AE\U0001E2C0-\U0001E2F9\U0001E4D0-\U0001E4F9\U0001E5D0-\U0001E5FA\U0001E6C0-\U0001E6DE\U0001E6E0-\U0001E6F5\U0001E6FE-\U0001E6FF\U0001E7E0-\U0001E7E6\U0001E7E8-\U0001E7EB\U0001E7ED-\U0001E7EE\U0001E7F0-\U0001E7FE\U0001E800-\U0001E8C4\U0001E8D0-\U0001E8D6\U0001E900-\U0001E94B\U0001E950-\U0001E959\U0001EE00-\U0001EE03\U0001EE05-\U0001EE1F\U0001EE21-\U0001EE22\U0001EE24\U0001EE27\U0001EE29-\U0001EE32\U0001EE34-\U0001EE37\U0001EE39\U0001EE3B\U0001EE42\U0001EE47\U0001EE49\U0001EE4B\U0001EE4D-\U0001EE4F\U0001EE51-\U0001EE52\U0001EE54\U0001EE57\U0001EE59\U0001EE5B\U0001EE5D\U0001EE5F\U0001EE61-\U0001EE62\U0001EE64\U0001EE67-\U0001EE6A\U0001EE6C-\U0001EE72\U0001EE74-\U0001EE77\U0001EE79-\U0001EE7C\U0001EE7E\U0001EE80-\U0001EE89\U0001EE8B-\U0001EE9B\U0001EEA1-\U0001EEA3\U0001EEA5-\U0001EEA9\U0001EEAB-\U0001EEBB\U0001FBF0-\U0001FBF9\U00020000-\U0002A6DF\U0002A700-\U0002B81D\U0002B820-\U0002CEAD\U0002CEB0-\U0002EBE0\U0002EBF0-\U0002EE5D\U0002F800-\U0002FA1D\U00030000-\U0003134A\U00031350-\U00033479-]+$'
     or nick ~ '^[\u0300-\u036F\u0483-\u0489\u0591-\u05BD\u05BF\u05C1-\u05C2\u05C4-\u05C5\u05C7\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7-\u06E8\u06EA-\u06ED\u0711\u0730-\u074A\u07A6-\u07B0\u07EB-\u07F3\u07FD\u0816-\u0819\u081B-\u0823\u0825-\u0827\u0829-\u082D\u0859-\u085B\u0897-\u089F\u08CA-\u08E1\u08E3-\u0903\u093A-\u093C\u093E-\u094F\u0951-\u0957\u0962-\u0963\u0981-\u0983\u09BC\u09BE-\u09C4\u09C7-\u09C8\u09CB-\u09CD\u09D7\u09E2-\u09E3\u09FE\u0A01-\u0A03\u0A3C\u0A3E-\u0A42\u0A47-\u0A48\u0A4B-\u0A4D\u0A51\u0A70-\u0A71\u0A75\u0A81-\u0A83\u0ABC\u0ABE-\u0AC5\u0AC7-\u0AC9\u0ACB-\u0ACD\u0AE2-\u0AE3\u0AFA-\u0AFF\u0B01-\u0B03\u0B3C\u0B3E-\u0B44\u0B47-\u0B48\u0B4B-\u0B4D\u0B55-\u0B57\u0B62-\u0B63\u0B82\u0BBE-\u0BC2\u0BC6-\u0BC8\u0BCA-\u0BCD\u0BD7\u0C00-\u0C04\u0C3C\u0C3E-\u0C44\u0C46-\u0C48\u0C4A-\u0C4D\u0C55-\u0C56\u0C62-\u0C63\u0C81-\u0C83\u0CBC\u0CBE-\u0CC4\u0CC6-\u0CC8\u0CCA-\u0CCD\u0CD5-\u0CD6\u0CE2-\u0CE3\u0CF3\u0D00-\u0D03\u0D3B-\u0D3C\u0D3E-\u0D44\u0D46-\u0D48\u0D4A-\u0D4D\u0D57\u0D62-\u0D63\u0D81-\u0D83\u0DCA\u0DCF-\u0DD4\u0DD6\u0DD8-\u0DDF\u0DF2-\u0DF3\u0E31\u0E34-\u0E3A\u0E47-\u0E4E\u0EB1\u0EB4-\u0EBC\u0EC8-\u0ECE\u0F18-\u0F19\u0F35\u0F37\u0F39\u0F3E-\u0F3F\u0F71-\u0F84\u0F86-\u0F87\u0F8D-\u0F97\u0F99-\u0FBC\u0FC6\u102B-\u103E\u1056-\u1059\u105E-\u1060\u1062-\u1064\u1067-\u106D\u1071-\u1074\u1082-\u108D\u108F\u109A-\u109D\u135D-\u135F\u1712-\u1715\u1732-\u1734\u1752-\u1753\u1772-\u1773\u17B4-\u17D3\u17DD\u180B-\u180D\u180F\u1885-\u1886\u18A9\u1920-\u192B\u1930-\u193B\u1A17-\u1A1B\u1A55-\u1A5E\u1A60-\u1A7C\u1A7F\u1AB0-\u1ADD\u1AE0-\u1AEB\u1B00-\u1B04\u1B34-\u1B44\u1B6B-\u1B73\u1B80-\u1B82\u1BA1-\u1BAD\u1BE6-\u1BF3\u1C24-\u1C37\u1CD0-\u1CD2\u1CD4-\u1CE8\u1CED\u1CF4\u1CF7-\u1CF9\u1DC0-\u1DFF\u20D0-\u20F0\u2CEF-\u2CF1\u2D7F\u2DE0-\u2DFF\u302A-\u302F\u3099-\u309A\uA66F-\uA672\uA674-\uA67D\uA69E-\uA69F\uA6F0-\uA6F1\uA802\uA806\uA80B\uA823-\uA827\uA82C\uA880-\uA881\uA8B4-\uA8C5\uA8E0-\uA8F1\uA8FF\uA926-\uA92D\uA947-\uA953\uA980-\uA983\uA9B3-\uA9C0\uA9E5\uAA29-\uAA36\uAA43\uAA4C-\uAA4D\uAA7B-\uAA7D\uAAB0\uAAB2-\uAAB4\uAAB7-\uAAB8\uAABE-\uAABF\uAAC1\uAAEB-\uAAEF\uAAF5-\uAAF6\uABE3-\uABEA\uABEC-\uABED\uFB1E\uFE00-\uFE0F\uFE20-\uFE2F\U000101FD\U000102E0\U00010376-\U0001037A\U00010A01-\U00010A03\U00010A05-\U00010A06\U00010A0C-\U00010A0F\U00010A38-\U00010A3A\U00010A3F\U00010AE5-\U00010AE6\U00010D24-\U00010D27\U00010D69-\U00010D6D\U00010EAB-\U00010EAC\U00010EFA-\U00010EFF\U00010F46-\U00010F50\U00010F82-\U00010F85\U00011000-\U00011002\U00011038-\U00011046\U00011070\U00011073-\U00011074\U0001107F-\U00011082\U000110B0-\U000110BA\U000110C2\U00011100-\U00011102\U00011127-\U00011134\U00011145-\U00011146\U00011173\U00011180-\U00011182\U000111B3-\U000111C0\U000111C9-\U000111CC\U000111CE-\U000111CF\U0001122C-\U00011237\U0001123E\U00011241\U000112DF-\U000112EA\U00011300-\U00011303\U0001133B-\U0001133C\U0001133E-\U00011344\U00011347-\U00011348\U0001134B-\U0001134D\U00011357\U00011362-\U00011363\U00011366-\U0001136C\U00011370-\U00011374\U000113B8-\U000113C0\U000113C2\U000113C5\U000113C7-\U000113CA\U000113CC-\U000113D0\U000113D2\U000113E1-\U000113E2\U00011435-\U00011446\U0001145E\U000114B0-\U000114C3\U000115AF-\U000115B5\U000115B8-\U000115C0\U000115DC-\U000115DD\U00011630-\U00011640\U000116AB-\U000116B7\U0001171D-\U0001172B\U0001182C-\U0001183A\U00011930-\U00011935\U00011937-\U00011938\U0001193B-\U0001193E\U00011940\U00011942-\U00011943\U000119D1-\U000119D7\U000119DA-\U000119E0\U000119E4\U00011A01-\U00011A0A\U00011A33-\U00011A39\U00011A3B-\U00011A3E\U00011A47\U00011A51-\U00011A5B\U00011A8A-\U00011A99\U00011B60-\U00011B67\U00011C2F-\U00011C36\U00011C38-\U00011C3F\U00011C92-\U00011CA7\U00011CA9-\U00011CB6\U00011D31-\U00011D36\U00011D3A\U00011D3C-\U00011D3D\U00011D3F-\U00011D45\U00011D47\U00011D8A-\U00011D8E\U00011D90-\U00011D91\U00011D93-\U00011D97\U00011EF3-\U00011EF6\U00011F00-\U00011F01\U00011F03\U00011F34-\U00011F3A\U00011F3E-\U00011F42\U00011F5A\U00013440\U00013447-\U00013455\U0001611E-\U0001612F\U00016AF0-\U00016AF4\U00016B30-\U00016B36\U00016F4F\U00016F51-\U00016F87\U00016F8F-\U00016F92\U00016FE4\U00016FF0-\U00016FF1\U0001BC9D-\U0001BC9E\U0001CF00-\U0001CF2D\U0001CF30-\U0001CF46\U0001D165-\U0001D169\U0001D16D-\U0001D172\U0001D17B-\U0001D182\U0001D185-\U0001D18B\U0001D1AA-\U0001D1AD\U0001D242-\U0001D244\U0001DA00-\U0001DA36\U0001DA3B-\U0001DA6C\U0001DA75\U0001DA84\U0001DA9B-\U0001DA9F\U0001DAA1-\U0001DAAF\U0001E000-\U0001E006\U0001E008-\U0001E018\U0001E01B-\U0001E021\U0001E023-\U0001E024\U0001E026-\U0001E02A\U0001E08F\U0001E130-\U0001E136\U0001E2AE\U0001E2EC-\U0001E2EF\U0001E4EC-\U0001E4EF\U0001E5EE-\U0001E5EF\U0001E6E3\U0001E6E6\U0001E6EE-\U0001E6EF\U0001E6F5\U0001E8D0-\U0001E8D6\U0001E944-\U0001E94A\U000E0100-\U000E01EF]' then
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
