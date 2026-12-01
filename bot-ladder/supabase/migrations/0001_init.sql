-- Bot Ladder: the first migration, holding the whole schema of SPEC section 5
-- (a later migration needs the owner's yes). Schema app_bot_ladder. Applied by
-- the Deploy workflow when deploy/target.yml has `supabase: true`, through
-- `node platform/supabase-admin.mjs migrate bot-ladder`, then exposed with
-- `expose-schema app_bot_ladder` and checked by check-schema. Written to be
-- applied twice (test/schema.test.ts does): a migration that has run never
-- changes; a fix goes in 0002_<name>.sql.
--
-- Shape: every table has row level security. No table is readable by a
-- stranger: everything one person sees of another's (standings, matches,
-- replays, a shared source, a teacher's view of a class) comes through a
-- security definer function with an empty search_path. The anon role (the
-- visitor, and the hub's requests) reaches only the five visitor functions and
-- the four runner-key functions. The functions are thin: they check and store;
-- Elo, the round plan and when a ladder is due live in TypeScript on the hub.

create schema if not exists app_bot_ladder;
comment on schema app_bot_ladder is 'bot-ladder: bots, versions, ladders, entries, rounds, matches and replays; dropping the schema retires the app.';

-- The schema gives public nothing. Functions: PostgreSQL grants execute to public on
-- every new function, and a per-schema default privilege cannot take that away, so
-- the end of this file revokes execute from public, anon and authenticated on every
-- function and grants back what each role may call. Every later migration must do
-- the same for the functions it adds.
revoke all on schema app_bot_ladder from public;

-- ---- Tables ------------------------------------------------------------------

create table if not exists app_bot_ladder.players (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  -- Null when an admin has cleared it (admin_hide).
  handle text check (handle ~ '^[A-Za-z0-9_-]{3,20}$'),
  created_at timestamptz not null default now()
);
create unique index if not exists players_handle_lower on app_bot_ladder.players (lower(handle));
comment on table app_bot_ladder.players is 'One row per person who chose a handle (3 to 20 letters, digits, _ and -, unique ignoring case). Readable only by its owner.';

create table if not exists app_bot_ladder.bots (
  id uuid primary key default gen_random_uuid(),
  -- Null only for the house bots, which have a house_key instead.
  owner_id uuid default auth.uid() references auth.users(id) on delete cascade,
  house_key text unique,
  name text not null check (char_length(name) between 1 and 40 and name !~ '[[:cntrl:]]'),
  share_source boolean not null default false,
  -- human or agent, set by enter_ladder at the first public entry and fixed after.
  track text check (track in ('human', 'agent')),
  agent_note text check (agent_note is null or char_length(agent_note) <= 500),
  created_at timestamptz not null default now(),
  constraint bots_owner_or_house check ((owner_id is null) <> (house_key is null))
);
create index if not exists bots_owner_idx on app_bot_ladder.bots (owner_id);

create table if not exists app_bot_ladder.bot_versions (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null references app_bot_ladder.bots(id) on delete cascade,
  -- The bot's owner, copied by the trigger (null for a house bot), so deleting an account finds every version.
  owner_id uuid references auth.users(id) on delete cascade,
  version integer not null,
  -- Null for a house bot: the runner loads its code by house_key.
  source text check (source is null or octet_length(source) <= 65536),
  source_sha256 text,
  created_at timestamptz not null default now(),
  unique (bot_id, version)
);
create index if not exists bot_versions_owner_created_idx on app_bot_ladder.bot_versions (owner_id, created_at);

create table if not exists app_bot_ladder.ladders (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('public', 'class')),
  track text check (track in ('human', 'agent')),
  name text not null,
  -- The teacher of a class ladder; null for the two public ladders.
  owner_id uuid references auth.users(id) on delete cascade,
  join_code text unique,
  created_at timestamptz not null default now(),
  constraint ladders_shape check (
    (kind = 'public' and owner_id is null and join_code is null and track is not null)
    or (kind = 'class' and owner_id is not null and join_code is not null and track is null and char_length(name) between 3 and 60 and name !~ '[[:cntrl:]]')
  )
);

create table if not exists app_bot_ladder.ladder_members (
  ladder_id uuid not null references app_bot_ladder.ladders(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  role text not null check (role in ('teacher', 'student')),
  joined_at timestamptz not null default now(),
  primary key (ladder_id, user_id)
);
create index if not exists ladder_members_user_idx on app_bot_ladder.ladder_members (user_id);

create table if not exists app_bot_ladder.entries (
  id uuid primary key default gen_random_uuid(),
  ladder_id uuid not null references app_bot_ladder.ladders(id) on delete cascade,
  bot_id uuid not null references app_bot_ladder.bots(id) on delete cascade,
  version_id uuid not null references app_bot_ladder.bot_versions(id) on delete cascade,
  -- The bot's owner (null for the house anchors).
  owner_id uuid references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'active', 'rejected', 'withdrawn')),
  reject_reason text check (reject_reason is null or char_length(reject_reason) <= 200),
  rating numeric(9, 3) not null default 1000,
  wins integer not null default 0,
  draws integer not null default 0,
  losses integer not null default 0,
  rounds integer not null default 0,
  created_at timestamptz not null default now(),
  -- When the entry came or went: what makes a ladder due for a round (due_ladders_with_key).
  changed_at timestamptz not null default now()
);
create index if not exists entries_ladder_status_idx on app_bot_ladder.entries (ladder_id, status);
create index if not exists entries_bot_idx on app_bot_ladder.entries (bot_id);
create index if not exists entries_owner_idx on app_bot_ladder.entries (owner_id);

create table if not exists app_bot_ladder.rounds (
  id uuid primary key default gen_random_uuid(),
  ladder_id uuid not null references app_bot_ladder.ladders(id) on delete cascade,
  status text not null default 'running' check (status in ('running', 'done', 'failed')),
  total integer not null default 0,
  done integer not null default 0,
  -- The entries the round plays, fixed when it starts (finish_round_with_key checks against it).
  entry_ids uuid[] not null default '{}',
  heartbeat_at timestamptz not null default now(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  note text check (note is null or char_length(note) <= 500)
);
create index if not exists rounds_ladder_started_idx on app_bot_ladder.rounds (ladder_id, started_at desc);

create table if not exists app_bot_ladder.matches (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references app_bot_ladder.rounds(id) on delete cascade,
  ladder_id uuid not null references app_bot_ladder.ladders(id) on delete cascade,
  a_version_id uuid not null references app_bot_ladder.bot_versions(id) on delete cascade,
  b_version_id uuid not null references app_bot_ladder.bot_versions(id) on delete cascade,
  map_id text not null check (char_length(map_id) between 1 and 40),
  seed bigint not null,
  a_side_first boolean not null,
  winner text not null check (winner in ('a', 'b', 'draw')),
  ticks integer not null check (ticks >= 0),
  -- 'both' when both bots forfeit on one tick, a draw (D-19, a DEVIATION from section 5's "null, a or b").
  forfeit text check (forfeit in ('a', 'b', 'both')),
  created_at timestamptz not null default now(),
  constraint matches_once unique (round_id, a_version_id, b_version_id, map_id, a_side_first)
);
create index if not exists matches_ladder_created_idx on app_bot_ladder.matches (ladder_id, created_at desc);
create index if not exists matches_a_idx on app_bot_ladder.matches (a_version_id);
create index if not exists matches_b_idx on app_bot_ladder.matches (b_version_id);

create table if not exists app_bot_ladder.replays (
  match_id uuid primary key references app_bot_ladder.matches(id) on delete cascade,
  -- json, not jsonb: the text is kept as sent, so the cap measures what the hub sent (jsonb's text form is 15 to 20% longer).
  replay json not null check (octet_length(replay::text) <= 102400)
);

create table if not exists app_bot_ladder.saved_replays (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 80 and label !~ '[[:cntrl:]]'),
  replay json not null check (octet_length(replay::text) <= 204800),
  created_at timestamptz not null default now()
);
create index if not exists saved_replays_user_idx on app_bot_ladder.saved_replays (user_id, created_at);

create table if not exists app_bot_ladder.visits (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now()
);

create table if not exists app_bot_ladder.runner_keys (
  id uuid primary key default gen_random_uuid(),
  key_sha256 text not null check (key_sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

alter table app_bot_ladder.players enable row level security;
alter table app_bot_ladder.bots enable row level security;
alter table app_bot_ladder.bot_versions enable row level security;
alter table app_bot_ladder.ladders enable row level security;
alter table app_bot_ladder.ladder_members enable row level security;
alter table app_bot_ladder.entries enable row level security;
alter table app_bot_ladder.rounds enable row level security;
alter table app_bot_ladder.matches enable row level security;
alter table app_bot_ladder.replays enable row level security;
alter table app_bot_ladder.saved_replays enable row level security;
alter table app_bot_ladder.visits enable row level security;
alter table app_bot_ladder.runner_keys enable row level security;

-- ---- Policies: each person reaches their own rows only ------------------------

drop policy if exists players_own on app_bot_ladder.players;
create policy players_own on app_bot_ladder.players for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists bots_own on app_bot_ladder.bots;
create policy bots_own on app_bot_ladder.bots for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists bot_versions_select_own on app_bot_ladder.bot_versions;
create policy bot_versions_select_own on app_bot_ladder.bot_versions for select to authenticated using (owner_id = auth.uid());
drop policy if exists bot_versions_insert_own on app_bot_ladder.bot_versions;
create policy bot_versions_insert_own on app_bot_ladder.bot_versions for insert to authenticated
  with check (exists (select 1 from app_bot_ladder.bots b where b.id = bot_id and b.owner_id = auth.uid()));

drop policy if exists ladders_teacher_or_member on app_bot_ladder.ladders;
create policy ladders_teacher_or_member on app_bot_ladder.ladders for select to authenticated
  using (owner_id = auth.uid() or exists (select 1 from app_bot_ladder.ladder_members m where m.ladder_id = ladders.id and m.user_id = auth.uid()));
drop policy if exists ladders_teacher_rename on app_bot_ladder.ladders;
create policy ladders_teacher_rename on app_bot_ladder.ladders for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists ladder_members_own on app_bot_ladder.ladder_members;
create policy ladder_members_own on app_bot_ladder.ladder_members for select to authenticated using (user_id = auth.uid());

drop policy if exists entries_own on app_bot_ladder.entries;
create policy entries_own on app_bot_ladder.entries for select to authenticated using (owner_id = auth.uid());

drop policy if exists saved_replays_own on app_bot_ladder.saved_replays;
create policy saved_replays_own on app_bot_ladder.saved_replays for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists visits_own on app_bot_ladder.visits;
create policy visits_own on app_bot_ladder.visits for select to authenticated using (user_id = auth.uid());

-- rounds, matches, replays and runner_keys have no policy: only the functions below reach them.

-- Table privileges for signed-in people, narrower than the template's "all":
-- a write the app never makes is refused with "permission denied" rather than
-- passing row level security as a silent no-op (build/DECISIONS.md).
revoke all on all tables in schema app_bot_ladder from anon, authenticated;
grant usage on schema app_bot_ladder to anon, authenticated;
grant select, insert, update, delete on app_bot_ladder.players to authenticated;
grant select, delete on app_bot_ladder.bots to authenticated;
grant insert (name, share_source), update (name, share_source) on app_bot_ladder.bots to authenticated;
grant select, insert on app_bot_ladder.bot_versions to authenticated;
grant select on app_bot_ladder.ladders to authenticated;
grant update (name) on app_bot_ladder.ladders to authenticated;
grant select on app_bot_ladder.ladder_members to authenticated;
grant select on app_bot_ladder.entries to authenticated;
grant select, insert, delete on app_bot_ladder.saved_replays to authenticated;
grant update (label) on app_bot_ladder.saved_replays to authenticated;
grant select on app_bot_ladder.visits to authenticated;

-- ---- Triggers: column guards and limits ----------------------------------------

-- The triggers tell the page (current_user is authenticated or anon) from the
-- functions below, which run as the schema's owner. They run as the caller, so
-- they call no other function of this schema (none is granted to the page).
create or replace function app_bot_ladder.bots_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  n integer;
begin
  if not current_user in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.owner_id := auth.uid();
    new.house_key := null;
    new.track := null;
    new.agent_note := null;
    new.created_at := now();
    perform pg_advisory_xact_lock(hashtextextended('bot-ladder:bots:' || new.owner_id::text, 0));
    select count(*) into n from app_bot_ladder.bots where owner_id = new.owner_id;
    if n >= 10 then
      raise exception 'You can have at most 10 bots' using errcode = 'P0001';
    end if;
    return new;
  end if;
  -- An update from the page changes the name and "Share source" only.
  if new.id is distinct from old.id or new.owner_id is distinct from old.owner_id or new.house_key is distinct from old.house_key
     or new.track is distinct from old.track or new.agent_note is distinct from old.agent_note or new.created_at is distinct from old.created_at then
    raise exception 'Only the name and Share source of a bot can be changed' using errcode = '42501';
  end if;
  return new;
end
$$;
drop trigger if exists bots_guard on app_bot_ladder.bots;
create trigger bots_guard before insert or update on app_bot_ladder.bots for each row execute function app_bot_ladder.bots_guard();

create or replace function app_bot_ladder.versions_fill() returns trigger
language plpgsql set search_path = '' as $$
declare
  b app_bot_ladder.bots;
  n integer;
begin
  select * into b from app_bot_ladder.bots where id = new.bot_id for update;
  if b.id is null then
    raise exception 'No such bot' using errcode = 'P0002';
  end if;
  new.owner_id := b.owner_id;
  new.version := coalesce((select max(version) from app_bot_ladder.bot_versions where bot_id = new.bot_id), 0) + 1;
  new.source_sha256 := case when new.source is null then null else encode(sha256(convert_to(new.source, 'UTF8')), 'hex') end;
  new.created_at := now();
  if current_user in ('authenticated', 'anon') then
    if b.house_key is not null or new.source is null then
      raise exception 'A version needs a source' using errcode = '42501';
    end if;
    if new.version > 100 then
      raise exception 'A bot can have at most 100 versions' using errcode = 'P0001';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('bot-ladder:versions:' || b.owner_id::text, 0));
    select count(*) into n from app_bot_ladder.bot_versions where owner_id = b.owner_id and created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc';
    if n >= 20 then
      raise exception 'You can save at most 20 new versions a day' using errcode = 'P0001';
    end if;
  end if;
  return new;
end
$$;
drop trigger if exists versions_fill on app_bot_ladder.bot_versions;
create trigger versions_fill before insert on app_bot_ladder.bot_versions for each row execute function app_bot_ladder.versions_fill();

create or replace function app_bot_ladder.entries_limits() returns trigger
language plpgsql set search_path = '' as $$
declare
  n integer;
begin
  if new.status not in ('pending', 'active') or new.owner_id is null then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('bot-ladder:entries:' || new.ladder_id::text, 0));
  select count(*) into n from app_bot_ladder.entries
    where ladder_id = new.ladder_id and owner_id = new.owner_id and status in ('pending', 'active') and id <> new.id;
  if n >= 3 then
    raise exception 'You can have at most 3 entries in a ladder' using errcode = 'P0001';
  end if;
  -- House anchors (owner_id null) are not counted.
  select count(*) into n from app_bot_ladder.entries
    where ladder_id = new.ladder_id and owner_id is not null and status in ('pending', 'active') and id <> new.id;
  if n >= 16 then
    raise exception 'This ladder is full' using errcode = 'P0001';
  end if;
  return new;
end
$$;
drop trigger if exists entries_limits on app_bot_ladder.entries;
create trigger entries_limits before insert or update of status on app_bot_ladder.entries for each row execute function app_bot_ladder.entries_limits();

create or replace function app_bot_ladder.saved_replays_limit() returns trigger
language plpgsql set search_path = '' as $$
declare
  n integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('bot-ladder:saved:' || new.user_id::text, 0));
  select count(*) into n from app_bot_ladder.saved_replays where user_id = new.user_id;
  if n >= 50 then
    raise exception 'You can keep at most 50 saved replays' using errcode = 'P0001';
  end if;
  return new;
end
$$;
drop trigger if exists saved_replays_limit on app_bot_ladder.saved_replays;
create trigger saved_replays_limit before insert on app_bot_ladder.saved_replays for each row execute function app_bot_ladder.saved_replays_limit();

-- ---- Helpers (no grant: only the functions below call them) ---------------------

create or replace function app_bot_ladder.round_status(status text, heartbeat_at timestamptz) returns text
language sql stable set search_path = '' as $$
  -- A running round with no heartbeat for 10 minutes reads as failed (AC-55).
  select case when status = 'running' and heartbeat_at < now() - interval '10 minutes' then 'failed' else status end
$$;

create or replace function app_bot_ladder.key_ok(p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_key is not null and octet_length(p_key) between 16 and 256 and exists (
    select 1 from app_bot_ladder.runner_keys k
    where k.revoked_at is null and k.key_sha256 = encode(sha256(convert_to(p_key, 'UTF8')), 'hex'))
$$;

create or replace function app_bot_ladder.require_key(p_key text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app_bot_ladder.key_ok(p_key) then
    raise exception 'invalid runner key' using errcode = '28000';
  end if;
end
$$;

create or replace function app_bot_ladder.is_member(p_ladder uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app_bot_ladder.ladder_members m where m.ladder_id = p_ladder and m.user_id = auth.uid())
$$;

-- A public ladder is open to anyone; a class ladder to its members. Anything else is "Not found".
create or replace function app_bot_ladder.require_view(p_ladder uuid) returns app_bot_ladder.ladders
language plpgsql stable security definer set search_path = '' as $$
declare
  l app_bot_ladder.ladders;
begin
  select * into l from app_bot_ladder.ladders where id = p_ladder;
  if l.id is null or (l.kind = 'class' and not app_bot_ladder.is_member(l.id)) then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  return l;
end
$$;

-- What require_view allows, and an admin on any ladder (to read a class ladder's standings and matches for moderation, AC-72).
create or replace function app_bot_ladder.require_read(p_ladder uuid) returns app_bot_ladder.ladders
language plpgsql stable security definer set search_path = '' as $$
declare
  l app_bot_ladder.ladders;
begin
  select * into l from app_bot_ladder.ladders where id = p_ladder;
  if l.id is not null and app_bot_ladder.is_admin() then
    return l;
  end if;
  return app_bot_ladder.require_view(p_ladder);
end
$$;

create or replace function app_bot_ladder.require_teacher(p_ladder uuid) returns app_bot_ladder.ladders
language plpgsql stable security definer set search_path = '' as $$
declare
  l app_bot_ladder.ladders;
begin
  select * into l from app_bot_ladder.ladders where id = p_ladder;
  if l.id is null or l.kind <> 'class' or l.owner_id is distinct from auth.uid() then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  return l;
end
$$;

create or replace function app_bot_ladder.require_user() returns uuid
language plpgsql stable set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  return auth.uid();
end
$$;

-- An 8-character join code without look-alike characters (no 0, O, 1, I or L).
create or replace function app_bot_ladder.new_join_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  code text;
  bytes bytea;
begin
  loop
    -- gen_random_uuid() draws from the system's secure random source; Postgres's plain random number function does not.
    bytes := uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid());
    code := '';
    -- 31 characters: only a byte below 248 (8 times 31) is used, so every character is equally likely;
    -- bytes 6 and 8 of a version-4 uuid hold its fixed version and variant bits and are skipped.
    for i in 0..31 loop
      exit when length(code) = 8;
      if i % 16 not in (6, 8) and get_byte(bytes, i) < 248 then
        code := code || substr(alphabet, 1 + (get_byte(bytes, i) % 31), 1);
      end if;
    end loop;
    continue when length(code) < 8;
    exit when not exists (select 1 from app_bot_ladder.ladders where join_code = code);
  end loop;
  return code;
end
$$;

create or replace function app_bot_ladder.add_anchors(p_ladder uuid) returns void
language sql volatile security definer set search_path = '' as $$
  insert into app_bot_ladder.entries (ladder_id, bot_id, version_id, owner_id, status)
  select p_ladder, b.id, v.id, null, 'active'
  from app_bot_ladder.bots b join app_bot_ladder.bot_versions v on v.bot_id = b.id and v.version = 1
  where b.house_key in ('rusher', 'turtler', 'scout')
    and not exists (select 1 from app_bot_ladder.entries e where e.ladder_id = p_ladder and e.bot_id = b.id)
$$;

-- ---- Visitor functions (anon and authenticated) ----------------------------------

create or replace function app_bot_ladder.public_ladders() returns table (id uuid, track text, name text)
language sql stable security definer set search_path = '' as $$
  select l.id, l.track, l.name from app_bot_ladder.ladders l where l.kind = 'public' order by l.track
$$;

create or replace function app_bot_ladder.house_bots() returns table (house_key text, name text, version_id uuid)
language sql stable security definer set search_path = '' as $$
  select b.house_key, b.name, v.id from app_bot_ladder.bots b join app_bot_ladder.bot_versions v on v.bot_id = b.id
  where b.house_key is not null order by b.house_key, v.version
$$;

-- The standings of one ladder, for the two functions below (no grant).
create or replace function app_bot_ladder.standings_of(p_ladder uuid)
returns table (rank bigint, entry_id uuid, status text, handle text, bot_name text, version integer, rating numeric, wins integer, draws integer, losses integer, rounds integer, agent_note text, house boolean, bot_id uuid, version_id uuid)
language sql stable security definer set search_path = '' as $$
  select rank() over (order by e.rating desc), e.id, e.status, p.handle, b.name, v.version, e.rating, e.wins, e.draws, e.losses, e.rounds,
    case when b.track = 'agent' then b.agent_note else null end, b.house_key is not null, b.id, v.id
  from app_bot_ladder.entries e
  join app_bot_ladder.bots b on b.id = e.bot_id
  join app_bot_ladder.bot_versions v on v.id = e.version_id
  left join app_bot_ladder.players p on p.user_id = b.owner_id
  where e.ladder_id = p_ladder and e.status in ('pending', 'active')
  order by e.rating desc, e.created_at, b.name, e.id
$$;

create or replace function app_bot_ladder.public_standings(p_track text)
returns table (rank bigint, entry_id uuid, status text, handle text, bot_name text, version integer, rating numeric, wins integer, draws integer, losses integer, rounds integer, agent_note text, house boolean, bot_id uuid, version_id uuid)
language sql stable security definer set search_path = '' as $$
  -- In standings_of's own order (rating, then the entry's age: D-13), the same as class_standings (R1.2-4).
  select s.rank, s.entry_id, s.status, s.handle, s.bot_name, s.version, s.rating, s.wins, s.draws, s.losses, s.rounds, s.agent_note, s.house, s.bot_id, s.version_id
  from app_bot_ladder.ladders l,
    app_bot_ladder.standings_of(l.id) with ordinality as s(rank, entry_id, status, handle, bot_name, version, rating, wins, draws, losses, rounds, agent_note, house, bot_id, version_id, ord)
  where l.kind = 'public' and l.track = p_track
  order by s.ord
$$;

create or replace function app_bot_ladder.ladder_matches(p_ladder uuid, p_bot uuid default null)
returns table (match_id uuid, round_id uuid, map_id text, seed bigint, a_side_first boolean, winner text, ticks integer, forfeit text,
  a_bot text, a_handle text, b_bot text, b_handle text, created_at timestamptz, has_replay boolean, a_bot_id uuid, b_bot_id uuid)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform app_bot_ladder.require_read(p_ladder);
  return query
    select m.id, m.round_id, m.map_id, m.seed, m.a_side_first, m.winner, m.ticks, m.forfeit,
      ba.name, pa.handle, bb.name, pb.handle, m.created_at, exists (select 1 from app_bot_ladder.replays r where r.match_id = m.id), ba.id, bb.id
    from app_bot_ladder.matches m
    join app_bot_ladder.bot_versions va on va.id = m.a_version_id join app_bot_ladder.bots ba on ba.id = va.bot_id
    join app_bot_ladder.bot_versions vb on vb.id = m.b_version_id join app_bot_ladder.bots bb on bb.id = vb.bot_id
    left join app_bot_ladder.players pa on pa.user_id = ba.owner_id
    left join app_bot_ladder.players pb on pb.user_id = bb.owner_id
    where m.ladder_id = p_ladder and (p_bot is null or ba.id = p_bot or bb.id = p_bot)
    order by m.created_at desc, m.id
    limit 500;
end
$$;

-- A match's replay, or null when it is no longer kept (AC-56); "Not found" for a class ladder's non-member.
create or replace function app_bot_ladder.match_replay(p_match uuid) returns json
language plpgsql stable security definer set search_path = '' as $$
declare
  l uuid;
  r json;
begin
  select m.ladder_id into l from app_bot_ladder.matches m where m.id = p_match;
  if l is null then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  perform app_bot_ladder.require_read(l);
  select x.replay into r from app_bot_ladder.replays x where x.match_id = p_match;
  return r;
end
$$;

-- ---- Signed-in functions -----------------------------------------------------

create or replace function app_bot_ladder.bot_source(p_version uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := app_bot_ladder.require_user();
  v app_bot_ladder.bot_versions;
  b app_bot_ladder.bots;
begin
  select * into v from app_bot_ladder.bot_versions where id = p_version;
  select * into b from app_bot_ladder.bots where id = v.bot_id;
  if v.id is null or b.house_key is not null then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  if b.owner_id = uid or b.share_source or exists (
    select 1 from app_bot_ladder.entries e join app_bot_ladder.ladders l on l.id = e.ladder_id
    where e.version_id = v.id and e.status <> 'withdrawn' and l.kind = 'class' and l.owner_id = uid) then
    return v.source;
  end if;
  raise exception 'Not found' using errcode = 'P0002';
end
$$;

create or replace function app_bot_ladder.ladder_rounds(p_ladder uuid)
returns table (id uuid, status text, total integer, done integer, started_at timestamptz, finished_at timestamptz, note text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform app_bot_ladder.require_user();
  perform app_bot_ladder.require_read(p_ladder);
  return query select r.id, app_bot_ladder.round_status(r.status, r.heartbeat_at), r.total, r.done, r.started_at, r.finished_at, r.note
    from app_bot_ladder.rounds r where r.ladder_id = p_ladder order by r.started_at desc limit 50;
end
$$;

create or replace function app_bot_ladder.class_standings(p_ladder uuid)
returns table (rank bigint, entry_id uuid, status text, handle text, bot_name text, version integer, rating numeric, wins integer, draws integer, losses integer, rounds integer, agent_note text, house boolean, bot_id uuid, version_id uuid)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  l app_bot_ladder.ladders;
begin
  perform app_bot_ladder.require_user();
  l := app_bot_ladder.require_read(p_ladder);
  if l.kind <> 'class' then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  return query select * from app_bot_ladder.standings_of(p_ladder);
end
$$;

create or replace function app_bot_ladder.enter_ladder(p_ladder uuid, p_version uuid, p_note text default null) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := app_bot_ladder.require_user();
  l app_bot_ladder.ladders;
  v app_bot_ladder.bot_versions;
  b app_bot_ladder.bots;
  old_entry uuid;
  new_id uuid;
begin
  select * into v from app_bot_ladder.bot_versions where id = p_version;
  select * into b from app_bot_ladder.bots where id = v.bot_id for update;
  if v.id is null or b.owner_id is distinct from uid then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  l := app_bot_ladder.require_view(p_ladder);
  if l.kind = 'public' then
    -- A bot is in one track only: the first public entry fixes it.
    if b.track is not null and b.track <> l.track then
      raise exception 'A bot is in one track only' using errcode = 'P0001';
    end if;
    if l.track = 'agent' then
      if p_note is null or char_length(btrim(p_note)) = 0 or char_length(p_note) > 500 then
        raise exception 'An agent bot needs a note of at most 500 characters' using errcode = 'P0001';
      end if;
      update app_bot_ladder.bots set track = 'agent', agent_note = p_note where id = b.id;
    elsif b.track is null then
      update app_bot_ladder.bots set track = 'human' where id = b.id;
    end if;
  end if;
  select e.id into old_entry from app_bot_ladder.entries e
    where e.ladder_id = l.id and e.bot_id = b.id and e.status in ('pending', 'active') and e.version_id = v.id;
  if old_entry is not null then
    raise exception 'This version is already entered' using errcode = 'P0001';
  end if;
  -- A rejected version is not scheduled again until its owner enters a new one (AC-52). The reason stays when the
  -- entry is later withdrawn (by its owner, the teacher or an admin), so the refusal keys on it too (R1.1-10).
  if exists (select 1 from app_bot_ladder.entries e where e.ladder_id = l.id and e.version_id = v.id
             and (e.status = 'rejected' or e.reject_reason is not null)) then
    raise exception 'This version was rejected in this ladder: enter a new version' using errcode = 'P0001';
  end if;
  -- Entering a newer version withdraws the old entry; the new one starts at 1000 (AC-64).
  update app_bot_ladder.entries set status = 'withdrawn', changed_at = now()
    where ladder_id = l.id and bot_id = b.id and status in ('pending', 'active');
  insert into app_bot_ladder.entries (ladder_id, bot_id, version_id, owner_id, status)
    values (l.id, b.id, v.id, uid, 'pending') returning id into new_id;
  return new_id;
end
$$;

create or replace function app_bot_ladder.withdraw_entry(p_entry uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := app_bot_ladder.require_user();
  e app_bot_ladder.entries;
begin
  select * into e from app_bot_ladder.entries where id = p_entry;
  -- An entry with no owner is a house anchor: no one withdraws it (owner_id is null, and a null must not pass the test below).
  if e.id is null or e.owner_id is null
     or not (e.owner_id = uid or exists (select 1 from app_bot_ladder.ladders l where l.id = e.ladder_id and l.kind = 'class' and l.owner_id = uid)) then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  update app_bot_ladder.entries set status = 'withdrawn', changed_at = now() where id = p_entry and status <> 'withdrawn';
end
$$;

create or replace function app_bot_ladder.create_class_ladder(p_name text) returns table (ladder_id uuid, join_code text)
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare
  uid uuid := app_bot_ladder.require_user();
  n integer;
  code text;
  lid uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('bot-ladder:teach:' || uid::text, 0));
  select count(*) into n from app_bot_ladder.ladders l where l.owner_id = uid;
  if n >= 5 then
    raise exception 'You can teach at most 5 class ladders' using errcode = 'P0001';
  end if;
  if p_name is null or char_length(btrim(p_name)) < 3 or char_length(btrim(p_name)) > 60 then
    raise exception 'A class ladder name is 3 to 60 characters' using errcode = 'P0001';
  end if;
  code := app_bot_ladder.new_join_code();
  insert into app_bot_ladder.ladders (kind, name, owner_id, join_code) values ('class', btrim(p_name), uid, code) returning id into lid;
  insert into app_bot_ladder.ladder_members (ladder_id, user_id, role) values (lid, uid, 'teacher');
  perform app_bot_ladder.add_anchors(lid);
  return query select lid, code;
end
$$;

create or replace function app_bot_ladder.join_ladder(p_code text) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := app_bot_ladder.require_user();
  lid uuid;
begin
  select l.id into lid from app_bot_ladder.ladders l where l.kind = 'class' and l.join_code = upper(btrim(coalesce(p_code, '')));
  if lid is null then
    raise exception 'No ladder has that code' using errcode = 'P0002';
  end if;
  insert into app_bot_ladder.ladder_members (ladder_id, user_id, role) values (lid, uid, 'student') on conflict do nothing;
  return lid;
end
$$;

create or replace function app_bot_ladder.rotate_code(p_ladder uuid) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  code text;
begin
  perform app_bot_ladder.require_user();
  perform app_bot_ladder.require_teacher(p_ladder);
  code := app_bot_ladder.new_join_code();
  update app_bot_ladder.ladders set join_code = code where id = p_ladder;
  return code;
end
$$;

create or replace function app_bot_ladder.delete_class_ladder(p_ladder uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform app_bot_ladder.require_user();
  perform app_bot_ladder.require_teacher(p_ladder);
  -- Its entries, rounds, matches, replays and memberships go by cascade; the bots stay with their owners.
  delete from app_bot_ladder.ladders where id = p_ladder;
end
$$;

create or replace function app_bot_ladder.class_members(p_ladder uuid)
returns table (user_id uuid, handle text, role text, joined_at timestamptz, entries integer)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform app_bot_ladder.require_user();
  perform app_bot_ladder.require_teacher(p_ladder);
  return query select m.user_id, p.handle, m.role, m.joined_at,
      (select count(*)::int from app_bot_ladder.entries e where e.ladder_id = p_ladder and e.owner_id = m.user_id and e.status in ('pending', 'active'))
    from app_bot_ladder.ladder_members m left join app_bot_ladder.players p on p.user_id = m.user_id
    where m.ladder_id = p_ladder order by m.role desc, m.joined_at;
end
$$;

create or replace function app_bot_ladder.remove_member(p_ladder uuid, p_user uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  l app_bot_ladder.ladders;
begin
  perform app_bot_ladder.require_user();
  l := app_bot_ladder.require_teacher(p_ladder);
  if p_user = l.owner_id then
    raise exception 'The teacher cannot be removed' using errcode = 'P0001';
  end if;
  update app_bot_ladder.entries set status = 'withdrawn', changed_at = now() where ladder_id = p_ladder and owner_id = p_user and status in ('pending', 'active');
  delete from app_bot_ladder.ladder_members where ladder_id = p_ladder and user_id = p_user;
end
$$;

-- The first and last time a person used the app; last_seen moves at most once an hour (AC-73).
create or replace function app_bot_ladder.touch_visit() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := app_bot_ladder.require_user();
begin
  insert into app_bot_ladder.visits as v (user_id, first_seen, last_seen) values (uid, now(), now())
  on conflict (user_id) do update set last_seen = now() where v.last_seen < now() - interval '1 hour';
end
$$;

-- "Delete all my data" (AC-37): everything of the person's in this app, in one transaction; the account stays.
create or replace function app_bot_ladder.delete_my_data() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := app_bot_ladder.require_user();
begin
  delete from app_bot_ladder.ladders where owner_id = uid;
  delete from app_bot_ladder.bots where owner_id = uid;
  delete from app_bot_ladder.saved_replays where user_id = uid;
  delete from app_bot_ladder.ladder_members where user_id = uid;
  delete from app_bot_ladder.visits where user_id = uid;
  delete from app_bot_ladder.players where user_id = uid;
end
$$;

-- ---- Admin functions (each refuses a non-admin itself) ------------------------------

create or replace function app_bot_ladder.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (select 1 from platform.admins a where a.user_id = auth.uid())
$$;

create or replace function app_bot_ladder.require_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app_bot_ladder.is_admin() then
    raise exception 'permission denied' using errcode = '42501';
  end if;
end
$$;

create or replace function app_bot_ladder.admin_users()
returns table (user_id uuid, email text, handle text, first_seen timestamptz, last_seen timestamptz, bots integer, entries integer)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform app_bot_ladder.require_admin();
  return query select v.user_id, u.email::text, p.handle, v.first_seen, v.last_seen,
      (select count(*)::int from app_bot_ladder.bots b where b.owner_id = v.user_id),
      (select count(*)::int from app_bot_ladder.entries e where e.owner_id = v.user_id and e.status in ('pending', 'active'))
    from app_bot_ladder.visits v join auth.users u on u.id = v.user_id left join app_bot_ladder.players p on p.user_id = v.user_id
    order by v.first_seen desc limit 2000;
end
$$;

create or replace function app_bot_ladder.admin_ladders()
returns table (ladder_id uuid, kind text, track text, name text, teacher text, entries integer,
  last_round uuid, last_status text, last_done integer, last_total integer, last_note text, last_started_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform app_bot_ladder.require_admin();
  return query select l.id, l.kind, l.track, l.name, p.handle,
      (select count(*)::int from app_bot_ladder.entries e where e.ladder_id = l.id and e.owner_id is not null and e.status in ('pending', 'active')),
      r.id, app_bot_ladder.round_status(r.status, r.heartbeat_at), r.done, r.total, r.note, r.started_at
    from app_bot_ladder.ladders l
    left join app_bot_ladder.players p on p.user_id = l.owner_id
    left join lateral (select * from app_bot_ladder.rounds x where x.ladder_id = l.id order by x.started_at desc limit 1) r on true
    order by l.kind desc, l.created_at;
end
$$;

-- Moderation without a production SQL write: clear a handle, withdraw an entry, blank an agent note, rename a bot.
create or replace function app_bot_ladder.admin_hide(p_kind text, p_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform app_bot_ladder.require_admin();
  if p_kind = 'handle' then
    update app_bot_ladder.players set handle = null where user_id = p_id;
  elsif p_kind = 'entry' then
    -- A house anchor is not withdrawn by anyone, an admin included: nothing brings it back (D-22).
    if exists (select 1 from app_bot_ladder.entries where id = p_id and owner_id is null) then
      raise exception 'A house anchor is not withdrawn' using errcode = 'P0001';
    end if;
    update app_bot_ladder.entries set status = 'withdrawn', changed_at = now() where id = p_id;
  elsif p_kind = 'note' then
    update app_bot_ladder.bots set agent_note = '' where id = p_id;
  elsif p_kind = 'bot_name' then
    update app_bot_ladder.bots set name = 'Renamed bot' where id = p_id;
  else
    raise exception 'Unknown kind' using errcode = 'P0001';
  end if;
end
$$;

-- Stores the hub's runner key as its SHA-256 only, and revokes every older key (AC-57, AC-72).
create or replace function app_bot_ladder.register_runner_key(p_sha256 text) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform app_bot_ladder.require_admin();
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'A runner key hash is 64 lower-case hex digits' using errcode = 'P0001';
  end if;
  update app_bot_ladder.runner_keys set revoked_at = now() where revoked_at is null;
  insert into app_bot_ladder.runner_keys (key_sha256) values (p_sha256);
end
$$;

-- ---- The hub's four runner-key functions (called as anon, with the key) --------------

create or replace function app_bot_ladder.start_round_with_key(p_key text, p_ladder uuid, p_total integer default 0) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  rid uuid;
  ids uuid[];
begin
  perform app_bot_ladder.require_key(p_key);
  perform 1 from app_bot_ladder.ladders where id = p_ladder for update;
  if not found then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from app_bot_ladder.rounds r where r.ladder_id = p_ladder and app_bot_ladder.round_status(r.status, r.heartbeat_at) = 'running') then
    raise exception 'A round is running for this ladder' using errcode = '55006';
  end if;
  -- A round that stopped without a heartbeat is failed; its matches stay and no rating changed (AC-55).
  update app_bot_ladder.rounds set status = 'failed', note = coalesce(note, 'No heartbeat for 10 minutes')
    where ladder_id = p_ladder and status = 'running';
  select coalesce(array_agg(e.id order by e.id), '{}') into ids from app_bot_ladder.entries e where e.ladder_id = p_ladder and e.status in ('pending', 'active');
  insert into app_bot_ladder.rounds (ladder_id, status, total, entry_ids) values (p_ladder, 'running', greatest(0, coalesce(p_total, 0)), ids) returning id into rid;
  return jsonb_build_object('round_id', rid, 'entries', coalesce((
    select jsonb_agg(jsonb_build_object('entry_id', e.id, 'version_id', e.version_id, 'rating', e.rating, 'wins', e.wins, 'draws', e.draws,
        'losses', e.losses, 'rounds', e.rounds, 'house_key', b.house_key, 'source', v.source) order by e.id)
    from app_bot_ladder.entries e join app_bot_ladder.bots b on b.id = e.bot_id join app_bot_ladder.bot_versions v on v.id = e.version_id
    where e.id = any(ids)), '[]'::jsonb));
end
$$;

create or replace function app_bot_ladder.record_match_with_key(p_key text, p_round uuid, p_a_version uuid, p_b_version uuid, p_map text, p_seed bigint,
  p_a_side_first boolean, p_winner text, p_ticks integer, p_forfeit text, p_replay json) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  r app_bot_ladder.rounds;
  mid uuid;
begin
  perform app_bot_ladder.require_key(p_key);
  select * into r from app_bot_ladder.rounds where id = p_round for update;
  if r.id is null or app_bot_ladder.round_status(r.status, r.heartbeat_at) <> 'running' then
    raise exception 'This round is not running' using errcode = '55006';
  end if;
  -- A version deleted during the round: no row and no error that stops the round (S3-5 (b)).
  if not exists (select 1 from app_bot_ladder.bot_versions where id = p_a_version) or not exists (select 1 from app_bot_ladder.bot_versions where id = p_b_version) then
    return 'version gone';
  end if;
  begin
    insert into app_bot_ladder.matches (round_id, ladder_id, a_version_id, b_version_id, map_id, seed, a_side_first, winner, ticks, forfeit)
      values (p_round, r.ladder_id, p_a_version, p_b_version, p_map, p_seed, p_a_side_first, p_winner, p_ticks, p_forfeit)
      on conflict on constraint matches_once do nothing returning id into mid;
  exception when foreign_key_violation then
    -- Deleted between the check above and the insert.
    return 'version gone';
  end;
  if mid is null then
    return 'duplicate';
  end if;
  update app_bot_ladder.rounds set done = done + 1, heartbeat_at = now() where id = p_round;
  if p_replay is null then
    return 'stored without replay';
  end if;
  -- Over 100 KB as sent (a json parameter keeps the text): the match is kept with its result and no replay (AC-88).
  if octet_length(p_replay::text) > 102400 then
    return 'stored without replay';
  end if;
  insert into app_bot_ladder.replays (match_id, replay) values (mid, p_replay);
  return 'stored';
end
$$;

create or replace function app_bot_ladder.finish_round_with_key(p_key text, p_round uuid, p_results jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  r app_bot_ladder.rounds;
  item jsonb;
  e app_bot_ladder.entries;
  eid uuid;
  updated integer := 0;
  skipped integer := 0;
  rejected integer := 0;
begin
  perform app_bot_ladder.require_key(p_key);
  select * into r from app_bot_ladder.rounds where id = p_round for update;
  if r.id is null or app_bot_ladder.round_status(r.status, r.heartbeat_at) <> 'running' then
    raise exception 'This round is not running' using errcode = '55006';
  end if;
  if jsonb_typeof(p_results) is distinct from 'array' or jsonb_array_length(p_results) > 100 then
    raise exception 'Results are a list of at most 100 entries' using errcode = '22023';
  end if;
  -- Every listed entry that still exists must be one of the round's: checked for all before anything is stored.
  for item in select * from jsonb_array_elements(p_results) loop
    eid := (item ->> 'entry_id')::uuid;
    select * into e from app_bot_ladder.entries where id = eid;
    if e.id is not null and (e.ladder_id <> r.ladder_id or not (e.id = any(r.entry_ids))) then
      raise exception 'An entry is not in this round' using errcode = '22023';
    end if;
  end loop;
  for item in select * from jsonb_array_elements(p_results) loop
    eid := (item ->> 'entry_id')::uuid;
    select * into e from app_bot_ladder.entries where id = eid for update;
    if e.id is null then
      -- Deleted during the round (its bot or account went): skipped.
      skipped := skipped + 1;
      continue;
    end if;
    if item ? 'reject_reason' and item ->> 'reject_reason' is not null then
      update app_bot_ladder.entries set status = 'rejected', reject_reason = left(item ->> 'reject_reason', 200),
          rounds = coalesce((item ->> 'rounds')::int, rounds)
        where id = eid;
      rejected := rejected + 1;
    else
      if (item ->> 'rating')::numeric not between 0 and 100000 or (item ->> 'wins')::int < 0 or (item ->> 'draws')::int < 0
         or (item ->> 'losses')::int < 0 or (item ->> 'rounds')::int < 0 then
        raise exception 'A result is out of range' using errcode = '22023';
      end if;
      update app_bot_ladder.entries set rating = (item ->> 'rating')::numeric, wins = (item ->> 'wins')::int, draws = (item ->> 'draws')::int,
          losses = (item ->> 'losses')::int, rounds = (item ->> 'rounds')::int,
          status = case when status = 'pending' then 'active' else status end
        where id = eid;
      updated := updated + 1;
    end if;
  end loop;
  update app_bot_ladder.rounds set status = 'done', finished_at = now(), heartbeat_at = now() where id = p_round;
  -- Retention (AC-56): replays of rounds older than the ladder's latest 3 go; then at most 3,000 ladder replays in all.
  delete from app_bot_ladder.replays x using app_bot_ladder.matches m
    where x.match_id = m.id and m.ladder_id = r.ladder_id
      and m.round_id not in (select q.id from app_bot_ladder.rounds q where q.ladder_id = r.ladder_id order by q.started_at desc, q.id desc limit 3);
  delete from app_bot_ladder.replays x
    where x.match_id not in (select y.match_id from app_bot_ladder.replays y join app_bot_ladder.matches m on m.id = y.match_id order by m.created_at desc, m.id desc limit 3000);
  return jsonb_build_object('updated', updated, 'skipped', skipped, 'rejected', rejected);
end
$$;

create or replace function app_bot_ladder.due_ladders_with_key(p_key text)
returns table (ladder_id uuid, kind text, non_house_entries integer, last_change timestamptz, last_round timestamptz, day_matches integer, last_round_status text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform app_bot_ladder.require_key(p_key);
  return query select l.id, l.kind,
      (select count(*)::int from app_bot_ladder.entries e where e.ladder_id = l.id and e.owner_id is not null and e.status in ('pending', 'active')),
      (select max(e.changed_at) from app_bot_ladder.entries e where e.ladder_id = l.id and e.owner_id is not null),
      (select max(r.started_at) from app_bot_ladder.rounds r where r.ladder_id = l.id),
      (select count(*)::int from app_bot_ladder.matches m where m.ladder_id = l.id and m.created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'),
      -- The newest round's status as round_status reads it, so a failed round can be told from a finished one (AC-55, AC-57).
      (select app_bot_ladder.round_status(r.status, r.heartbeat_at) from app_bot_ladder.rounds r where r.ladder_id = l.id order by r.started_at desc, r.id desc limit 1)
    from app_bot_ladder.ladders l order by l.kind desc, l.created_at;
end
$$;

-- ---- Seeds: the two public ladders, the house bots and their anchors ----------------------

insert into app_bot_ladder.ladders (id, kind, track, name) values
  ('00000000-0000-4000-a000-000000000001', 'public', 'human', 'Human bots'),
  ('00000000-0000-4000-a000-000000000002', 'public', 'agent', 'Agent bots')
on conflict (id) do nothing;

insert into app_bot_ladder.bots (id, owner_id, house_key, name) values
  ('00000000-0000-4000-b000-000000000001', null, 'idle', 'Idle'),
  ('00000000-0000-4000-b000-000000000002', null, 'rusher', 'Rusher'),
  ('00000000-0000-4000-b000-000000000003', null, 'turtler', 'Turtler'),
  ('00000000-0000-4000-b000-000000000004', null, 'scout', 'Scout and counter')
on conflict (id) do nothing;

insert into app_bot_ladder.bot_versions (id, bot_id, source)
select v.id::uuid, v.bot::uuid, null from (values
  ('00000000-0000-4000-c000-000000000001', '00000000-0000-4000-b000-000000000001'),
  ('00000000-0000-4000-c000-000000000002', '00000000-0000-4000-b000-000000000002'),
  ('00000000-0000-4000-c000-000000000003', '00000000-0000-4000-b000-000000000003'),
  ('00000000-0000-4000-c000-000000000004', '00000000-0000-4000-b000-000000000004')) as v(id, bot)
where not exists (select 1 from app_bot_ladder.bot_versions x where x.id = v.id::uuid);

select app_bot_ladder.add_anchors('00000000-0000-4000-a000-000000000001');
select app_bot_ladder.add_anchors('00000000-0000-4000-a000-000000000002');

-- ---- Grants on functions --------------------------------------------------------------

revoke all on all functions in schema app_bot_ladder from public, anon, authenticated;
-- The visitor functions: anyone, signed in or not.
grant execute on function app_bot_ladder.public_ladders(), app_bot_ladder.house_bots(), app_bot_ladder.public_standings(text),
  app_bot_ladder.ladder_matches(uuid, uuid), app_bot_ladder.match_replay(uuid) to anon, authenticated;
-- The hub's runner-key functions: anon only (the hub's requests carry the anon key).
grant execute on function app_bot_ladder.start_round_with_key(text, uuid, integer), app_bot_ladder.record_match_with_key(text, uuid, uuid, uuid, text, bigint, boolean, text, integer, text, json),
  app_bot_ladder.finish_round_with_key(text, uuid, jsonb), app_bot_ladder.due_ladders_with_key(text) to anon;
-- The signed-in functions, and the admin ones (which refuse a non-admin themselves).
grant execute on function app_bot_ladder.bot_source(uuid), app_bot_ladder.ladder_rounds(uuid), app_bot_ladder.class_standings(uuid),
  app_bot_ladder.enter_ladder(uuid, uuid, text), app_bot_ladder.withdraw_entry(uuid), app_bot_ladder.create_class_ladder(text),
  app_bot_ladder.join_ladder(text), app_bot_ladder.rotate_code(uuid), app_bot_ladder.delete_class_ladder(uuid),
  app_bot_ladder.class_members(uuid), app_bot_ladder.remove_member(uuid, uuid), app_bot_ladder.touch_visit(), app_bot_ladder.delete_my_data(),
  app_bot_ladder.is_admin(), app_bot_ladder.admin_users(), app_bot_ladder.admin_ladders(), app_bot_ladder.admin_hide(text, uuid),
  app_bot_ladder.register_runner_key(text) to authenticated;
-- The trigger functions and helpers above are granted to no one: triggers and the functions call them as the owner.
