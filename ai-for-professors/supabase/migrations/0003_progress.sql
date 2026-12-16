-- AI for Professors: progress across devices. Schema app_ai_for_professors.
--
-- NOT APPLIED. Copied byte for byte into claude-built-apps
-- `ai-for-professors/supabase/migrations/` and applied by the Plabs session at
-- the owner's approval gate (the owner's yes, 16 December 2026, "1-3 yes",
-- item 2), then checked with `check-schema`. Written to be applied twice;
-- once applied it never changes, and a fix goes in 0004_<name>.sql.
--
-- Shape (PLAN.md section 6, question 3's default; PManager's review of #21):
-- - For a signed-in learner, the progress kept in the browser also goes to the
--   shared database, and the two merge: the best score wins, the earliest pass
--   and first visit stay, the latest last visit stays, attempts take the
--   larger count. A tick (the course action per module, the capstone) and the
--   certificate name carry the time they were last set or cleared, and the
--   newer change wins, so unticking sticks on every device. sync_progress()
--   merges in one call and returns the merged record, which the browser saves.
-- - What is stored: per module, first and last visit, attempts, best score,
--   when it was passed, the course-action tick and when it changed; per
--   learner, the certificate name and whether the capstone is done, each with
--   when it changed; and when each row last changed. The "In your course"
--   notes and the capstone text are NOT stored: they never leave the browser
--   (CLAUDE.md, privacy). Kept until the person deletes it or their account.
-- - At most 100 module rows per person (the course has 28 modules).
-- - A person reads only their own rows (RLS); nobody else can, signed in or
--   not. Writes go only through sync_progress() and delete_progress().
-- - Deleting the account deletes the rows (on delete cascade).

create table if not exists app_ai_for_professors.module_progress (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  module text not null check (module ~ '^[a-z0-9-]{1,60}$'),
  first_visit timestamptz,
  last_visit timestamptz,
  attempts integer not null default 0 check (attempts between 0 and 10000),
  best real not null default 0 check (best between 0 and 1),
  passed_at timestamptz,
  action_done boolean not null default false,
  action_done_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, module)
);
comment on table app_ai_for_professors.module_progress is 'One row per learner and module: visits, attempts, best score (0..1), first pass, the course-action tick and when it changed. Own rows only; written by sync_progress(); at most 100 per person.';

create table if not exists app_ai_for_professors.learners (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  cert_name text check (char_length(cert_name) <= 80 and cert_name !~ '[[:cntrl:]]'),
  cert_name_at timestamptz,
  capstone_done boolean not null default false,
  capstone_done_at timestamptz,
  updated_at timestamptz not null default now()
);
comment on table app_ai_for_professors.learners is 'One row per learner: the name for the certificate and whether the capstone is done (a flag; the capstone text stays in the browser), each with when it changed. Own row only; written by sync_progress().';

alter table app_ai_for_professors.module_progress enable row level security;
alter table app_ai_for_professors.learners enable row level security;

drop policy if exists module_progress_select_own on app_ai_for_professors.module_progress;
create policy module_progress_select_own on app_ai_for_professors.module_progress for select to authenticated using (user_id = auth.uid());
drop policy if exists learners_select_own on app_ai_for_professors.learners;
create policy learners_select_own on app_ai_for_professors.learners for select to authenticated using (user_id = auth.uid());

revoke all on app_ai_for_professors.module_progress, app_ai_for_professors.learners from public, anon, authenticated;
grant select on app_ai_for_professors.module_progress, app_ai_for_professors.learners to authenticated;

-- The person's record as the browser keeps it (src/scripts/progress.ts,
-- SyncRecord): {modules: {slug: {...}}, certName, certNameAt, capstoneDone,
-- capstoneDoneAt}. Runs as the caller: RLS shows only their own rows.
create or replace function app_ai_for_professors.my_progress() returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'modules', coalesce((
      select jsonb_object_agg(m.module, jsonb_strip_nulls(jsonb_build_object(
        'firstVisit', m.first_visit,
        'lastVisit', m.last_visit,
        'attempts', m.attempts,
        'best', m.best,
        'passedAt', m.passed_at,
        'actionDone', m.action_done,
        'actionDoneAt', m.action_done_at)))
      from app_ai_for_professors.module_progress m where m.user_id = auth.uid()), '{}'::jsonb),
    'certName', l.cert_name,
    'certNameAt', l.cert_name_at,
    'capstoneDone', coalesce(l.capstone_done, false),
    'capstoneDoneAt', l.capstone_done_at))
  from (select 1) one
  left join app_ai_for_professors.learners l on l.user_id = auth.uid()
$$;

-- A time from the browser: null, or a finite ISO 8601 timestamp; anything else ('now', 'epoch', 'infinity') is
-- refused. Stable, not immutable: reading a time without a zone depends on the session's time zone.
create or replace function app_ai_for_professors.progress_time(v text) returns timestamptz
language plpgsql stable set search_path = '' as $$
declare
  t timestamptz;
begin
  if v is null then
    return null;
  end if;
  if v !~ '^\d{4}-\d\d-\d\d[T ]\d\d:\d\d' then
    raise exception 'bad_progress' using errcode = '22023';
  end if;
  t := v::timestamptz;
  if not isfinite(t) then
    raise exception 'bad_progress' using errcode = '22023';
  end if;
  return t;
end;
$$;

create or replace function app_ai_for_professors.sync_progress(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  k text;
  v jsonb;
  n integer;
  name_at timestamptz;
  cap_at timestamptz;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  if p is null or jsonb_typeof(p) <> 'object' or octet_length(p::text) > 64000 then
    raise exception 'bad_progress' using errcode = '22023';
  end if;
  if p ? 'modules' and jsonb_typeof(p->'modules') <> 'object' then
    raise exception 'bad_progress' using errcode = '22023';
  end if;
  select count(*) into n from jsonb_object_keys(coalesce(p->'modules', '{}'::jsonb));
  if n > 100 then
    raise exception 'bad_progress' using errcode = '22023';
  end if;

  for k, v in select key, value from jsonb_each(coalesce(p->'modules', '{}'::jsonb)) loop
    if k !~ '^[a-z0-9-]{1,60}$' or jsonb_typeof(v) <> 'object' then
      raise exception 'bad_progress' using errcode = '22023';
    end if;
    insert into app_ai_for_professors.module_progress as m
      (user_id, module, first_visit, last_visit, attempts, best, passed_at, action_done, action_done_at)
    values (
      uid, k,
      app_ai_for_professors.progress_time(v->>'firstVisit'),
      app_ai_for_professors.progress_time(v->>'lastVisit'),
      coalesce((v->>'attempts')::integer, 0),
      coalesce((v->>'best')::real, 0),
      app_ai_for_professors.progress_time(v->>'passedAt'),
      coalesce((v->>'actionDone')::boolean, false),
      app_ai_for_professors.progress_time(v->>'actionDoneAt'))
    on conflict (user_id, module) do update set
      first_visit = least(m.first_visit, excluded.first_visit),
      last_visit = greatest(m.last_visit, excluded.last_visit),
      attempts = greatest(m.attempts, excluded.attempts),
      best = greatest(m.best, excluded.best),
      passed_at = least(m.passed_at, excluded.passed_at),
      action_done = case when excluded.action_done_at > coalesce(m.action_done_at, '-infinity') then excluded.action_done when excluded.action_done_at is null and m.action_done_at is null then m.action_done or excluded.action_done else m.action_done end,
      action_done_at = greatest(m.action_done_at, excluded.action_done_at),
      updated_at = now()
    where (m.first_visit, m.last_visit, m.attempts, m.best, m.passed_at, m.action_done, m.action_done_at) is distinct from (
      least(m.first_visit, excluded.first_visit),
      greatest(m.last_visit, excluded.last_visit),
      greatest(m.attempts, excluded.attempts),
      greatest(m.best, excluded.best),
      least(m.passed_at, excluded.passed_at),
      case when excluded.action_done_at > coalesce(m.action_done_at, '-infinity') then excluded.action_done when excluded.action_done_at is null and m.action_done_at is null then m.action_done or excluded.action_done else m.action_done end,
      greatest(m.action_done_at, excluded.action_done_at));
  end loop;

  -- A refused sync changes nothing: the exception rolls back the rows above.
  select count(*) into n from app_ai_for_professors.module_progress where user_id = uid;
  if n > 100 then
    raise exception 'bad_progress' using errcode = '22023';
  end if;

  name_at := app_ai_for_professors.progress_time(p->>'certNameAt');
  cap_at := app_ai_for_professors.progress_time(p->>'capstoneDoneAt');
  -- Only a payload that says something about the learner writes a learner row.
  if p ? 'certName' or name_at is not null or coalesce((p->>'capstoneDone')::boolean, false) or cap_at is not null then
    insert into app_ai_for_professors.learners as l (user_id, cert_name, cert_name_at, capstone_done, capstone_done_at)
    values (
      uid,
      nullif(btrim(coalesce(p->>'certName', '')), ''),
      name_at,
      coalesce((p->>'capstoneDone')::boolean, false),
      cap_at)
    on conflict (user_id) do update set
      cert_name = case when excluded.cert_name_at > coalesce(l.cert_name_at, '-infinity') then excluded.cert_name when excluded.cert_name_at is null and l.cert_name_at is null then coalesce(excluded.cert_name, l.cert_name) else l.cert_name end,
      cert_name_at = greatest(l.cert_name_at, excluded.cert_name_at),
      capstone_done = case when excluded.capstone_done_at > coalesce(l.capstone_done_at, '-infinity') then excluded.capstone_done when excluded.capstone_done_at is null and l.capstone_done_at is null then l.capstone_done or excluded.capstone_done else l.capstone_done end,
      capstone_done_at = greatest(l.capstone_done_at, excluded.capstone_done_at),
      updated_at = now()
    where (l.cert_name, l.cert_name_at, l.capstone_done, l.capstone_done_at) is distinct from (
      case when excluded.cert_name_at > coalesce(l.cert_name_at, '-infinity') then excluded.cert_name when excluded.cert_name_at is null and l.cert_name_at is null then coalesce(excluded.cert_name, l.cert_name) else l.cert_name end,
      greatest(l.cert_name_at, excluded.cert_name_at),
      case when excluded.capstone_done_at > coalesce(l.capstone_done_at, '-infinity') then excluded.capstone_done when excluded.capstone_done_at is null and l.capstone_done_at is null then l.capstone_done or excluded.capstone_done else l.capstone_done end,
      greatest(l.capstone_done_at, excluded.capstone_done_at));
  end if;

  return app_ai_for_professors.my_progress();
end;
$$;
comment on function app_ai_for_professors.sync_progress(jsonb) is 'Merges the browser''s progress into the signed-in person''s rows (best score, earliest pass, earliest first visit, latest last visit, larger attempts; ticks and the certificate name by the newer change; with no time on either side, a tick stays and the incoming name wins) and returns the merged record. At most 100 module rows per person (security definer, search_path empty).';

create or replace function app_ai_for_professors.delete_progress() returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  delete from app_ai_for_professors.module_progress where user_id = auth.uid();
  delete from app_ai_for_professors.learners where user_id = auth.uid();
end;
$$;
comment on function app_ai_for_professors.delete_progress() is 'Deletes the signed-in person''s stored progress (security definer, search_path empty).';

revoke all on function app_ai_for_professors.my_progress(), app_ai_for_professors.progress_time(text), app_ai_for_professors.sync_progress(jsonb), app_ai_for_professors.delete_progress() from public, anon, authenticated;
grant execute on function app_ai_for_professors.my_progress(), app_ai_for_professors.sync_progress(jsonb), app_ai_for_professors.delete_progress() to authenticated;
