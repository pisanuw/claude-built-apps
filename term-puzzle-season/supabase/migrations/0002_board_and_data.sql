-- Term Puzzle Season: the second and last planned migration (milestone 3). Functions only, in app_term_puzzle_season:
-- no table, column, index, constraint, trigger or policy is added or changed. The owner's yes to it is in the ledger
-- (decisions/2026-12.md, 2026-12-12T18:41Z). Applied by the Deploy workflow after 0001; written to run twice.
--
-- What it adds (SPEC section 5, "Functions", 0002):
--   * the board: season_board (members and the organiser), season_stats (the organiser), the share link (set_share,
--     share_code_of, and shared_board for anon);
--   * people and groups: remove_member, leave_group, new_join_code;
--   * a person's data: export_my_data, delete_my_data;
--   * retention: purge_expired (anon and signed-in: no argument, counts only, acts only on groups that are due);
--   * the admin panel: is_admin, require_admin (helper), admin_users, admin_groups;
--   * puzzle_phase, a read-only "is this puzzle open" for the puzzle page (D-56, a DEVIATION: not in section 5's list).
-- What it replaces (the same signatures, so grants and triggers stay as 0001 made them):
--   * record_answer holds the member row while it judges and stores an answer (review R3.1-2, D-75);
--   * pool_status also returns next_idx, the index after the highest stored one (review R1.2-2 (b));
--   * the four trigger functions: a caller who does not own the parent is left to row level security before any lock
--     or count (TR-tps-5); a puzzle's times must be finite (TR-tps-9); an upload's text has a budget (TR-tps-1, D-57).
--
-- Every function is security definer with an empty search_path and schema-qualified names, takes the person from
-- auth.uid() and returns refusals as { ok: false, code }.

-- ---------------------------------------------------------------------------------------------------------------
-- The trigger functions of 0001, replaced
-- ---------------------------------------------------------------------------------------------------------------

-- True when the signed-in caller is not the organiser of the group: the triggers then leave the row to row level
-- security, which refuses it, without taking a lock or telling a count (TR-tps-5). A call with no signed-in person
-- (the database owner, the migration role) is checked as before.
create or replace function app_term_puzzle_season.not_owner_of_group(p_group uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and not exists (
    select 1 from app_term_puzzle_season.groups g where g.id = p_group and g.user_id = auth.uid()
  )
$$;

create or replace function app_term_puzzle_season.tg_seasons_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if app_term_puzzle_season.not_owner_of_group(new.group_id) then
    return new;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tps-seasons:' || new.group_id::text, 0));
  if (select count(*) from app_term_puzzle_season.seasons s where s.group_id = new.group_id) >= 5 then
    raise exception 'too_many_seasons' using errcode = '23514', detail = 'A group can have 5 seasons.';
  end if;
  return new;
end $$;

-- The upload budget (TR-tps-1, D-57 as amended in round 2): input text only under a puzzle of the organiser's own, at
-- most 2 MB of it a puzzle, and at most 60 such puzzles of one organiser holding text at a time (two full seasons of
-- 30), so one account stores at most about 120 MB of uploads. The count is of puzzles that still hold text, so the purge
-- (which deletes the inputs) and "Remove inputs" free it, and a season may be made of 30 puzzles of the organiser's own.
-- It is checked where text first goes into a puzzle (tg_pool_limit, under the organiser's lock), not when the empty
-- puzzle is made, so empty puzzles made first and filled later count too. The numbers are this file's alone: no
-- limits.json key holds them, because the page never checks them before the database does.
create or replace function app_term_puzzle_season.uploads_full(p_owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select count(*) from app_term_puzzle_season.groups g
            join app_term_puzzle_season.seasons s on s.group_id = g.id
            join app_term_puzzle_season.season_puzzles sp on sp.season_id = s.id
          where g.user_id = p_owner
            and exists (select 1 from app_term_puzzle_season.pool p where p.season_puzzle_id = sp.id and p.input_text is not null)) >= 60
$$;

create or replace function app_term_puzzle_season.tg_season_puzzles_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  gid uuid;
begin
  select s.group_id into gid from app_term_puzzle_season.seasons s where s.id = new.season_id;
  if app_term_puzzle_season.not_owner_of_group(gid) then
    return new;
  end if;
  -- A time of infinity would make every page of the group fail and the season never end (TR-tps-9).
  if not (pg_catalog.isfinite(new.open_at) and pg_catalog.isfinite(new.close_at)) then
    raise exception 'bad_times' using errcode = '23514', detail = 'A puzzle must open and close at real times.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tps-puzzles:' || new.season_id::text, 0));
  if (select count(*) from app_term_puzzle_season.season_puzzles p where p.season_id = new.season_id) >= 30 then
    raise exception 'too_many_puzzles' using errcode = '23514', detail = 'A season can have 30 puzzles.';
  end if;
  return new;
end $$;

create or replace function app_term_puzzle_season.tg_season_puzzles_identity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  gid uuid;
begin
  select s.group_id into gid from app_term_puzzle_season.seasons s where s.id = old.season_id;
  if app_term_puzzle_season.not_owner_of_group(gid) then
    return new;
  end if;
  if not (pg_catalog.isfinite(new.open_at) and pg_catalog.isfinite(new.close_at)) then
    raise exception 'bad_times' using errcode = '23514', detail = 'A puzzle must open and close at real times.';
  end if;
  if (new.kind, new.puzzle_key, new.stages) is distinct from (old.kind, old.puzzle_key, old.stages)
     and exists (select 1 from app_term_puzzle_season.pool p where p.season_puzzle_id = old.id) then
    raise exception 'puzzle_in_use' using errcode = '23514', detail = 'This puzzle already has inputs; remove them before changing it.';
  end if;
  return new;
end $$;

create or replace function app_term_puzzle_season.tg_pool_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  gid uuid;
  owner_ uuid;
  kind_ text;
begin
  select s.group_id, g.user_id, sp.kind into gid, owner_, kind_ from app_term_puzzle_season.season_puzzles sp
    join app_term_puzzle_season.seasons s on s.id = sp.season_id
    join app_term_puzzle_season.groups g on g.id = s.group_id where sp.id = new.season_puzzle_id;
  if app_term_puzzle_season.not_owner_of_group(gid) then
    return new;
  end if;
  if new.input_text is not null then
    -- Text only under an upload puzzle, so the budget below cannot be gone round by a library puzzle (TR-tps-1).
    if kind_ is distinct from 'upload' then
      raise exception 'pool_kind_mismatch' using errcode = '23514', detail = 'Input text belongs to a puzzle of your own.';
    end if;
    -- The organiser's lock first, then the puzzle's, in every transaction that adds text.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tps-uploads-of:' || coalesce(owner_, new.user_id)::text, 0));
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tps-pool:' || new.season_puzzle_id::text, 0));
  if (select count(*) from app_term_puzzle_season.pool p where p.season_puzzle_id = new.season_puzzle_id) >= 500 then
    raise exception 'too_many_inputs' using errcode = '23514', detail = 'A puzzle can have 500 inputs.';
  end if;
  if new.input_text is not null then
    -- The first text of a puzzle makes it count against the organiser's 60 (see uploads_full).
    if not exists (select 1 from app_term_puzzle_season.pool p where p.season_puzzle_id = new.season_puzzle_id and p.input_text is not null)
       and app_term_puzzle_season.uploads_full(coalesce(owner_, new.user_id)) then
      raise exception 'too_many_uploads' using errcode = '23514', detail = 'An organiser can have inputs of their own in 60 puzzles at a time.';
    end if;
    if coalesce((select sum(pg_catalog.octet_length(p.input_text)) from app_term_puzzle_season.pool p where p.season_puzzle_id = new.season_puzzle_id), 0)
       + pg_catalog.octet_length(new.input_text) > 2097152 then
      raise exception 'too_much_upload' using errcode = '23514', detail = 'The inputs of one puzzle can be 2 MB in all.';
    end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Helpers (no grant)
-- ---------------------------------------------------------------------------------------------------------------

-- The board of a season at a time (SPEC section 4, "Score"): one row per player of the season's group.
-- A puzzle is considered for a player when it has opened and closed after the player joined; it is S (scored) with a
-- stage-1 solve, M (missed) when it has closed without one, O (open) otherwise. O neither counts nor breaks a streak.
-- Runs of S are split by M: `grp` counts the Ms up to and including each row, so the last group is the current run.
create or replace function app_term_puzzle_season.board_rows(p_season uuid, p_now timestamptz)
returns table (user_id uuid, nickname text, days_solved integer, current_streak integer, longest_streak integer,
               stages_solved integer, last_solved timestamptz, rank integer)
language sql stable security definer set search_path = '' as $$
  with s as (
    select x.id, x.group_id from app_term_puzzle_season.seasons x where x.id = p_season
  ), p as (
    select sp.id, sp.position, sp.open_at, sp.close_at from app_term_puzzle_season.season_puzzles sp join s on sp.season_id = s.id
  ), m as (
    select mm.id, mm.user_id, mm.nickname, mm.joined_at from app_term_puzzle_season.members mm join s on mm.group_id = s.group_id
  ), cells as (
    select m.id as member_id, p.position,
      case
        when exists (select 1 from app_term_puzzle_season.solves v where v.member_id = m.id and v.season_puzzle_id = p.id and v.stage = 1) then 'S'
        when p.close_at <= p_now then 'M'
        else 'O'
      end as st
    from m join p on p.open_at <= p_now and p.close_at > m.joined_at
  ), seq as (
    select c.member_id, c.st,
      sum(case when c.st = 'M' then 1 else 0 end) over (partition by c.member_id order by c.position rows unbounded preceding) as grp
    from cells c where c.st <> 'O'
  ), runs as (
    select q.member_id, q.grp, count(*) filter (where q.st = 'S') as n from seq q group by q.member_id, q.grp
  ), agg as (
    select m.user_id, m.nickname,
      (select count(*) from cells c where c.member_id = m.id and c.st = 'S')::integer as days,
      coalesce((select r.n from runs r where r.member_id = m.id order by r.grp desc limit 1), 0)::integer as cur,
      coalesce((select max(r.n) from runs r where r.member_id = m.id), 0)::integer as longest,
      (select count(*) from app_term_puzzle_season.solves v join p on p.id = v.season_puzzle_id where v.member_id = m.id)::integer as stages,
      (select max(v.solved_at) from app_term_puzzle_season.solves v join p on p.id = v.season_puzzle_id where v.member_id = m.id) as last_at
    from m
  )
  select a.user_id, a.nickname, a.days, a.cur, a.longest, a.stages, a.last_at,
    (rank() over (order by a.days desc, a.longest desc, a.stages desc))::integer
  from agg a
  order by 8, pg_catalog.lower(a.nickname), a.nickname
$$;

create or replace function app_term_puzzle_season.days_label(p_cadence text) returns text
language sql immutable security definer set search_path = '' as $$
  select case when p_cadence = 'weekly' then 'Weeks solved' else 'Days solved' end
$$;

-- The same sentences as src/core/policy.ts policySentence (a test compares them).
create or replace function app_term_puzzle_season.policy_sentence(p_policy text) returns text
language sql immutable security definer set search_path = '' as $$
  select case p_policy
    when 'allowed' then 'AI help is allowed.'
    when 'with_credit' then 'AI help is allowed if you say so.'
    when 'not_allowed' then 'No AI help.'
    else 'The organiser has not said whether AI help is allowed.'
  end
$$;

-- A share code: 20 hex characters of gen_random_uuid() text without hyphens (AC-32).
create or replace function app_term_puzzle_season.new_share_code() returns text
language sql volatile security definer set search_path = '' as $$
  select pg_catalog.substr(pg_catalog.replace(gen_random_uuid()::text, '-', ''), 1, 20)
$$;

-- The organiser of a season's group, or null.
create or replace function app_term_puzzle_season.season_owner(p_season uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select g.user_id from app_term_puzzle_season.seasons s join app_term_puzzle_season.groups g on g.id = s.group_id where s.id = p_season
$$;

create or replace function app_term_puzzle_season.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (select 1 from platform.admins a where a.user_id = auth.uid())
$$;

create or replace function app_term_puzzle_season.require_admin() returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return app_term_puzzle_season.is_admin();
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- The board and the share link (AC-29 to AC-32)
-- ---------------------------------------------------------------------------------------------------------------

create or replace function app_term_puzzle_season.season_board(season_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  s app_term_puzzle_season.seasons;
  g app_term_puzzle_season.groups;
  organiser boolean;
  rows_ jsonb;
begin
  select * into s from app_term_puzzle_season.seasons x where x.id = season_board.season_id;
  if s.id is not null then
    select * into g from app_term_puzzle_season.groups x where x.id = s.group_id;
  end if;
  if uid is null or g.id is null
     or not (g.user_id = uid or exists (select 1 from app_term_puzzle_season.members m where m.group_id = g.id and m.user_id = uid)) then
    return jsonb_build_object('ok', false, 'code', 'not_member');
  end if;
  organiser := g.user_id = uid;
  -- When each player last solved: to the organiser always (it is in the CSV, AC-33), to members only when the season
  -- shows times (AC-27, AC-31; D-52).
  select coalesce(pg_catalog.jsonb_agg(jsonb_build_object(
      'rank', b.rank, 'nickname', b.nickname, 'days_solved', b.days_solved, 'current_streak', b.current_streak,
      'longest_streak', b.longest_streak, 'stages_solved', b.stages_solved, 'mine', b.user_id = uid)
      || case when organiser or s.show_times then jsonb_build_object('last_solved', b.last_solved) else '{}'::jsonb end
    order by b.rank, pg_catalog.lower(b.nickname), b.nickname), '[]'::jsonb)
  into rows_ from app_term_puzzle_season.board_rows(s.id, now()) b;
  return jsonb_build_object('ok', true, 'group_name', g.name, 'season_name', s.name, 'cadence', s.cadence,
    'days_label', app_term_puzzle_season.days_label(s.cadence), 'show_times', s.show_times, 'tz', g.tz,
    'organiser', organiser, 'rows', rows_);
end $$;

create or replace function app_term_puzzle_season.season_stats(season_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  s app_term_puzzle_season.seasons;
  puzzles jsonb;
  none_ integer;
begin
  select * into s from app_term_puzzle_season.seasons x where x.id = season_stats.season_id;
  if s.id is null or app_term_puzzle_season.season_owner(s.id) is distinct from auth.uid() then
    return jsonb_build_object('ok', false, 'code', 'not_allowed');
  end if;
  select coalesce(pg_catalog.jsonb_agg(jsonb_build_object('position', sp.position, 'title', sp.title,
      'stage1', (select count(*) from app_term_puzzle_season.solves v where v.season_puzzle_id = sp.id and v.stage = 1),
      'stage2', (select count(*) from app_term_puzzle_season.solves v where v.season_puzzle_id = sp.id and v.stage = 2))
    order by sp.position), '[]'::jsonb)
  into puzzles from app_term_puzzle_season.season_puzzles sp where sp.season_id = s.id;
  select count(*) into none_ from app_term_puzzle_season.members m
  where m.group_id = s.group_id and not exists (
    select 1 from app_term_puzzle_season.solves v join app_term_puzzle_season.season_puzzles sp on sp.id = v.season_puzzle_id
    where v.member_id = m.id and sp.season_id = s.id);
  return jsonb_build_object('ok', true, 'puzzles', puzzles, 'solved_nothing', none_);
end $$;

create or replace function app_term_puzzle_season.set_share(season_id uuid, "on" boolean, rotate boolean default false) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  s app_term_puzzle_season.seasons;
  code text;
  tries integer := 0;
begin
  select * into s from app_term_puzzle_season.seasons x where x.id = set_share.season_id for update;
  if s.id is null or app_term_puzzle_season.season_owner(s.id) is distinct from auth.uid() then
    return jsonb_build_object('ok', false, 'code', 'not_allowed');
  end if;
  if coalesce(set_share."on", false) is not true then
    update app_term_puzzle_season.seasons x set share_code = null where x.id = s.id;
    return jsonb_build_object('ok', true, 'share_code', null);
  end if;
  if s.share_code is not null and coalesce(set_share.rotate, false) is not true then
    return jsonb_build_object('ok', true, 'share_code', s.share_code);
  end if;
  loop
    code := app_term_puzzle_season.new_share_code();
    begin
      update app_term_puzzle_season.seasons x set share_code = code where x.id = s.id;
      exit;
    exception when unique_violation then
      tries := tries + 1;
      if tries >= 20 then
        raise;
      end if;
    end;
  end loop;
  return jsonb_build_object('ok', true, 'share_code', code);
end $$;

create or replace function app_term_puzzle_season.share_code_of(season_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  code text;
begin
  if app_term_puzzle_season.season_owner(share_code_of.season_id) is distinct from auth.uid() or auth.uid() is null then
    return jsonb_build_object('ok', false, 'code', 'not_allowed');
  end if;
  select s.share_code into code from app_term_puzzle_season.seasons s where s.id = share_code_of.season_id;
  return jsonb_build_object('ok', true, 'share_code', code);
end $$;

-- The one thing a visitor who is not signed in may read (SPEC section 5): a shared season's board, with no email, user
-- id, seed, join code or time of a solve.
create or replace function app_term_puzzle_season.shared_board(code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  s app_term_puzzle_season.seasons;
  g app_term_puzzle_season.groups;
  rows_ jsonb;
begin
  if shared_board.code is null or shared_board.code !~ '^[0-9a-f]{20}$' then
    return jsonb_build_object('ok', false, 'code', 'no_such_share');
  end if;
  select * into s from app_term_puzzle_season.seasons x where x.share_code = shared_board.code;
  if s.id is null then
    return jsonb_build_object('ok', false, 'code', 'no_such_share');
  end if;
  select * into g from app_term_puzzle_season.groups x where x.id = s.group_id;
  select coalesce(pg_catalog.jsonb_agg(jsonb_build_object(
      'rank', b.rank, 'nickname', b.nickname, 'days_solved', b.days_solved, 'current_streak', b.current_streak,
      'longest_streak', b.longest_streak, 'stages_solved', b.stages_solved)
    order by b.rank, pg_catalog.lower(b.nickname), b.nickname), '[]'::jsonb)
  into rows_ from app_term_puzzle_season.board_rows(s.id, now()) b;
  return jsonb_build_object('ok', true, 'group_name', g.name, 'season_name', s.name,
    'days_label', app_term_puzzle_season.days_label(s.cadence), 'policy_sentence', app_term_puzzle_season.policy_sentence(s.ai_policy),
    'rows', rows_);
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- People and groups (AC-34)
-- ---------------------------------------------------------------------------------------------------------------

-- record_answer of 0001, replaced with the same signature and one change: after its lock for the member and puzzle,
-- it locks the member row and answers not_member if the row is gone (review R3.1-2, round 3; D-75).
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
  -- The member row, held until this answer is stored (review R3.1-2, round 3): a leave, a deletion, a removal or an
  -- account deletion that took the row first ends this answer here, unjudged; one that comes after waits for the
  -- answer to be stored and then counts it (leave_wait). Without it, an answer that read the member before a leave was
  -- still judged after it, and only its insert failed, with an error that told right from wrong.
  perform 1 from app_term_puzzle_season.members m where m.id = mid for key share;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_member');
  end if;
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

-- When the person may next end a membership (review R3.1-2): AC-14's limit counts a member's wrong answers, and those
-- go with the member, so leaving (or deleting one's data) and joining again would start the count afresh. While the
-- person has a wrong answer less than 10 minutes old, in the group given (or in any group when it is null), the
-- membership stays until that answer is 10 minutes old: no window of 10 minutes then holds more than AC-14's five
-- wrong answers for one input. The caller locks the member rows (for update) before the count, and record_answer
-- (replaced above) holds the member row (for key share) from before it judges until its attempt is stored: an answer
-- that took the row first is counted, and one that comes after the caller took it finds no member and is not judged.
-- Null when nothing holds the person.
create or replace function app_term_puzzle_season.leave_wait(p_user uuid, p_group uuid) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select max(t.at) + interval '10 minutes' from app_term_puzzle_season.attempts t
    join app_term_puzzle_season.members m on m.id = t.member_id
  where m.user_id = p_user and (p_group is null or m.group_id = p_group) and t.at > now() - interval '10 minutes'
$$;

create or replace function app_term_puzzle_season.remove_member(member_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  mem app_term_puzzle_season.members;
begin
  select * into mem from app_term_puzzle_season.members m where m.id = remove_member.member_id;
  if auth.uid() is null or mem.id is null
     or not exists (select 1 from app_term_puzzle_season.groups g where g.id = mem.group_id and g.user_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'code', 'not_allowed');
  end if;
  -- The cascade takes the member's assignments, attempts and solves; the freed pool rows can go to new players.
  delete from app_term_puzzle_season.members m where m.id = mem.id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function app_term_puzzle_season.leave_group(group_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  g app_term_puzzle_season.groups;
  retry_ timestamptz;
begin
  select * into g from app_term_puzzle_season.groups x where x.id = leave_group.group_id;
  if uid is not null and g.user_id = uid then
    return jsonb_build_object('ok', false, 'code', 'owner_cannot_leave');
  end if;
  if uid is null or g.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_allowed');
  end if;
  perform 1 from app_term_puzzle_season.members m where m.group_id = g.id and m.user_id = uid for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_allowed');
  end if;
  retry_ := app_term_puzzle_season.leave_wait(uid, g.id);
  if retry_ is not null then
    return jsonb_build_object('ok', false, 'code', 'wait', 'retry_at', retry_);
  end if;
  delete from app_term_puzzle_season.members m where m.group_id = g.id and m.user_id = uid;
  return jsonb_build_object('ok', true);
end $$;

create or replace function app_term_puzzle_season.new_join_code(group_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  code text;
  tries integer := 0;
begin
  if auth.uid() is null or not exists (
    select 1 from app_term_puzzle_season.groups g where g.id = new_join_code.group_id and g.user_id = auth.uid()
  ) then
    return jsonb_build_object('ok', false, 'code', 'not_allowed');
  end if;
  loop
    code := app_term_puzzle_season.new_code();
    begin
      update app_term_puzzle_season.groups g set join_code = code where g.id = new_join_code.group_id;
      exit;
    exception when unique_violation then
      tries := tries + 1;
      if tries >= 20 then
        raise;
      end if;
    end;
  end loop;
  return jsonb_build_object('ok', true, 'join_code', code);
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- The puzzle page's question (D-56): is this puzzle open, by the database's clock. It writes nothing.
-- ---------------------------------------------------------------------------------------------------------------

create or replace function app_term_puzzle_season.puzzle_phase(season_puzzle_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  sp app_term_puzzle_season.season_puzzles;
  g app_term_puzzle_season.groups;
begin
  select * into sp from app_term_puzzle_season.season_puzzles x where x.id = puzzle_phase.season_puzzle_id;
  if sp.id is not null then
    select gg.* into g from app_term_puzzle_season.seasons s join app_term_puzzle_season.groups gg on gg.id = s.group_id where s.id = sp.season_id;
  end if;
  if uid is null or g.id is null
     or not (g.user_id = uid or exists (select 1 from app_term_puzzle_season.members m where m.group_id = g.id and m.user_id = uid)) then
    return jsonb_build_object('ok', false, 'code', 'not_member');
  end if;
  return jsonb_build_object('ok', true,
    'phase', case when now() < sp.open_at then 'not_open' when now() >= sp.close_at then 'closed' else 'open' end,
    'open_at', sp.open_at, 'close_at', sp.close_at);
end $$;

-- pool_status of 0001, with the index after the highest stored one, so inputs made after a reset that ran during an
-- earlier preparePool are numbered past every row still there (review R1.2-2 (b)).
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
    'claimed', (select count(*) from app_term_puzzle_season.assignments a where a.season_puzzle_id = pool_status.season_puzzle_id),
    'next_idx', (select coalesce(max(p.idx) + 1, 0) from app_term_puzzle_season.pool p where p.season_puzzle_id = pool_status.season_puzzle_id));
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- A person's own data (AC-35, AC-36)
-- ---------------------------------------------------------------------------------------------------------------

create or replace function app_term_puzzle_season.export_my_data() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  out_ jsonb;
begin
  if uid is null then
    return jsonb_build_object('ok', false, 'code', 'not_allowed');
  end if;
  select jsonb_build_object(
    'ok', true,
    'app', 'Term Puzzle Season',
    'exported_at', now(),
    'visits', (select jsonb_build_object('first_seen', v.first_seen, 'last_seen', v.last_seen) from app_term_puzzle_season.visits v where v.user_id = uid),
    'groups_run', coalesce((select pg_catalog.jsonb_agg(jsonb_build_object(
        'name', g.name, 'time_zone', g.tz, 'retention_days', g.retention_days, 'max_players', g.max_players,
        'created_at', g.created_at, 'purged_at', g.purged_at,
        'seasons', coalesce((select pg_catalog.jsonb_agg(jsonb_build_object(
            'name', s.name, 'cadence', s.cadence, 'ai_policy', s.ai_policy, 'ai_note', s.ai_note, 'show_times', s.show_times,
            'shared', s.share_code is not null, 'created_at', s.created_at,
            'puzzles', coalesce((select pg_catalog.jsonb_agg(jsonb_build_object(
                'position', sp.position, 'kind', sp.kind, 'puzzle_key', sp.puzzle_key, 'title', sp.title, 'statement', sp.statement,
                'stages', sp.stages, 'open_at', sp.open_at, 'close_at', sp.close_at,
                'inputs', coalesce((select pg_catalog.jsonb_agg(jsonb_build_object('idx', p.idx,
                    'claimed', exists (select 1 from app_term_puzzle_season.assignments a where a.pool_id = p.id)) order by p.idx)
                  from app_term_puzzle_season.pool p where p.season_puzzle_id = sp.id), '[]'::jsonb)
              ) order by sp.position) from app_term_puzzle_season.season_puzzles sp where sp.season_id = s.id), '[]'::jsonb)
          ) order by s.created_at) from app_term_puzzle_season.seasons s where s.group_id = g.id), '[]'::jsonb)
      ) order by g.created_at) from app_term_puzzle_season.groups g where g.user_id = uid), '[]'::jsonb),
    'memberships', coalesce((select pg_catalog.jsonb_agg(jsonb_build_object(
        'group_name', g.name, 'nickname', m.nickname, 'joined_at', m.joined_at, 'age_confirmed_at', m.age_confirmed_at) order by m.joined_at)
      from app_term_puzzle_season.members m join app_term_puzzle_season.groups g on g.id = m.group_id where m.user_id = uid), '[]'::jsonb),
    'inputs', coalesce((select pg_catalog.jsonb_agg(jsonb_build_object(
        'group_name', g.name, 'season_name', s.name, 'puzzle', sp.title, 'position', sp.position,
        'kind', case when p.seed is not null then 'library' else 'upload' end,
        'seed', p.seed, 'given_at', a.created_at) order by a.created_at)
      from app_term_puzzle_season.assignments a
        join app_term_puzzle_season.pool p on p.id = a.pool_id
        join app_term_puzzle_season.season_puzzles sp on sp.id = a.season_puzzle_id
        join app_term_puzzle_season.seasons s on s.id = sp.season_id
        join app_term_puzzle_season.groups g on g.id = s.group_id
      where a.user_id = uid), '[]'::jsonb),
    'solves', coalesce((select pg_catalog.jsonb_agg(jsonb_build_object(
        'group_name', g.name, 'season_name', s.name, 'puzzle', sp.title, 'stage', v.stage, 'solved_at', v.solved_at) order by v.solved_at)
      from app_term_puzzle_season.solves v
        join app_term_puzzle_season.season_puzzles sp on sp.id = v.season_puzzle_id
        join app_term_puzzle_season.seasons s on s.id = sp.season_id
        join app_term_puzzle_season.groups g on g.id = s.group_id
      where v.user_id = uid), '[]'::jsonb),
    'wrong_answers', coalesce((select pg_catalog.jsonb_agg(jsonb_build_object(
        'group_name', x.group_name, 'season_name', x.season_name, 'puzzle', x.title, 'count', x.n) order by x.group_name, x.season_name, x.title)
      from (select g.name as group_name, s.name as season_name, sp.title, count(*)::integer as n
            from app_term_puzzle_season.attempts t
              join app_term_puzzle_season.season_puzzles sp on sp.id = t.season_puzzle_id
              join app_term_puzzle_season.seasons s on s.id = sp.season_id
              join app_term_puzzle_season.groups g on g.id = s.group_id
            where t.user_id = uid group by g.name, s.name, sp.id, sp.title) x), '[]'::jsonb),
    'unknown_join_codes', coalesce((select pg_catalog.jsonb_agg(j.at order by j.at) from app_term_puzzle_season.join_failures j where j.user_id = uid), '[]'::jsonb)
  ) into out_;
  return out_;
end $$;

create or replace function app_term_puzzle_season.delete_my_data() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  n_groups integer;
  n_members integer;
  retry_ timestamptz;
begin
  if uid is null then
    return jsonb_build_object('ok', false, 'code', 'not_allowed');
  end if;
  -- Not while a wrong answer is less than 10 minutes old, in any group (review R3.1-2, D-69).
  perform 1 from app_term_puzzle_season.members m where m.user_id = uid order by m.id for update;
  retry_ := app_term_puzzle_season.leave_wait(uid, null);
  if retry_ is not null then
    return jsonb_build_object('ok', false, 'code', 'wait', 'retry_at', retry_);
  end if;
  -- The groups the person runs, with every season, puzzle, input and player's progress in them (the cascade), then
  -- their own memberships elsewhere (with their inputs, attempts and solves), then the rest of their rows.
  delete from app_term_puzzle_season.groups g where g.user_id = uid;
  get diagnostics n_groups = row_count;
  delete from app_term_puzzle_season.members m where m.user_id = uid;
  get diagnostics n_members = row_count;
  delete from app_term_puzzle_season.visits v where v.user_id = uid;
  delete from app_term_puzzle_season.join_failures j where j.user_id = uid;
  -- Rows that carry the person's id under someone else's parent cannot be made through the policies; deleted anyway,
  -- so that "every row with their id" holds whatever a row's history.
  delete from app_term_puzzle_season.solves x where x.user_id = uid;
  delete from app_term_puzzle_season.attempts x where x.user_id = uid;
  delete from app_term_puzzle_season.assignments x where x.user_id = uid;
  delete from app_term_puzzle_season.pool x where x.user_id = uid;
  delete from app_term_puzzle_season.season_puzzles x where x.user_id = uid;
  delete from app_term_puzzle_season.seasons x where x.user_id = uid;
  return jsonb_build_object('ok', true, 'groups', n_groups, 'memberships', n_members);
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Retention (AC-37): a group is due when the latest close of its puzzles plus its retention has passed and it has not
-- been purged since that moment. Its players and inputs go; the group, its seasons and puzzles stay. A group whose
-- limit has passed is also due again while it holds a member or an input, so a player who joins with the old code
-- after the purge, or inputs made again for the closed puzzles, go at the next run (review R3.1-3, D-71). A group
-- with no puzzle has no limit and is never due; its players stay until they leave or the organiser removes them.
-- ---------------------------------------------------------------------------------------------------------------

create or replace function app_term_puzzle_season.purge_expired() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  due uuid[];
  n_members integer := 0;
  n_pool integer := 0;
  n_failures integer := 0;
begin
  -- One run at a time; a second caller waits and then finds nothing due.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tps-purge', 0));
  select coalesce(pg_catalog.array_agg(x.id), '{}') into due from (
    select g.id, max(sp.close_at) + pg_catalog.make_interval(days => g.retention_days) as limit_at, g.purged_at
    from app_term_puzzle_season.groups g
      join app_term_puzzle_season.seasons s on s.group_id = g.id
      join app_term_puzzle_season.season_puzzles sp on sp.season_id = s.id
    group by g.id
  ) x where x.limit_at <= now() and (x.purged_at is null or x.purged_at < x.limit_at
    or exists (select 1 from app_term_puzzle_season.members m where m.group_id = x.id)
    or exists (select 1 from app_term_puzzle_season.pool p join app_term_puzzle_season.season_puzzles sp on sp.id = p.season_puzzle_id
               join app_term_puzzle_season.seasons s on s.id = sp.season_id where s.group_id = x.id));
  if pg_catalog.cardinality(due) > 0 then
    delete from app_term_puzzle_season.members m where m.group_id = any (due);
    get diagnostics n_members = row_count;
    delete from app_term_puzzle_season.pool p using app_term_puzzle_season.season_puzzles sp, app_term_puzzle_season.seasons s
      where p.season_puzzle_id = sp.id and sp.season_id = s.id and s.group_id = any (due);
    get diagnostics n_pool = row_count;
    update app_term_puzzle_season.groups g set purged_at = now() where g.id = any (due);
  end if;
  -- Unknown join codes are kept only as long as the limit needs them, also for someone who never tries again
  -- (review R1.2-3).
  delete from app_term_puzzle_season.join_failures j where j.at <= now() - interval '10 minutes';
  get diagnostics n_failures = row_count;
  return jsonb_build_object('ok', true, 'groups', pg_catalog.cardinality(due), 'members', n_members, 'inputs', n_pool, 'join_failures', n_failures);
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- The admin panel (AC-38)
-- ---------------------------------------------------------------------------------------------------------------

create or replace function app_term_puzzle_season.admin_users() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  rows_ jsonb;
begin
  if not app_term_puzzle_season.require_admin() then
    return jsonb_build_object('ok', false, 'code', 'not_admin');
  end if;
  with people as (
    select v.user_id as id from app_term_puzzle_season.visits v
    union select g.user_id from app_term_puzzle_season.groups g
    union select m.user_id from app_term_puzzle_season.members m
  ), listed as (
    select p.id, u.email::text as email,
      coalesce(nullif(pr.display_name, ''), u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name') as display_name,
      v.first_seen, v.last_seen,
      (select count(*) from app_term_puzzle_season.groups g where g.user_id = p.id)::integer as groups_run,
      (select count(*) from app_term_puzzle_season.members m where m.user_id = p.id)::integer as groups_joined
    from people p
      join auth.users u on u.id = p.id
      left join app_term_puzzle_season.visits v on v.user_id = p.id
      left join platform.profiles pr on pr.id = p.id
    order by v.first_seen desc nulls last, u.email
    limit 2000
  )
  select coalesce(pg_catalog.jsonb_agg(jsonb_build_object('email', l.email, 'display_name', l.display_name,
      'first_seen', l.first_seen, 'last_seen', l.last_seen, 'groups_run', l.groups_run, 'groups_joined', l.groups_joined)
    order by l.first_seen desc nulls last, l.email), '[]'::jsonb)
  into rows_ from listed l;
  return jsonb_build_object('ok', true, 'users', rows_);
end $$;

-- Active days: the different days, in the group's zone (UTC when the database does not know the zone, TR-tps-6), in
-- the last 7 on which any player of the group solved a stage.
create or replace function app_term_puzzle_season.admin_groups() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  rows_ jsonb;
begin
  if not app_term_puzzle_season.require_admin() then
    return jsonb_build_object('ok', false, 'code', 'not_admin');
  end if;
  with z as (
    select g.*, case when exists (select 1 from pg_catalog.pg_timezone_names t where t.name = g.tz) then g.tz else 'UTC' end as zone
    from app_term_puzzle_season.groups g
  )
  select coalesce(pg_catalog.jsonb_agg(jsonb_build_object(
      'name', z.name, 'organiser_email', u.email::text, 'created_at', z.created_at,
      'players', (select count(*) from app_term_puzzle_season.members m where m.group_id = z.id),
      'puzzles', (select count(*) from app_term_puzzle_season.season_puzzles sp join app_term_puzzle_season.seasons s on s.id = sp.season_id where s.group_id = z.id),
      'active_days', (select count(distinct (v.solved_at at time zone z.zone)::date)
                        from app_term_puzzle_season.solves v
                          join app_term_puzzle_season.season_puzzles sp on sp.id = v.season_puzzle_id
                          join app_term_puzzle_season.seasons s on s.id = sp.season_id
                        where s.group_id = z.id and v.solved_at > now() - interval '8 days'
                          and (v.solved_at at time zone z.zone)::date > (now() at time zone z.zone)::date - 7),
      'purged_at', z.purged_at)
    order by z.created_at desc), '[]'::jsonb)
  into rows_ from z left join auth.users u on u.id = z.user_id;
  return jsonb_build_object('ok', true, 'groups', rows_);
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Grants. New functions get execute from PUBLIC by default: revoked first, then only what section 5 names.
-- ---------------------------------------------------------------------------------------------------------------

revoke all on all functions in schema app_term_puzzle_season from public, anon, authenticated;
-- 0001's grants, again, because the revoke above covers every function of the schema.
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
-- 0002's.
grant execute on function app_term_puzzle_season.season_board(uuid) to authenticated;
grant execute on function app_term_puzzle_season.season_stats(uuid) to authenticated;
grant execute on function app_term_puzzle_season.set_share(uuid, boolean, boolean) to authenticated;
grant execute on function app_term_puzzle_season.share_code_of(uuid) to authenticated;
grant execute on function app_term_puzzle_season.export_my_data() to authenticated;
grant execute on function app_term_puzzle_season.delete_my_data() to authenticated;
grant execute on function app_term_puzzle_season.remove_member(uuid) to authenticated;
grant execute on function app_term_puzzle_season.new_join_code(uuid) to authenticated;
grant execute on function app_term_puzzle_season.leave_group(uuid) to authenticated;
grant execute on function app_term_puzzle_season.puzzle_phase(uuid) to authenticated;
grant execute on function app_term_puzzle_season.is_admin() to authenticated;
grant execute on function app_term_puzzle_season.admin_users() to authenticated;
grant execute on function app_term_puzzle_season.admin_groups() to authenticated;
-- The two a visitor who is not signed in may call (SPEC section 5), and the schema's usage they need.
grant usage on schema app_term_puzzle_season to anon;
grant execute on function app_term_puzzle_season.shared_board(text) to anon, authenticated;
grant execute on function app_term_puzzle_season.purge_expired() to anon, authenticated;
