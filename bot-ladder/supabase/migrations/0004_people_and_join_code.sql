-- Bot Ladder, migration 0004 (CR-26, CR-27; milestone 5, before its release). Touches only app_bot_ladder.
-- Both change code that is live since milestone 1 (0001, released 2026-12-02), so 0001 is not edited (a migration
-- that has run never changes), and this file needs the owner's yes, like every migration after the first deploy.
-- CR-26 and CR-27 went ahead on 2026-12-08 (14:05Z, UTC), in milestone 5, before its release.
--
-- CR-26 (AC-72, AC-73; R5.1-3's second form): admin_users() listed only the people with a `visits` row, which the
-- page writes at sign-in (touch_visit). A person who uses the Data API with their own token and not the page has a
-- handle in the standings and no such row, so the panel had no "Remove name" for them. From here it lists every
-- person with a `players` row or a `visits` row (a full join); first and last seen are null for a person who never
-- touched. Its result columns, its check (require_admin) and 0001's grant (authenticated) stay.
--
-- CR-27 (AC-66, AC-69; R5.1-6's database part): 0001 granted select on the whole of `ladders` to authenticated,
-- and the policy ladders_teacher_or_member lets a member read the row, so every member could read the current
-- join code, also after the teacher rotated it. From here authenticated may select every column but join_code; the
-- teacher reads the code through class_join_code(ladder), which refuses anyone else with "Not found" (as
-- require_teacher does). The policy, the teacher's update of the name (0001's column grant) and every function
-- (security definer, run as the schema's owner) are unchanged.

create or replace function app_bot_ladder.admin_users()
returns table (user_id uuid, email text, handle text, first_seen timestamptz, last_seen timestamptz, bots integer, entries integer)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform app_bot_ladder.require_admin();
  return query
    with people as (
      select coalesce(v.user_id, p.user_id) as user_id, p.handle, v.first_seen, v.last_seen, coalesce(v.first_seen, p.created_at) as since
      from app_bot_ladder.visits v full join app_bot_ladder.players p on p.user_id = v.user_id
    )
    select x.user_id, u.email::text, x.handle, x.first_seen, x.last_seen,
      (select count(*)::int from app_bot_ladder.bots b where b.owner_id = x.user_id),
      (select count(*)::int from app_bot_ladder.entries e where e.owner_id = x.user_id and e.status in ('pending', 'active'))
    from people x join auth.users u on u.id = x.user_id
    order by x.since desc limit 2000;
end
$$;

revoke select on app_bot_ladder.ladders from authenticated;
grant select (id, kind, track, name, owner_id, created_at) on app_bot_ladder.ladders to authenticated;

create or replace function app_bot_ladder.class_join_code(p_ladder uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app_bot_ladder.require_user();
  return (app_bot_ladder.require_teacher(p_ladder)).join_code;
end
$$;

revoke all on function app_bot_ladder.class_join_code(uuid) from public, anon, authenticated;
grant execute on function app_bot_ladder.class_join_code(uuid) to authenticated;
