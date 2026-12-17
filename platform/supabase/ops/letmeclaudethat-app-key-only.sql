-- Let Me Claude That's free allowance answers only the app's own server
-- (owner, 14 Dec 2026: "14dec06:46 yes all"; TR-lmct-1). After this, the
-- gateway refuses with 403 `app` any call for letmeclaudethat without the
-- app's key (`x-hintwise-app-key`), so a signed-in HintWise account can no
-- longer use up the day's free answers by calling the gateway directly.
--
-- Run by PManager with the claude-built-apps Supabase admin workflow (`sql`
-- with this file), at the owner's approval gate, ONLY after shared/0018 is
-- applied (apply-shared) and the gateway that reads the column is deployed
-- (deploy-gateway). Before 0018 this file fails on the missing column.
-- The app's server already sends the key on every gateway call; the visitor's
-- own-key path goes from the browser to Anthropic and is not affected.
--
-- Idempotent: running it again changes nothing.
-- To undo (no deploy needed, effective on the next call):
--   update platform.llm_apps set app_key_only = false where slug = 'letmeclaudethat';

update platform.llm_apps set app_key_only = true where slug = 'letmeclaudethat';

select slug, enabled, app_key_only,
       exists (select 1 from platform.llm_app_anon a where a.slug = l.slug) as has_app_key
  from platform.llm_apps l where slug = 'letmeclaudethat';
