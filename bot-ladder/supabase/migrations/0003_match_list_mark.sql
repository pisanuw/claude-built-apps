-- Bot Ladder, migration 0003 (milestone 5; AC-61 with CR-20; the spec issue of D-126; build/DECISIONS.md D-158):
-- the match list says which matches hold the hub's mark for a replay too large to keep.
-- The hub stores the mark `{"tooLarge": true, "bytes": N}` where the replay would go (AC-88, D-126), so
-- `ladder_matches.has_replay` is true for it as for a replay, and the page could tell the two apart only by
-- reading every listed match's replay (up to 500 rows of up to 100 KB). AC-61 asks that the list never offer the
-- mark as a replay. This file adds columns at the end, `replay_too_large`, and (code review round 1, R5.1-1)
-- `a_house` and `b_house`, which say that a side is a house bot (a null handle alone does not: it is also a person
-- with no display name), and changes nothing else of the function: the same arguments, the same checks
-- (require_read), the same rows and order, and `has_replay` as before. 0001 is not edited. Touches only
-- app_bot_ladder; its release needs the owner's yes.
--
-- A function's result columns cannot change in place, so it is dropped and made again, and its grant (0001:
-- anon and authenticated, the visitor functions) is given again below. Nothing in the schema depends on it.

drop function if exists app_bot_ladder.ladder_matches(uuid, uuid);

create function app_bot_ladder.ladder_matches(p_ladder uuid, p_bot uuid default null)
returns table (match_id uuid, round_id uuid, map_id text, seed bigint, a_side_first boolean, winner text, ticks integer, forfeit text,
  a_bot text, a_handle text, b_bot text, b_handle text, created_at timestamptz, has_replay boolean, a_bot_id uuid, b_bot_id uuid,
  replay_too_large boolean, a_house boolean, b_house boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform app_bot_ladder.require_read(p_ladder);
  return query
    select m.id, m.round_id, m.map_id, m.seed, m.a_side_first, m.winner, m.ticks, m.forfeit,
      ba.name, pa.handle, bb.name, pb.handle, m.created_at, (r.match_id is not null), ba.id, bb.id,
      -- The mark is under 60 bytes. pg_column_size reads the stored size without reading the value, so a replay
      -- (stored as more than 200 bytes) is never read out of storage here; the exact test then reads only the few
      -- short ones, also a long text that compresses small (R5.1-4).
      coalesce(case when pg_column_size(r.replay) > 200 then false
                    when octet_length(r.replay::text) <= 200 then (r.replay ->> 'tooLarge') = 'true'
                    else false end, false),
      ba.house_key is not null, bb.house_key is not null
    from app_bot_ladder.matches m
    join app_bot_ladder.bot_versions va on va.id = m.a_version_id join app_bot_ladder.bots ba on ba.id = va.bot_id
    join app_bot_ladder.bot_versions vb on vb.id = m.b_version_id join app_bot_ladder.bots bb on bb.id = vb.bot_id
    left join app_bot_ladder.players pa on pa.user_id = ba.owner_id
    left join app_bot_ladder.players pb on pb.user_id = bb.owner_id
    left join app_bot_ladder.replays r on r.match_id = m.id
    where m.ladder_id = p_ladder and (p_bot is null or ba.id = p_bot or bb.id = p_bot)
    order by m.created_at desc, m.id
    limit 500;
end
$$;

revoke all on function app_bot_ladder.ladder_matches(uuid, uuid) from public, anon, authenticated;
grant execute on function app_bot_ladder.ladder_matches(uuid, uuid) to anon, authenticated;
