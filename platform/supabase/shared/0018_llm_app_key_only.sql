-- App-key-only apps (owner, 14 Dec 2026: "14dec06:46 yes all"; TR-lmct-1).
-- An app on the gateway's anonymous mode (shared/0013) shares one stand-in
-- user among all its visitors, so its per-person daily cap is usually set to
-- the app's daily cap. Without this switch any signed-in HintWise account
-- could call the gateway for that app directly, with its own prompt and none
-- of the app's own checks, and use up the day's free allowance.
--
-- One column on platform.llm_apps, default false (every existing app keeps
-- its behaviour). When true, the gateway refuses with 403 `app` every call for
-- the app, `check` included, that does not carry the app's own valid key
-- (`x-hintwise-app-key`, checked against platform.llm_app_anon); a wrong key
-- is still 401 `auth`. With the switch on and no llm_app_anon row, no call is
-- answered for the app on the HintWise key (fails closed).
--
-- Turn it on per app with SQL, e.g. ops/letmeclaudethat-app-key-only.sql, or
-- `anon-setup <slug> --key-sha256=<hex> --app-key-only`.
-- No new grants and no change to row level security: llm_apps keeps its
-- policies and grants from 0001 (signed-in users may read the row; the flag is
-- not a secret).
-- A gateway deployed before this file reads no such column and treats it as
-- off. Order: apply-shared (this file), then deploy-gateway, then the ops file.
-- Idempotent: safe to re-run.

alter table platform.llm_apps add column if not exists app_key_only boolean not null default false;
comment on column platform.llm_apps.app_key_only is 'When true, the LLM gateway answers this app only for calls that carry the app''s own key (x-hintwise-app-key, platform.llm_app_anon); any other call, a signed-in user''s included, is refused with 403 app.';
