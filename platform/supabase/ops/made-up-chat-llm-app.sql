-- Register Made-Up Chat (https://made-up-chat.hintwise.org) with the HintWise
-- LLM gateway for its free replies, with the owner's limits (hintwise-workflow
-- projects/made-up-chat, SPEC.md section 6, "Steps outside the code", and
-- questions Q2 and Q3).
--
-- WRITTEN, NOT RUN. Run by PManager with the claude-built-apps Supabase admin
-- workflow (`sql` with this file), at the owner's approval gate, only after the
-- owner's further yes to switch free replies on (Q3; decisions/2027-01.md,
-- 2027-01-01T18:59Z: "switched on only after a further yes"), and after
-- PManager has checked the state of the gateway's cap race (inbox
-- 2026-12-31-platform-fix-gateway-reservation; SPEC.md section 9).
-- Then, in this order:
--   1. this file;
--   2. anon-setup made-up-chat --key-sha256=<hex> --app-key-only
--      (the sha256 of the repository secret MADE_UP_CHAT_APP_KEY, which only
--      the owner makes and adds);
--   3. the app's deploy with VITE_FREE_REPLIES: 'on' in made-up-chat/deploy/target.yml.
-- No migration creates this row.
--
-- The owner's yes to the amounts: 1 January 2027, "1jan18:48 yes all"
-- (card 2027-01-01T1748Z; decisions/2027-01.md, 2027-01-01T18:59Z,
-- "made-up-chat, free replies' limits"): $0.50 a day, $2 a week, $5 a month,
-- light tier only.
--
-- - One model only (allowed_models and default_model): the light tier's,
--   claude-haiku-5-5, the model the app asks for (made-up-chat/src/replies.ts
--   MODEL), with thinking off.
-- - max_tokens 1024: the app asks for 1024 (MAX_TOKENS); the gateway clamps
--   anything above.
-- - Caps (UTC windows): $0.50 a day, $2 a week, $5 a month for the app.
-- - All visitors share one stand-in user (anon-setup), so the per-person daily
--   cap is the app's daily cap; its default, $0.25, would stop them at half.
-- - app_key_only true: the gateway answers this app only for calls that carry
--   the app's own key (shared/0018), so no signed-in account can spend the
--   visitors' allowance directly, even between this file and anon-setup.
--   Until anon-setup has stored the key's hash, the app gets no answers at all.
-- - At the model's price ($0.10 / $0.50 per million tokens) one request of
--   three replies costs well under $0.001, so $0.50 a day is several hundred.
--
-- Idempotent: running it again resets the row to these values.
-- Kill switch, effective on the next call, no deploy:
--   update platform.llm_apps set enabled = false where slug = 'made-up-chat';

insert into platform.llm_apps
  (slug, enabled, default_model, allowed_models, max_tokens,
   cap_day_usd, cap_week_usd, cap_month_usd, cap_user_day_usd, app_key_only)
values
  ('made-up-chat', true, 'claude-haiku-5-5', array['claude-haiku-5-5'], 1024,
   0.50, 2.00, 5.00, 0.50, true)
on conflict (slug) do update set
  enabled = excluded.enabled,
  default_model = excluded.default_model,
  allowed_models = excluded.allowed_models,
  max_tokens = excluded.max_tokens,
  cap_day_usd = excluded.cap_day_usd,
  cap_week_usd = excluded.cap_week_usd,
  cap_month_usd = excluded.cap_month_usd,
  cap_user_day_usd = excluded.cap_user_day_usd,
  app_key_only = excluded.app_key_only;

select slug, enabled, default_model, allowed_models, max_tokens,
       cap_day_usd, cap_week_usd, cap_month_usd, cap_user_day_usd, app_key_only,
       exists (select 1 from platform.llm_app_anon a where a.slug = l.slug) as has_app_key
  from platform.llm_apps l where slug = 'made-up-chat';
