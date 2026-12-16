-- AI for Professors' limits for the HintWise key (the owner, 16 December 2026,
-- question 24 of the course plan, "19-26 yes": the cheapest model by default,
-- 10 runs a person a day and 30 a week, the app's default $2 a day; then the
-- owner, 16 December 2026, "Double daily allowance for Ai-fir-professors":
-- 20 a day, and 60 a week so the week does not cut the day short). Run with
-- the Supabase admin workflow: `sql` with this file, after `migrate
-- ai-for-professors` (its 0001_gallery.sql registers the app disabled).
--   model: claude-haiku-5-5 only, max_tokens 1024 (the course's Run it here
--   asks for one short answer; one click in module 3 is three calls);
--   one person in this app: 20 calls a day, 60 a week, counted in successful
--   calls, so the per-person dollar caps in this app are off (null);
--   the app as a whole: $2 a day, $10 a week, $20 a month (the platform
--   defaults); one person across all apps keeps the default $0.25 a day.
-- Enables the app last, so the gateway answers it only with these numbers.
-- Idempotent: re-running sets the same numbers.
insert into platform.llm_apps (slug, enabled, default_model, allowed_models, cap_day_usd, cap_week_usd,
                               cap_month_usd, cap_app_user_day_usd, cap_app_user_week_usd,
                               cap_app_user_day_calls, cap_app_user_week_calls, max_tokens)
values ('ai-for-professors', true, 'claude-haiku-5-5', '{claude-haiku-5-5}', 2, 10, 20, null, null, 20, 60, 1024)
on conflict (slug) do update set
  enabled = excluded.enabled,
  default_model = excluded.default_model,
  allowed_models = excluded.allowed_models,
  cap_day_usd = excluded.cap_day_usd,
  cap_week_usd = excluded.cap_week_usd,
  cap_month_usd = excluded.cap_month_usd,
  cap_app_user_day_usd = excluded.cap_app_user_day_usd,
  cap_app_user_week_usd = excluded.cap_app_user_week_usd,
  cap_app_user_day_calls = excluded.cap_app_user_day_calls,
  cap_app_user_week_calls = excluded.cap_app_user_week_calls,
  max_tokens = excluded.max_tokens;
select slug, enabled, default_model, allowed_models, cap_day_usd, cap_week_usd, cap_month_usd, cap_user_day_usd,
       cap_app_user_day_usd, cap_app_user_week_usd, cap_app_user_day_calls, cap_app_user_week_calls, max_tokens
  from platform.llm_apps where slug = 'ai-for-professors';
