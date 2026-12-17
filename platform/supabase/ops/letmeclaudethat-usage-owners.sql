-- Read-only check before letmeclaudethat-app-key-only.sql (release of
-- claude-built-apps #99, step 4): every platform.llm_usage row for
-- letmeclaudethat should belong to the app's stand-in user (llm_app_anon).
-- Prints counts only, never ids (the workflow's log is public).
-- `other` above 0 means a signed-in account called the gateway as the app.

select count(*) as total,
       count(*) filter (where u.user_id = a.user_id) as stand_in,
       count(*) filter (where u.user_id is distinct from a.user_id) as other,
       count(*) filter (where u.user_id is distinct from a.user_id
                        and u.created_at > now() - interval '7 days') as other_7d
  from platform.llm_usage u
  cross join (select user_id from platform.llm_app_anon where slug = 'letmeclaudethat') a
 where u.app = 'letmeclaudethat';
