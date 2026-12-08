-- Bot Ladder, migration 0002 (CR-7; AC-93, AC-94; milestone 5): what `admin_hide` removes stays removed.
-- In 0001, admin_hide only overwrites a value (the handle becomes null, the bot name "Renamed bot", the agent
-- note ''), and the person can write it back at once. From here, admin_hide on a handle, a bot name or an agent
-- note also locks that field for its owner, in the same transaction, until an admin allows a new one with
-- admin_unlock. 0001 is not edited (a migration that has run never changes). Touches only app_bot_ladder.
-- Its release needs the owner's yes, like every migration after the first deploy (CHARTER.md, Ask first).
--
-- Where the lock lives (AC-93 (a)): in a table of its own that the person cannot read or write, keyed by the
-- person's id for a handle (so deleting one's own players row, or "Delete all my data", and inserting it again
-- does not lift it) and by the bot's id for a name and a note. Deleting the account removes it (on delete
-- cascade, AC-27); deleting the bot removes that bot's locks with the bot (a new bot with a new name is new
-- text for an admin to remove: SPEC section 9).
--
-- How it is enforced: a trigger on players and one on bots refuse a change of a locked field asked for by a
-- request of the Data API, however it reaches the row (the page's own update, a delete and insert, or
-- enter_ladder's note, which runs as the schema's owner), unless admin_hide itself is making it: admin_hide sets a
-- transaction-local setting that no request can set (the Data API calls only this schema's functions, and none of
-- them sets it but admin_hide).
--
-- The refusal's text is the page's text too (AC-94: one string in one file, src/lib/moderation.ts, which a test
-- holds equal to this file's).

create table if not exists app_bot_ladder.moderation_locks (
  kind text not null check (kind in ('handle', 'bot_name', 'note')),
  -- The person, for a handle; null for a bot's name or note.
  user_id uuid references auth.users(id) on delete cascade,
  -- The bot, for a name or a note; null for a handle.
  bot_id uuid references app_bot_ladder.bots(id) on delete cascade,
  locked_at timestamptz not null default now(),
  constraint moderation_locks_target check (
    (kind = 'handle' and user_id is not null and bot_id is null)
    or (kind in ('bot_name', 'note') and bot_id is not null and user_id is null)
  )
);
create unique index if not exists moderation_locks_handle on app_bot_ladder.moderation_locks (user_id) where kind = 'handle';
create unique index if not exists moderation_locks_bot on app_bot_ladder.moderation_locks (kind, bot_id) where bot_id is not null;
comment on table app_bot_ladder.moderation_locks is 'A handle, bot name or agent note an admin removed with admin_hide: its owner cannot set it again until admin_unlock. Readable and writable by no one but the functions.';

alter table app_bot_ladder.moderation_locks enable row level security;
-- No policy and no grant: only the security definer functions below reach it.
revoke all on app_bot_ladder.moderation_locks from public, anon, authenticated;

-- ---- The guards ------------------------------------------------------------------

-- Security definer, so that the guard can read the locks whoever writes the row (the page, as authenticated, has
-- no grant on the table). It reads only the row being written and refuses or lets it through; it changes nothing.
create or replace function app_bot_ladder.players_lock() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Only a request's own role is held back: the role the Data API set for the request ('authenticated' or 'anon')
  -- stays in the role setting inside a security definer function such as enter_ladder, while current_user is then
  -- the schema's owner. An operator's own SQL (no such role) and admin_hide itself (the setting below) pass.
  if coalesce(current_setting('role', true), 'none') not in ('authenticated', 'anon')
     or coalesce(current_setting('app_bot_ladder.moderating', true), '') = 'on' then
    return new;
  end if;
  if new.handle is not null and (tg_op = 'INSERT' or new.handle is distinct from old.handle)
     and exists (select 1 from app_bot_ladder.moderation_locks l where l.kind = 'handle' and l.user_id = new.user_id) then
    raise exception 'A HintWise admin removed this, and it cannot be changed until an admin allows a new one.' using errcode = 'P0001';
  end if;
  return new;
end
$$;
drop trigger if exists players_lock on app_bot_ladder.players;
create trigger players_lock before insert or update on app_bot_ladder.players for each row execute function app_bot_ladder.players_lock();

create or replace function app_bot_ladder.bots_lock() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Only a request's own role is held back: the role the Data API set for the request ('authenticated' or 'anon')
  -- stays in the role setting inside a security definer function such as enter_ladder, while current_user is then
  -- the schema's owner. An operator's own SQL (no such role) and admin_hide itself (the setting below) pass.
  if coalesce(current_setting('role', true), 'none') not in ('authenticated', 'anon')
     or coalesce(current_setting('app_bot_ladder.moderating', true), '') = 'on' then
    return new;
  end if;
  if (new.name is distinct from old.name
      and exists (select 1 from app_bot_ladder.moderation_locks l where l.kind = 'bot_name' and l.bot_id = new.id))
     or (new.agent_note is distinct from old.agent_note
      and exists (select 1 from app_bot_ladder.moderation_locks l where l.kind = 'note' and l.bot_id = new.id)) then
    raise exception 'A HintWise admin removed this, and it cannot be changed until an admin allows a new one.' using errcode = 'P0001';
  end if;
  return new;
end
$$;
drop trigger if exists bots_lock on app_bot_ladder.bots;
create trigger bots_lock before update on app_bot_ladder.bots for each row execute function app_bot_ladder.bots_lock();

-- ---- admin_hide, now with the lock, and admin_unlock -----------------------------------

-- As in 0001 (clear a handle, withdraw an entry, blank an agent note, rename a bot), and for a handle, a note and
-- a bot name it also locks the field, in the same transaction. An id that does not exist changes nothing and
-- raises nothing (AC-93 (f)): the lock is written only for a row that is there, so no foreign key error tells a
-- caller which ids exist.
create or replace function app_bot_ladder.admin_hide(p_kind text, p_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform app_bot_ladder.require_admin();
  if p_kind = 'entry' then
    -- A house anchor is not withdrawn by anyone, an admin included: nothing brings it back (D-22).
    if exists (select 1 from app_bot_ladder.entries where id = p_id and owner_id is null) then
      raise exception 'A house anchor is not withdrawn' using errcode = 'P0001';
    end if;
    update app_bot_ladder.entries set status = 'withdrawn', changed_at = now() where id = p_id;
    return;
  end if;
  if p_kind not in ('handle', 'note', 'bot_name') then
    raise exception 'Unknown kind' using errcode = 'P0001';
  end if;
  perform set_config('app_bot_ladder.moderating', 'on', true);
  if p_kind = 'handle' then
    insert into app_bot_ladder.moderation_locks (kind, user_id)
      select 'handle', p.user_id from app_bot_ladder.players p where p.user_id = p_id
      on conflict do nothing;
    update app_bot_ladder.players set handle = null where user_id = p_id;
  else
    -- A house bot's name is the house's own, with no owner to lock out and no note: it is not moderated, as a house
    -- anchor's entry is not withdrawn (D-22). Without this, a rename would stand with no lock to lift (minor (f) of
    -- Manager's re-check at 9608ea4).
    if exists (select 1 from app_bot_ladder.bots where id = p_id and owner_id is null) then
      raise exception 'A house bot is not moderated' using errcode = 'P0001';
    end if;
    insert into app_bot_ladder.moderation_locks (kind, bot_id)
      select p_kind, b.id from app_bot_ladder.bots b where b.id = p_id and b.owner_id is not null
      on conflict do nothing;
    if p_kind = 'note' then
      update app_bot_ladder.bots set agent_note = '' where id = p_id;
    else
      update app_bot_ladder.bots set name = 'Renamed bot' where id = p_id;
    end if;
  end if;
  perform set_config('app_bot_ladder.moderating', '', true);
end
$$;

-- Lifts the lock admin_hide wrote (AC-93 (d)): the owner's next change succeeds, checked by the usual limits.
-- Admin-only; an id with no lock changes nothing and raises nothing.
create or replace function app_bot_ladder.admin_unlock(p_kind text, p_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform app_bot_ladder.require_admin();
  if p_kind = 'handle' then
    delete from app_bot_ladder.moderation_locks where kind = 'handle' and user_id = p_id;
  elsif p_kind in ('note', 'bot_name') then
    delete from app_bot_ladder.moderation_locks where kind = p_kind and bot_id = p_id;
  else
    raise exception 'Unknown kind' using errcode = 'P0001';
  end if;
end
$$;

-- The locks, for the admin panel's "Allow a new one" (AC-72): each removed handle, bot name and note, with the
-- person's email and, for a bot, its name now. Admin-only.
create or replace function app_bot_ladder.admin_locks()
returns table (kind text, target_id uuid, email text, bot_name text, locked_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform app_bot_ladder.require_admin();
  return query
    select l.kind, coalesce(l.user_id, l.bot_id), u.email::text, b.name, l.locked_at
    from app_bot_ladder.moderation_locks l
    left join app_bot_ladder.bots b on b.id = l.bot_id
    left join auth.users u on u.id = coalesce(l.user_id, b.owner_id)
    order by l.locked_at desc
    limit 2000;
end
$$;

-- ---- Grants on the functions this file adds (0001's rule: public gets nothing) ------------

revoke all on function app_bot_ladder.players_lock(), app_bot_ladder.bots_lock(), app_bot_ladder.admin_unlock(text, uuid),
  app_bot_ladder.admin_locks() from public, anon, authenticated;
-- admin_hide keeps 0001's grant (create or replace keeps a function's privileges); stated again so this file reads whole.
revoke all on function app_bot_ladder.admin_hide(text, uuid) from public, anon;
grant execute on function app_bot_ladder.admin_hide(text, uuid), app_bot_ladder.admin_unlock(text, uuid), app_bot_ladder.admin_locks() to authenticated;
-- The two trigger functions are granted to no one: the triggers call them.
