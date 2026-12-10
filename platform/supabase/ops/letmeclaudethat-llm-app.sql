-- Register Let Me Claude That (https://letmeclaudethat.hintwise.org) with the
-- HintWise LLM gateway, with its own strict limits.
--
-- Run by PManager with the claude-built-apps Supabase admin workflow (`sql` with
-- this file, copied to platform/supabase/ops/), ONLY after the owner's yes to
-- the numbers below. Pattern: platform/supabase/ops/photo2pgn-llm-caps.sql.
--
-- - Haiku only, so a request for any other model is refused.
-- - max_tokens 1024: the app asks for 800; the gateway clamps anything above.
-- - Caps (UTC windows): $0.50 a day, $2 a week, $5 a month for the app.
--   The owner confirmed them on 10 December 2026 ("2 caps yes", PManager's session).
--   Proposed 10 December 2026; the owner confirms or changes them.
-- - All anonymous visitors share one stand-in user (anon-setup), so the
--   per-person daily cap is set to the app's daily cap.
-- - At Haiku's price ($0.10 / $0.50 per million tokens) one answer costs at
--   most about $0.0006, so $5 a month is at least 8,000 answers.
--
-- Idempotent: running it again resets the row to these values.
-- Kill switch, effective on the next call, no deploy:
--   update platform.llm_apps set enabled = false where slug = 'letmeclaudethat';

insert into platform.llm_apps
  (slug, enabled, default_model, allowed_models, max_tokens,
   cap_day_usd, cap_week_usd, cap_month_usd, cap_user_day_usd)
values
  ('letmeclaudethat', true, 'claude-haiku-5-5', array['claude-haiku-5-5'], 1024,
   0.50, 2.00, 5.00, 0.50)
on conflict (slug) do update set
  enabled = excluded.enabled,
  default_model = excluded.default_model,
  allowed_models = excluded.allowed_models,
  max_tokens = excluded.max_tokens,
  cap_day_usd = excluded.cap_day_usd,
  cap_week_usd = excluded.cap_week_usd,
  cap_month_usd = excluded.cap_month_usd,
  cap_user_day_usd = excluded.cap_user_day_usd;

select slug, enabled, default_model, allowed_models, max_tokens,
       cap_day_usd, cap_week_usd, cap_month_usd, cap_user_day_usd,
       cap_app_user_day_usd, cap_app_user_week_usd, cap_app_user_day_calls, cap_app_user_week_calls
  from platform.llm_apps where slug = 'letmeclaudethat';
