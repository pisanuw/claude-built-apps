# AI for Professors: database migrations only

AI for Professors (https://ai-for-professors.hintwise.org) lives in its own
repository, pisan-labs/ai-for-professors. Its data sits in the shared HintWise
Supabase project, schema `app_ai_for_professors`, and its migrations are
applied from here with the Supabase admin workflow (`migrate ai-for-professors`,
then `expose-schema app_ai_for_professors` and `check-schema app_ai_for_professors`),
so they are recorded in `platform.migrations` like every other app's.

Copy each migration here byte for byte from that repository (check its
sha256), never edit an applied file, and put later changes in a new
`000N_...sql` file.

- `0001_gallery.sql`: the public gallery of claude.ai artifact links (share,
  thumbs up, report, hide at 3 reports, admin restore and unblock, 5 shares a
  person a day), from ai-for-professors commit 77d3d0f (PR #3, reviewed on the
  top tier), sha256
  0eb9fb4ea292f201a780f0b54b86c99af517baef0d9a87f5e18047479fbf6c18. It
  registers the app in `platform.llm_apps` disabled; its caps and enabling are
  `platform/supabase/ops/ai-for-professors-llm-caps.sql`, run right after.
- `0002_service_role_usage.sql`: grants the service role usage on the schema, so
  `admin_user_counts()` works for the HintWise admin list (as stepwise's 0002),
  from ai-for-professors commit 97fd042 (PR #11), sha256
  9f25a2743fdec6eca55f3ab2de627259d9c6bd097f5b20b00a8ed074e862821b.
