-- Register Share-a-Deck (https://share-a-deck.hintwise.org) with the HintWise
-- LLM gateway and switch it on, with its own limits (hintwise-workflow
-- projects/share-a-deck, SPEC.md question 1 and AC-51).
--
-- Run by PManager with the claude-built-apps Supabase admin workflow (`sql`
-- with this file) after milestone 4's release; milestone 4's release merges
-- this file and runs nothing. Pattern: ops/photo2pgn-llm-caps.sql.
-- The owner's yes to these limits: 20 December 2026, "20dec18:47 yes all"
-- (hintwise-workflow decisions/2026-12.md, 2026-12-20T18:24Z): the smallest
-- model only, max_tokens from milestone 4's measure, 10 decks a day and 30 a
-- week per person, $1 a day for the app.
--
-- - One model only (allowed_models and default_model), so no signed-in person
--   can send other prompts to a larger model under this app's name.
-- - max_tokens 5000: the app asks for 5000, enough for 40 cards and clues at
--   their longest at one token a character with thinking off (worked out, not
--   measured; it holds for the scripts measured), and a reply cut at it keeps
--   its complete cards; a typical deck of 30 is about 600 output tokens
--   (projects/share-a-deck/build/DECISIONS.md D-83, D-97).
-- - Each person in Share-a-Deck: 10 decks a day and 30 a week, counted in
--   successful calls (cap_app_user_day_calls, cap_app_user_week_calls); no
--   per-person dollar cap in the app (null), as photo2pgn does.
-- - The app as a whole: $1 a day. The week and month caps and the per-person
--   cap across apps keep their defaults ($10, $20, $0.25 a day), which these
--   numbers do not reach: at the model's price a 40-card deck costs well under
--   a cent.
--
-- Idempotent: running it again sets the same numbers.
-- Kill switch, effective on the next call, no deploy:
--   update platform.llm_apps set enabled = false where slug = 'share-a-deck';

insert into platform.llm_apps
  (slug, enabled, default_model, allowed_models, max_tokens,
   cap_day_usd, cap_app_user_day_usd, cap_app_user_week_usd,
   cap_app_user_day_calls, cap_app_user_week_calls)
values
  ('share-a-deck', true, 'claude-haiku-5-5', array['claude-haiku-5-5'], 5000,
   1.00, null, null,
   10, 30)
on conflict (slug) do update set
  enabled = excluded.enabled,
  default_model = excluded.default_model,
  allowed_models = excluded.allowed_models,
  max_tokens = excluded.max_tokens,
  cap_day_usd = excluded.cap_day_usd,
  cap_app_user_day_usd = excluded.cap_app_user_day_usd,
  cap_app_user_week_usd = excluded.cap_app_user_week_usd,
  cap_app_user_day_calls = excluded.cap_app_user_day_calls,
  cap_app_user_week_calls = excluded.cap_app_user_week_calls;

select slug, enabled, default_model, allowed_models, max_tokens,
       cap_day_usd, cap_week_usd, cap_month_usd, cap_user_day_usd,
       cap_app_user_day_usd, cap_app_user_week_usd, cap_app_user_day_calls, cap_app_user_week_calls
  from platform.llm_apps where slug = 'share-a-deck';
