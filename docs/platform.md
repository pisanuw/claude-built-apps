# HintWise platform: Supabase, sign-in, LLM gateway

The shared infrastructure every weekly build can use. Owner decisions of
9 November 2026: one substantial project per week instead of one small app a
day; reuse and restructure the existing Supabase project; Google sign-in plus
magic link (email through Resend; since 22 November 2026 an emailed 6-digit
code, section 2); LLM features either with the visitor's own
key or with the owner's key behind caps, with usage reported to the owner.
Netlify, Render, Supabase and Resend accounts are paid (owner, 10 Nov); the
usual architecture, need by need, is the table in BUILD_ROUTINE.md. The project found on 9 Nov
is shared with live apps, so every platform change is additive (section 1).

Admin tasks run from the **Supabase admin** GitHub Actions workflow
(`.github/workflows/supabase-admin.yml`, script `platform/supabase-admin.mjs`),
which holds the repo secrets `SUPABASE_ACCESS_TOKEN`, `SUPABASE_URL`,
`SUPABASE_DB_PASSWORD`, `SUPABASE_SERVICE_ROLE_KEY` (owner added them 9 Nov).
No cloud session holds them; the script prints names and booleans, never
values.

## 1. One Supabase project, one schema per app

- Project: `arktxlrlyceffyozdwhq` (`https://arktxlrlyceffyozdwhq.supabase.co`),
  named `upvoteme`, region us-east-1, Postgres 17. `inspect` on 9 Nov found it
  **shared with live apps**: UpvoteMe's tables in `public` (Account, Comment,
  Topic, Vote and the other NextAuth/Prisma tables), a quiz app in `public`
  (questions, answer_keys, attempts, quizzes, leaderboard, profiles),
  `public.chess_kv` (17 MB), and the `wcv` schema of the WCV Live Together
  community app (event signups, maintenance requests, posts), with storage
  buckets `deploy`, `upvoteme-files` and four `wcv-*` buckets; 13 auth users,
  none active in 30 days; Google sign-in on a different Google client
  (`989071206831-`), no custom SMTP, email limit 2 an hour, site URL
  how-of-happiness.netlify.app. **The restructure therefore adds and never
  removes:** every existing table, bucket and auth setting stays until the
  owner says otherwise.
- Shared platform tables live in their own schema `platform` (not `public`,
  which already has a `profiles` table). Each app owns a schema named
  `app_<slug with _>` (donation-receipts -> `app_donation_receipts`): dropping
  the schema retires the app, names never collide, and the browser client
  selects it with `createClient(url, anon, { db: { schema: 'app_x' } })`.
  A schema is reachable through the Data API only once it is listed in the
  PostgREST `db_schema` setting, a comma-separated string (today
  `public,graphql_public,wcv`); `expose-schema app_x` appends to it, then waits
  until the Data API serves the schema and sends the list once more if it does
  not (on 10 Nov PostgREST kept the old list for 25 minutes until then;
  `expose-schema app_x --reapply` does it by hand).
- Every app table has `user_id uuid not null default auth.uid() references
  auth.users(id) on delete cascade`, row level security on, and policies
  `using (user_id = auth.uid())` for select/insert/update/delete. `grant usage
  on schema app_x to authenticated; grant all on all tables in schema app_x to
  authenticated;` plus a default privileges line. Anonymous visitors get no
  grants in app schemas.
- Shared tables (`platform/supabase/shared/*.sql`, schema `platform`, exposed
  through PostgREST like an app schema):
  - `platform.profiles (id uuid pk references auth.users, email, display_name,
    created_at)`, created by `platform.ensure_profile()`, which an app calls after
    sign-in (Supabase refused a trigger on `auth.users`: "must be owner of
    relation users", 9 Nov); readable by its owner.
  - `platform.llm_apps (slug pk, enabled, default_model, allowed_models text[],
    cap_day_usd, cap_week_usd, cap_month_usd, cap_user_day_usd, max_tokens,
    created_at)`: one row per app that uses the gateway; the owner changes
    caps with SQL.
  - `platform.llm_usage (id, app, user_id, model, input_tokens, output_tokens,
    cache_read_tokens, cache_write_tokens, cost_usd numeric, ok, error,
    created_at)`: the ledger, written only by the gateway (service role),
    readable by nobody from the browser.
  - `platform.llm_reservations (id, app, user_id, amount_usd,
    paid_with_credit, created_at, expires_at)` (shared/0019): the gateway's
    calls in flight; service role only.
  - `platform.migrations (app, file, sha256, applied_at)`: which migration
    files have run (app `platform` for the shared SQL itself).
- Migrations live in `<slug>/supabase/migrations/NNNN_<name>.sql` and are
  applied in file order by `node platform/supabase-admin.mjs migrate <slug>`
  through the Management API query endpoint (works from IPv4 GitHub runners,
  needs no database password), each recorded in `platform.migrations`. The
  Deploy workflow runs it for every app whose `deploy/target.yml` has
  `supabase: true`, before the Netlify deploy, then `check-schema
  app_<slug_>` (read-only; since 10 Nov): row level security on every
  table, no anon table access, security definer functions with a fixed
  search_path, a signed-in stranger sees no real row, and Supabase's security
  advisor; a finding fails the deploy. Write migrations idempotently
  (`create table if not exists`, `create or replace function`) so a re-run is
  harmless.
- Public client values (URL and anon key) are public by design and live in
  `platform/supabase.json`; an app's Vite build reads them as
  `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (set in `target.yml` `env`).
  The service-role key stays in GitHub secrets and is used only by the usage
  report job.

## 2. Sign-in: Google and an emailed code, one account for every app

Email sign-in is an emailed 6-digit code (the link also works during the
move). Owner, 22 Nov 2026: "it should send a 6 digit code like upvoteme, so
all hintwise apps have the same approach to sign-in and magic link/code",
and "That should be the default for all new apps". The email carries both
the code and the link until every app that uses email sign-in has the
template's code box; then the link goes (a later change, once codes are
kept per address and browser: `platform/src/signin/README.md`, D-SC-3).
Google stays.

- Supabase Auth with one user pool: a visitor who signs in on one HintWise app
  is known to all of them (same `auth.uid()`), which is also why app data sits
  in per-app schemas rather than per-app projects.
- Providers: **Google**, today through the project's existing client
  (`989071206831-`); to use the HintWise Google Cloud client (ID starts
  `985338662899-`, docs/google-oauth.md) it needs the authorized redirect URI
  `https://arktxlrlyceffyozdwhq.supabase.co/auth/v1/callback` (owner action). **Email**: the email provider, used through the
  platform's `sign-in-link` function, which emails a 6-digit code above a
  sign-in link through Resend; Auth's own emails go through Resend's SMTP (`smtp.resend.com`, port 465, user `resend`, password
  the Resend API key, sender `sign-in@hintwise.org`, name `HintWise`).
  Passwords are not offered.
- Auth settings (set by `configure-auth`, PATCH `/v1/projects/{ref}/config/auth`),
  **additive because live apps share the project**: `uri_allow_list` keeps its
  four entries and gains `https://*.hintwise.org/**` (one subdomain label and
  any path; the apex is not matched and is not needed); `site_url` stays
  how-of-happiness.netlify.app until the owner moves that app (every app passes
  its own `redirectTo`, so the site URL only matters as a fallback);
  `external_email_enabled` is already true and `mailer_autoconfirm` false; the
  SMTP fields above are added (they lift the email limit from 2 to 30 an hour,
  `rate_limit_email_sent`, which `configure-auth` sets to 30).
  `--otp-length=N` sets `mailer_otp_length`, the digits of Auth's own email
  code (owner, 22 Nov 2026: 10; "Auth's own code" below); without
  `--google` or `--email-rate` it sends that key and nothing else.
  `--templates-no-code` runs alone (with `--dry-run` at most) and sends only
  the email template keys that print Auth's code, rewritten without it. Any
  other flag is refused before any API call, so a typo never runs the full
  patch. The Google
  client is **not** switched by default: the project signs in through client
  `989071206831-`; moving to the HintWise client (`985338662899-`) keeps the
  same Google identities (Google's `sub` is the same for every client) but is
  the owner's call, taken with `configure-auth --google` after the callback
  URI is on the HintWise client.
- In an app: `supabase.auth.signInWithOAuth({ provider: 'google', options:
  { redirectTo: location.origin + location.pathname } })`, and for email the
  platform's `sign-in-link` function, not `signInWithOtp` (next section; the
  template's `sendMagicLink` calls it and `verifySignInCode` checks the
  code); `onAuthStateChange` drives the UI.
  The shared template in `platform/templates/app/` has the sign-in
  controls for the right of the top bar (UpvoteMe's look: "Sign in with
  Google" and "Email code", whose panel holds the email form and then the
  code box), with a Google button that follows Google's branding guidelines
  (BUILD_ROUTINE.md, "Google sign-in button").
- **Google sign-in goes through Supabase** (owner, 9 Nov): the browser goes
  to Supabase, then Google, then Supabase's callback, then back to the app.
  No per-app Google setup: one callback URL on the Google client and the
  `https://*.hintwise.org/**` allow-list cover every app. The template asks
  Google for the account chooser (`prompt=select_account`) and creates the
  user's `platform.profiles` row after sign-in.
- **Custom domain** (owner will buy Supabase's add-on; delayed, 9 Nov): without it Google's
  screen says the user continues to `arktxlrlyceffyozdwhq.supabase.co`. The
  add-on serves the whole project API on a hintwise.org name (recommended
  `auth.hintwise.org`); the supabase.co address keeps working, and Auth uses
  the new name for OAuth callbacks the moment it is activated.
- Order, each step a "Supabase admin" dispatch unless marked owner:
  1. Owner, Google Cloud console, HintWise OAuth client (`985338662899-`):
     add the Authorized redirect URIs
     `https://arktxlrlyceffyozdwhq.supabase.co/auth/v1/callback` and
     `https://auth.hintwise.org/auth/v1/callback` (keep the existing ones),
     and on the consent screen set the app name HintWise with hintwise.org
     as an authorized domain.
  2. Done 9 Nov 17:34 CET. `configure-auth --google --dry-run`, then `configure-auth --google`:
     the project's Google provider moves from the older client
     (`989071206831-`) to the HintWise client. Existing Google users keep
     their accounts (same Google account id) and see a consent screen once;
     this includes WCV Live Together and how-of-happiness users.
  3. Passed 9 Nov 17:35 CET. `check-google`: starts a sign-in the way a browser does and reports the
     client, the callback URL, whether Google accepts them
     (`redirect_uri_mismatch` shows here) and where Supabase returns the
     user. No login needed; exits 1 when broken.
  4. Done 9 Nov 19:45 CET: the owner bought the custom domain add-on (name
     auth.hintwise.org).
  5. Run 9 Nov 19:49 CET (Cloudflare records created). `domain-setup auth.hintwise.org`: starts the hostname, creates its DNS
     records in Cloudflare (CNAME to `arktxlrlyceffyozdwhq.supabase.co`, DNS
     only, plus the TXT records Supabase lists) and asks Supabase to verify;
     `domain-status` until it reads `4_origin_setup_completed`.
  6. Done 9 Nov 20:04 CET (verified 20:03, status `5_services_reconfigured`).
     `domain-activate --callbacks-ready` (only after step 1's second URI),
     then `check-google --base=https://auth.hintwise.org` (passed 20:05 CET:
     Google is asked to return to `https://auth.hintwise.org/auth/v1/callback`
     through either address, and accepts it).
  7. Done 9 Nov. `url` in `platform/supabase.json` is `https://auth.hintwise.org` so
     new builds use it (and `keys` now writes it while the domain is active);
     apps already built keep working on the old address. The repo secret
     `SUPABASE_URL` stays the supabase.co address: the admin workflow reads the
     project ref from it.
- Branding: a verified Google consent screen also shows the HintWise name and
  logo instead of a domain; that verification is a separate Google review.

## Sign-in links and abuse limits

Approved by the owner on 10 Nov 2026 and revised after a security review the
same day. Built on branch `feat/sign-in-link`; nothing is deployed until the
steps below run.

Supabase's own magic-link limits are coarse: a fixed 60 seconds per
address, a per-IP limit and 200 emails an hour for the whole project, with
no escalation and no alerts. Sign-in links therefore go through the edge
function `sign-in-link` (public, `verify_jwt = false`, CORS only for the
pages of deployed apps). The contract is `platform/src/signin/README.md`. In
short:

- **Request.** `POST <url>/functions/v1/sign-in-link`, JSON body
  `{ email, redirectTo, app, browserId, turnstileToken?, withCode? }`.
  `withCode: true` (the template sends it) asks for the sign-in code above
  the link.
  - `redirectTo` must be a page of an allowed app: a label in
    `platform/src/signin/app-hosts.ts` (generated from the apps' `target.yml`
    by `npm run app-hosts` in `platform/`), or one of the external apps
    (`stepwise`). Never `auth` or another non-app name.
  - Only its origin and path are kept.
  - `browserId` is a random id kept in localStorage `hintwise.browserId`, a
    soft signal.
- **Answers.**
  - `{status:'sent'}` (200), with `withCode: true` when the email carries
    the code, `false` when the code could not be stored and the email went
    with the link only.
  - `{status:'suppressed', message}` (200): the address turned HintWise
    email off (next section).
  - `{status:'wait', retryAt}` (429, ISO time).
  - `{status:'challenge', siteKey, failed?}` (403).
  - `{status:'error', message}`.
- **Keys.**
  - The address counts as its canonical mailbox: no `+tag`, and Gmail dots
    and googlemail.com folded. The email still goes to the address as typed.
  - The IP counts by network: IPv4 as it is, IPv6 by its /64. It is read
    from `cf-connecting-ip` when that header is there, else the right-most
    `x-forwarded-for` entry. To be checked live after the deploy.
  - The IP is `unknown` when it does not parse as an address, or when it is
    private, loopback, link-local, CGNAT, reserved or one of Cloudflare's
    published proxy ranges. The list is hard-coded in
    `platform/src/signin/keys.ts`, dated 10 Nov.
- **Ladder per address and per browser.** The wait between links is 1, 3,
  5, 8, 13 and 21 minutes, then the sum of the previous two (34, 55, 89, ...),
  capped at 24 h. Only links since the key's last quiet day count: 24 h
  without any counted request resets it. Invalid and refused requests never
  count toward a ladder or a day count.
- **Per IP.**
  - Lenient, because classrooms and offices share an IP: 20 requests an
    hour pass freely, and above that the challenge is required.
  - Above 100 an hour from one known network, the answer is a wait and no
    row is written. An unknown IP has no hard limit, since all unknown
    requests share one key; it gets the challenge instead.
- **Challenge.** A Cloudflare Turnstile check is required when any of these
  holds:
  - the 10th request in 24 h for one address or one browser;
  - above 20 an hour from one IP network;
  - an unknown IP;
  - more than 100 links sent project-wide in the last hour, a brake that
    applies to every request.

  The widget covers hintwise.org and digital-student-assistant.com; it was
  created by the owner on 10 Nov. Its public site key is
  `platform/supabase.json` `turnstileSiteKey`. The secret is the repo secret
  `TURNSTILE_SECRET_KEY`, set as the function secret `TURNSTILE_SECRET`.

  A token passes only with action `sign-in` on a hintwise.org host. Without
  the secret, a due challenge pauses email sign-in (503 "Email sign-in is
  paused; try Google"); it never sends unchecked.
- **The link.** Auth's admin `generate_link` makes the token; for a
  first-time address GoTrue turns the magic link into a sign-up and creates
  the user. The email, from `HintWise <sign-in@hintwise.org>` through
  Resend, links to the app's own page with
  `?token_hash=<hash>&type=email&email_hint=<a***@example.com>`.

  The app calls `supabase.auth.verifyOtp({ token_hash, type: 'email' })`,
  which works in any browser. The template ignores an `email_hint` of the
  wrong shape. When another account is signed in, it asks "Switch to
  a***@example.com?" first. When the signed-in account has the same masked
  address, it says "Already signed in as a***@example.com" and offers "Use
  the link instead", since masks collide.
- **The code** (owner, 22 Nov 2026; decisions D-SC-1 to D-SC-8 in
  `platform/src/signin/README.md`, "Sign-in codes"). With `withCode`,
  sign-in-link makes its own 6 random digits (not Auth's `email_otp`, which
  anyone could try at Auth's public `/verify`), stores an HMAC of them with
  the link's token hash in `platform.sign_in_codes`
  (`platform/supabase/shared/0017_sign_in_codes.sql`), and puts the code in
  the body above the link. Never in the subject (owner, 22 Nov 2026): every
  sign-in email of an app keeps the link-only email's subject, `Your sign-in
  link for <App>`, so a mailbox threads them, and the inbox preview line is a
  preheader without the code. The browser checks a code with
  `{ action: 'verify', email, code, browserId }`; the function counts it
  under a row lock and, for the right code, answers the token hash, which
  the browser turns into a session with the same `verifyOtp` call as the
  link. A code works 10 minutes, once, only in the browser that asked (a
  try from another browser counts nothing), and the 5th wrong code voids
  it. A newer code for the address replaces it, whoever asked; before the
  link goes, codes must be kept per address and browser (D-SC-3). `mailer_otp_exp` (default an hour)
  stays, and the link keeps it during the move. Apps that do not ask get
  the link-only email.
- **Auth's own code** (owner, 22 Nov 2026: "I do not want that 10-digit
  code ever showing", then "10 digits yes"). Auth makes its own email code
  (the hook payload's `token`), which anyone with the anon key can try at
  Auth's `/verify`. No email shows it: `auth-email-hook` sends links and
  notices only, sends Auth's `email` type as the magic link with
  `type=email`, and refuses `reauthentication`, whose only content is the
  code. `configure-auth --otp-length=10` makes it 10 digits
  (`mailer_otp_length`, 6 to 10); links (token hash) and HintWise's own
  6-digit code do not depend on it, and `mailer_otp_exp` stays. Nor do
  Auth's own templates, once `configure-auth --templates-no-code` has run
  (owner, 23 Nov 2026: "take code out"): it rewrites every template that
  prints the code, an empty one whose built-in default does included, and
  sends only those keys; `inspect` shows which print it, never the text.
  `platform/src/signin/README.md`, "Auth's own code".
- **Log.** Every request is a row in `platform.sign_in_requests`: hashed
  keys (HMAC-SHA256 under the function secret `SIGN_IN_HASH_KEY`), app,
  outcome, detail. Rows are kept 30 days. Only the service role touches it,
  through RPCs in `platform/supabase/shared/0002_sign_in.sql`.
- **Alerts.** These go to `ADMIN_EMAIL` from `builder@hintwise.org`, at most
  one per kind an hour. They fire when:
  - one IP or browser asks for 5 or more addresses in an hour;
  - one address is asked for 5 or more times in an hour;
  - 3 or more checks fail from one IP in an hour;
  - the hook refuses an email;
  - more than 100 links go out in an hour.
- **Closing the side door.** Supabase's Send Email hook, the function
  `auth-email-hook`, takes every auth email once it is switched on.
  - Magic links (Auth's `email` type too, as a link), sign-ups and password
    recovery are sent only for the apps outside HintWise on this project,
    the hosts in
    `HOOK_EXTERNAL_HOSTS`. That list is computed from the auth redirect
    allow-list and site URL by `set-sign-in-secrets`; rerun it after
    changing the allow-list.
  - The same four for a hintwise.org page or an unknown host are refused
    with 403 "Use the HintWise sign-in-link service", logged, and raise the
    bypass alert. HintWise apps send them through sign-in-link.
  - Invite, email change (both messages) and account notices are sent for
    every host.
  - No email carries Auth's own code: `reauthentication`, which is only
    that code, is refused for every host, with "Email confirmation codes
    are off. Sign out and back in, then make the change." (owner, 22 Nov
    2026).
  - Everything the hook sends goes through the same per-address ladder. A
    due wait refuses it.

  **Switching it on changes every app on the shared project.** Every email
  is laddered. qualified-overtime-checker, whose
  `src/lib/auth.ts` still calls `signInWithOtp` (10 Nov), loses its email
  sign-in until it moves to `sign-in-link`.

  `email-hook check` lists every app in this repo that still calls
  `signInWithOtp`, `signUp` or `resend`. `email-hook on` refuses while there
  is one, unless given `--allow-otp-apps`, and refuses with an empty
  `HOOK_EXTERNAL_HOSTS` unless given `--accept-external-breakage`. It also
  prints which types are refused or sent for which hosts.

Deployment order, each step a "Supabase admin" dispatch:

1. `apply-shared`, which runs `0002_sign_in.sql` (and, for the code,
   `0017_sign_in_codes.sql`).
2. `check-schema platform`.
3. `deploy-function sign-in-link`.
4. `deploy-function auth-email-hook`.
5. `external-hosts`, to read the list first, then `set-sign-in-secrets`.
6. After the owner's yes: `email-hook check`, then `email-hook on --dry-run`,
   then `email-hook on`. This sets `hook_send_email_enabled`,
   `hook_send_email_uri` and `hook_send_email_secrets` in the auth config,
   with the same fresh secret as the function. `email-hook off` switches the
   hook off again.

## Email footer, logo and opt-out

Owner decisions of 11 Nov 2026; built on branch `feat/email-footer-optout`.
The contract is `platform/src/signin/README.md`.

- **Every email** (sign-in-link and auth-email-hook) has Reply-To
  `support@hintwise.org` and a header: the logo
  (`hintwise-wordmark-email@2x.png` at 100x28, alt "HintWise") from the one
  setting `EMAIL_LOGO_URL`, or the text wordmark "HintWise" in deep indigo
  `#312E81`, bold, 18px. The button and links are deep indigo, lightened
  in dark mode; coral stays in the logo.
- **Footer** of every visitor email, text and HTML: why this address got it
  (per type), "Questions or trouble signing in? support@hintwise.org (or
  just reply).", "HintWise builds tools for small businesses, startups and
  educators. More apps: hintwise.org", and "Stop all email from
  HintWise (sign-in links too)". The More apps link was
  studio.hintwise.org (it answers 301 to hintwise.org) until 10 Dec 2026;
  a function sends the new one from its next deploy (sign-in-link,
  auth-email-hook, app-notify). No postal address (owner): every
  HintWise email is transactional, app-notify included (only what the
  person opted into about the app they use, never promotion as its
  purpose). Promotional email would first need a PO box in the footer
  (CAN-SPAM).
- **Opt-out, level 2 (global), built now.** The footer link goes to the
  `email-optout` function on `https://auth.hintwise.org/functions/v1/email-optout`
  (the custom domain: Supabase serves HTML from functions only there, see
  [its limits page](https://supabase.com/docs/guides/functions/limits)).
  - The footer's token, `v1.<mailbox hash>.<HMAC under EMAIL_OPTOUT_SECRET>`,
    can only stop email and never expires; no address in the URL.
  - GET only asks (mail scanners open links); the confirm button POSTs, then
    "Done" with an Undo button. Undo carries its own token, signed for undo
    only, that expires after an hour. No JavaScript needed.
  - The list, `platform.email_optouts`, holds the keyed hash of the
    canonical mailbox and a scope (`all`); level 1 (per app, `app:<slug>`)
    comes with the app-notify sender (see "App-notify", built on
    `feat/app-notify`, not deployed).
  - sign-in-link answers `suppressed` instead of sending. auth-email-hook
    sends nothing to the address: sign-in emails and notices are answered as
    sent (so a recovery request does not reveal the opt-out, and a notice
    never fails a change), invite and email change are refused
    (reauthentication is refused for everyone). So an opted-out user cannot change their account's email
    address until email is back on.
  - Support: `email-optout status|add|remove` with the address in the
    workflow's `email` input, masked in the log, which shows only the
    action, the time and the hash prefix. `add` on any request. `remove`
    only on a request sent from that address that passes DMARC, or after a
    confirming reply from it. The suppressed messages say "write to
    support@hintwise.org from this address".
- **Brand files.** `brand-upload` puts the PNGs and `favicon.ico` of
  `platform/brand` (no SVG: a public SVG can run script on
  auth.hintwise.org) in the public Storage bucket `brand` with a one-day
  cache, so a changed image takes up to a day to show. The logo is
  `https://auth.hintwise.org/storage/v1/object/public/brand/hintwise-wordmark-email@2x.png`.
- **Where the opt-out does not hold (fail open).**
  - `email-hook off`: Auth sends its own emails again, without the hook,
    and ignores the list (sign-in-link still checks it). It uses the
    project's templates through Resend SMTP. Auth's built-in
    reauthentication template prints Auth's code (subject and body), so
    until `configure-auth --templates-no-code` has run the code can show
    again while the hook is off. Once it has run, and `inspect` says no
    template prints a code, the code is out of Auth's templates too.
  - Rotating `SIGN_IN_HASH_KEY` or `EMAIL_OPTOUT_SECRET` silently drops
    every opt-out (the list is keyed by the hash) and breaks every stop
    link already sent. Never rotate them without migrating the table; the
    addresses are not stored, so in practice never.
  - Aliases the canonical mailbox does not fold (Yahoo `-` addresses,
    Fastmail subdomains, iCloud aliases) are separate addresses.
- **Failing closed.** Without 0003, sign-in-link and auth-email-hook send
  no email at all, so `deploy-function` refuses to deploy them until
  `optout-ready` sees `platform.email_optout_check` answer.

Ship order, each a "Supabase admin" dispatch after the owner's yes:

1. `apply-shared` (runs `0003_email_optout.sql`), then
   `check-schema platform`. First: without the table, both functions
   send nothing (and the deploy guard refuses them).
2. `brand-upload`: it prints `EMAIL_LOGO_URL=` once the logo is served.
3. `set-sign-in-secrets`: generates `EMAIL_OPTOUT_SECRET` once and sets
   `EMAIL_LOGO_URL`.
4. `deploy-function email-optout`, then `deploy-function sign-in-link`,
   then `deploy-function auth-email-hook`.
5. `email-hook check`.

## App-notify

**Status: not applied, not deployed. It waits for the owner's yes.** The
owner approved the design on 10 and 11 Nov 2026, and it was built on branch
`feat/app-notify` (13 Nov). The contract and the full details are in
`platform/src/notify/README.md`.

- **What it does.** A daily edge function, `app-notify`, handles each
  registered app. It reads the app's public feed
  (`https://<slug>.hintwise.org/releases.json`, shaped as `{ app, items: [{
  id, title, url, date, summary }] }` with stable ids) and the app's opt-in
  rows. Then it emails each opted-in person the items they have not been
  sent yet. Several items go out bundled in one email, and nobody gets more
  than one email per app per day (UTC). Each run sends at most 200 emails.
- **Email.** It comes from `<App name> <<slug>@hintwise.org>` with Reply-To
  `support@hintwise.org`, and has the same header and footer as the other
  emails. The footer has two links: "Turn off <App> emails" (per app) and
  "Stop all email from HintWise". The email also carries the headers
  `List-Unsubscribe` (an https link and `mailto:support@hintwise.org`) and
  `List-Unsubscribe-Post: List-Unsubscribe=One-Click` (RFC 8058). It is
  transactional, so it has no postal address.
- **Opt-out level 1, per app.** It uses scope `app:<slug>` in
  `platform.email_optouts`. The token versions `a1` (stop) and `w1` (undo,
  one hour) carry the slug in the signed text, so a token for one app
  cannot stop another, and a token for one scope cannot be used for another
  scope. `email-optout` handles them alongside the unchanged `v1`/`u1`
  pages, and accepts the one-click POST only for `a1`. A person who opted
  out of `all` or out of `app:<slug>` is skipped.
- **Registry.** `platform.notify_apps` (`0011_app_notify.sql`) holds the
  slug, the display name and the feed URL (https on the app's own host
  only). It also names where the opt-in flag lives: a table in the app's own
  schema `app_<slug>`, a uuid user column and a boolean flag column. These
  identifiers are limited by regex check constraints and quoted with
  `format('%I')` in `platform.notify_opted_in`. Only the Supabase admin
  writes the registry; the service role reads it and sets `seeded_at`. The
  app grants `service_role` `select` on its opt-in table. StepWise's entry
  will be `app_stepwise.preferences` with the flag `notify_new_pages`.
- **First run.** The first run after an app is enabled only records what is
  already in the feed (seed). Only items first seen after that are emailed,
  and only within 14 days.
- **Records.** `platform.notify_items_seen` stores each item id and when it
  was first seen. `platform.notify_sends` has one row per person, app and
  day, holding the item ids, the status and Resend's id or the error.
- **Caller.** The function has `verify_jwt = false` and requires the header
  `x-app-notify-secret` (`APP_NOTIFY_SECRET`, at least 32 characters,
  checked in constant time). The anon key is public, and the service-role
  key does not belong in a scheduler.
- **Feeds.** Each feed is fetched with a 10 s timeout and a 256 KB cap.
  Redirects are followed only on the app's own host, and at most 100 items
  are read. Titles and summaries are cleaned to one line and escaped in the
  HTML.

Ship order, each step a "Supabase admin" dispatch after the owner's yes:

1. `apply-shared` (`0011_app_notify.sql`), then `check-schema platform`.
2. Set the function secret `APP_NOTIFY_SECRET`, generated once.
   `set-sign-in-secrets` does not set it yet.
3. `deploy-function app-notify`.
4. `deploy-function email-optout` (per-app pages and one-click).
5. Register the app with SQL (in `platform/src/notify/README.md`). Then run
   once with `{"dryRun": true}`, and once for real, which only seeds.
6. Later, schedule it daily with pg_cron and pg_net.

## Account deletion

"Delete my account" (platform/templates/app/src/lib/account.ts, shown by
the sign-in panel, in the person's panel next to Sign out) lets a signed-in person delete their
account. The `delete-account` edge function
(platform/src/account/delete-service.ts) checks the session token, needs a
sign-in from the last 15 minutes and the word DELETE, then asks every outside
app to forget the person (below), and only when all of them are done runs
`platform.delete_hintwise_data(uid)` (shared/0004_account_deletion.sql):

- In `platform` and every `app_%` schema, each column with a foreign key to
  `auth.users` is handled: its rows are deleted, or set to null where the key
  says `on delete set null` (`llm_usage` keeps its cost rows without the
  person). `platform.email_optouts` is kept: it holds only a keyed hash, and a
  "Stop all email" must outlive the account.
- The project is shared with apps that are not HintWise (the 11 Nov
  inventory, `queries/auth-user-references.sql`: `wcv` with 18 cascading
  columns, `public.profiles`, and `public.attempts.user_id` with no key). The
  function deletes the sign-in (Auth admin API) only when none of their tables
  refer to the person; otherwise the sign-in stays and the person is told to
  email support@hintwise.org to remove it. Columns with no foreign key are
  listed in `platform.account_soft_references`. Tables another app fills
  automatically for every sign-in (a trigger on `auth.users`) do not count:
  they are listed in `platform.account_auto_references` (0005; today
  `public.profiles`, from `public.handle_new_user`), and their rows go with
  the sign-in by cascade.
- **Outside apps** (owner, 22 Dec 2026: "Do the full fix afterwards"). An app
  that keeps a person's data in its own store is listed, with its forget
  address, in `platform/src/account/outside-apps.ts` (`OUTSIDE_APPS`, the one
  list; today Autocomplete Mess, `https://autocomplete-mess.hintwise.org/api/forget`).
  Before it deletes anything, the function sends each one, all at once,
  `POST <forgetUrl>` with `Authorization: Bearer <the person's session token>`
  (the same token, already checked as recent) and `{"confirm":"DELETE"}`, with
  8 seconds to answer and no redirect followed.
- **The forget contract**, which an app answers before it is listed:
  - it checks the token itself (`GET https://auth.hintwise.org/auth/v1/user`
    with the public anon key), removes everything it keeps for that account,
    and answers 200 `{"forgotten": true}` (removed) or `{"forgotten": false}`
    (nothing was stored, also on a repeat);
  - it never logs, stores or forwards the `Authorization` header or the
    token: it sends it only to the sign-in service to check it. The token
    reads and writes the person's rows in every HintWise app until it
    expires, so a listed app's function is reviewed for that before it joins
    the list;
  - anything else (another status, a redirect, no boolean `forgotten`, an
    answer over 4 KB, no answer in time) is a failure.
- **When an outside app fails**, nothing more is deleted, and the person gets
  503 "We could not confirm that your data in <app> was removed, so your
  account was not deleted. Try again in a minute, or email
  support@hintwise.org." ("Try again later" when the app answered 429, whose
  limit may last the hour; "could not confirm", because a late or lost answer
  may follow a removal that happened). So
  the account is never deleted while an outside app may still hold the
  person's data. An app's forget cannot be undone, though: an app that
  removed the data and answered late, or answered done beside one that
  failed, has already forgotten the person while the account stays, and it
  answers "nothing stored" on the retry, which finishes the job. Likewise,
  if every app answered done and `delete_hintwise_data` then fails, the
  outside data is gone and the account stays until a retry.
- **Where the token goes:** only to a `https://<label>.hintwise.org/<path>`
  address with the app's own label, and only when that label is on the
  sign-in allow-list (`isAppLabel`: the generated app-hosts list or
  `EXTERNAL_APP_LABELS`), checked in code before any request and tested. Take
  an app out of `OUTSIDE_APPS`, and redeploy delete-account, before its site
  is retired, so its name never gets anyone's token.
- **Not reached yet** (`NOT_REACHED_APPS`). The rule: every HintWise app (one
  served at `https://<app>.hintwise.org`) that keeps a person's data outside
  the shared project, under their HintWise sign-in or their email address, is
  in `OUTSIDE_APPS` or here; data in the project with no key to `auth.users`
  counts as outside. Today: UpvoteMe (NextAuth users in `app_upvoteme`, with
  no key to `auth.users`), PasteMD (users and posts in Netlify Blobs, keyed by
  email address), YPai (conversations and saved keys in SQLite on its Render
  server), Chess TD (its own accounts, Google sign-in on its Render server,
  `td.hintwise.org`) and MeetMe (its own accounts and calendar access, Google
  sign-in on its Netlify functions; both from docs/google-oauth.md). Each
  moves to `OUTSIDE_APPS` once it answers the forget contract at its
  hintwise.org address; then delete-account is redeployed. The messages name
  them, so they say no more than is done:
  - before deleting, the template's "Delete my account" description says "It
    does not reach UpvoteMe, PasteMD, YPai, Chess TD or MeetMe: delete what
    you made there first." (while that can still be done: an app keyed to the
    sign-in cannot be reached once it is gone);
  - after, the success message reads "Your account is deleted, and so is your
    data in every HintWise app but UpvoteMe, PasteMD, YPai, Chess TD and
    MeetMe. If you used any of them, delete what you made there, or email
    support@hintwise.org." The function sends it with `deleted`, and the
    template shows the function's words (its own `DELETED_MESSAGE` and the
    description are the same text, kept equal by a platform test).
- The log holds counts and outcomes only (an error logs its SQLSTATE code; an
  outside app that failed logs its label and the kind of failure). It never
  says whether an outside app held anything for the person.
- Rules for app schemas: every table holding a person's rows has a foreign
  key to `auth.users(id)`, and a table that points at another app table uses
  `on delete cascade` (a `no action` key there makes the delete fail, and the
  person gets an error until it is fixed); no `force row level security`
  (the function runs as the migration role, which would then delete nothing).
- A sign-in counts as recent from the session's own `amr` timestamp, not the
  user's `last_sign_in_at`. After "data-deleted" the app signs out every
  session of the person (scope global).
- Known small race: if another app creates a row for the person between the
  check and the sign-in's removal, that row cascades away with it. Likewise,
  an outside app that writes for the person (a game open in another tab)
  between its forget and the sign-in's removal keeps that write, under an
  account that no longer exists.

## 3. LLM calls: bring your own key, or the owner's key behind caps

Two modes, both offered by any app that uses a model; the app works without a
model wherever deterministic code does the job.

- **Bring your own key (BYOK).** The visitor pastes their Anthropic key; it is
  kept in their browser's localStorage and sent only to `api.anthropic.com`
  (the browser SDK with `dangerouslyAllowBrowser`, header
  `anthropic-dangerous-direct-browser-access: true`). Nothing reaches HintWise;
  no sign-in needed; no cost to the owner.
- **HintWise key via the gateway.** Signed-in users only (Google or the
  emailed code or link). The browser calls the Supabase Edge Function `llm-gateway`
  (`https://arktxlrlyceffyozdwhq.supabase.co/functions/v1/llm-gateway`) with the
  user's session token and a body `{ app, model?, max_tokens?, system?,
  messages, tools?, thinking?, output_config?, stream? }` (a subset of the
  Messages API). The function:
  1. checks the user (`auth.getUser`) and that `llm_apps` has an enabled row
     for `app`, and that `model` is in its `allowed_models` (default:
     `default_model`);
  2. sums `llm_usage.cost_usd` for the app over the current UTC day, ISO week
     and calendar month, for the user over the day (all apps), and for the
     user in this app over the day and week; refuses with HTTP 429 and
     `{ error: 'cap', scope: 'app-day' | 'app-week' | 'app-month' |
     'app-user-week-calls' | 'app-user-week' | 'app-user-day-calls' |
     'app-user-day' | 'user-day', resets_at }` when any cap is reached
     (since 0007 the user's successful calls in the app are counted too).
     Since 0019 the same step reserves the call ("Reservations", below);
  3. calls Anthropic with the `ANTHROPIC_API_KEY` function secret,
     `max_tokens` capped at the app's `max_tokens` (default 4096), thinking
     and effort at the model default unless the request sets them (below);
  4. replaces the reservation by one `llm_usage` row (tokens, cost from the pricing table below,
     ok/error) and returns the Messages API response unchanged, or with
     `stream: true` passes the events on (below).
- **App-key mode, for visitors who are not signed in** (owner, 15 Nov:
  "1a"; `shared/0013_llm_app_anon.sql`). An app's own server sends
  `x-hintwise-app-key: <secret>` with the public anon key as the bearer; when
  the secret's sha256 matches the app's `platform.llm_app_anon` row (admin
  command `anon-setup <slug> --key-sha256=<hex>`), the call runs as the
  row's stand-in user, so every cap counts all such visitors as one person.
  Browsers cannot send the header.
  - **App key only** (owner, 14 Dec: "14dec06:46 yes all";
    `shared/0018_llm_app_key_only.sql`). `llm_apps.app_key_only`, default
    false. When true, the gateway refuses with 403 `app` every call for the
    app that does not carry the app's own valid key, `check` included, so a
    signed-in account cannot spend the visitors' shared allowance directly; a
    wrong key is still 401. Set with `anon-setup ... --app-key-only` or SQL.
    Order to ship: `apply-shared`, then `deploy-gateway`, then the ops file.
    Let Me Claude That: `ops/letmeclaudethat-app-key-only.sql`.
- **Thinking and effort** (Claude API documentation, checked 18 Nov).
  - All three models run adaptive thinking when a request has no `thinking`
    field. So a reply can begin with a `thinking` block (its text is empty
    by default), and thinking counts toward `max_tokens`.
  - The gateway passes two settings from an allow-list
    (`platform/src/gateway/thinking.ts`). Anything else is a 400 before the
    call.
    - `output_config: { effort }`: `low`, `medium`, `high`, `xhigh` or
      `max`, on all three models. The defaults are `medium` on
      `claude-opus-5-5` and `claude-haiku-5-5` and `high` on
      `claude-sonnet-5-5`; `low` thinks least.
    - `thinking: { type }`: `adaptive` on all three. `between_tools` on
      `claude-sonnet-5-5` and `disabled` on `claude-haiku-5-5` turn
      thinking before the reply off; both need effort `high` or below.
    - `claude-opus-5-5` cannot turn thinking off. Lower its effort instead.
    - No other field inside either object (`display`, `budget_tokens`,
      `format`), and neither for a model outside the table.
  - Whatever the setting, read every content block by its `type` (never
    `content[0]`), and leave room for thinking in `max_tokens`.
- **Streaming** (owner, 18 Nov: "1b"; YPai first).
  - The body takes `"stream": true`, a boolean; anything else is a 400.
    Without it nothing changes.
  - Every check above runs first. Then the gateway calls Anthropic with
    streaming and passes its server-sent events on unchanged, as
    `text/event-stream`, with the same CORS headers.
  - **Counting** (`platform/src/gateway/stream.ts`):
    - input and cache tokens and the model come from `message_start` (a
      fallback model when the refusal fallback ran); output tokens come from
      `message_delta`, whose counts are cumulative;
    - exactly one `llm_usage` row is written when the stream ends: `ok` on
      `message_stop`, an error otherwise;
    - **when the output is unknown,** the row counts the request's whole
      `max_tokens` as output: the most the call can cost. That happens when
      `message_start` came but no final `message_delta`, because the worker
      ended or the upstream broke or stopped early. The real count is
      unknown there, and thinking streams no text under the default display,
      so nothing smaller is safe. An error before `message_start` records no
      output.
  - **Errors:**
    - an error before the first event (an HTTP error, or an `error` event
      first) is the usual 502 JSON answer;
    - an `error` event mid-stream is passed on unchanged and recorded;
    - when the upstream breaks or ends without `message_stop`, the gateway
      sends an `error` event of type `api_error` itself.
  - **When the caller goes away** (amended item 5, PManager, 18 Nov
    08:45Z), the gateway stops sending to it, but it does not stop the model.
    - It reads the upstream to its end and records the real usage, as for
      a non-streaming call whose caller leaves.
    - So closing a stream early saves nothing: the whole reply is generated,
      paid for and counted. If it reaches `message_stop`, the row is `ok`
      (a counted call, so the call caps hold), with the note `ClientLeft` in
      its `error` column.
    - The worker stays alive for this (`EdgeRuntime.waitUntil`), within its
      wall-clock limit. If that runs out first, the row counts `max_tokens`,
      as above.
  - **Credits:** a reserved credit is refunded when the call fails (an
    upstream error, a broken stream, a shutdown), and the row then records
    `paid_with_credit` false, so its cost counts for the person's own caps.
    A credit is not refunded when the caller goes away; that call ran to its
    end. The non-streaming path records refunded rows the same way.
- **Edge Function limits for a long stream** (Supabase documentation,
  checked 18 Nov).
  - A worker stops at its wall-clock limit: 150 s on the Free plan, 400 s on
    paid plans. The limit counts from the worker's start, and a worker can
    serve several requests, so a stream can be cut before 400 s.
  - The request idle timeout, 150 s, applies until the response starts (a
    504). A stream starts at `message_start`.
  - CPU time is 2 s per request, not counting time spent waiting for I/O.
    In a Node test, the event parser used 30 to 80 ms of CPU for a
    128K-token stream.
  - When the runtime is about to stop the worker (`beforeunload`), the
    gateway ends each open stream with an `error` event and records it,
    with `max_tokens` as the output unless `message_delta` had come.
  - So split work that needs more than a few minutes of output into several
    calls.
- **Caps (owner, 9 Nov):** per app $2/day, $10/week, $20/month; per user
  $0.25/day (recommendation taken 9 Nov; change in `llm_apps`). Backstop: a
  monthly spend limit in the Anthropic console (owner action).
- **An app's own limits** (owner, 12 Nov: "its own limits inside the HintWise
  gateway"; "the project might have stricter limits"). Every app's row in
  `llm_apps` has its own day, week and month caps; lower them for a stricter
  app. Since `shared/0006_llm_app_user_caps.sql` an app can also cap one
  user's spend in that app alone, per UTC day (`cap_app_user_day_usd`) and per
  ISO week (`cap_app_user_week_usd`); null, the default, means no such cap.
  `cap_user_day_usd` still counts the user across all apps. The gateway sums
  them with `platform.llm_spend_app_user` and refuses with scope
  `app-user-day` or `app-user-week`. Order to ship: `apply-shared`, then
  `deploy-gateway`. Example:
  `update platform.llm_apps set cap_day_usd = 1, cap_app_user_day_usd = 0.10,
  cap_app_user_week_usd = 0.40 where slug = 'photo2pgn';`
- **Caps in readings and check mode** (owner, 13 Nov: "1 check, 2 yes 3/9").
  Since `shared/0007_llm_app_user_call_caps.sql` an app can cap one user's
  successful calls in that app per UTC day (`cap_app_user_day_calls`) and per
  ISO week (`cap_app_user_week_calls`); scopes `app-user-day-calls` and
  `app-user-week-calls`, checked before the dollar caps of the same window.
  The gateway reads sums and counts from `platform.llm_spend_and_calls`
  (the older functions stay). A body `{ app, check: true }` makes no model
  call and returns `allowance()` from `platform/src/gateway/caps.ts`: allowed,
  scope, resets_at, app_open, the person's own limits and `calls_left`.
  photo2pgn: 3 a day, 9 a week (`ops/photo2pgn-llm-caps.sql`).
- **Credits** (owner, 13 Nov: "1 yes"; `shared/0008_credits.sql`):
  `platform.credits` (balance per person per app), `platform.credit_ledger`
  (grant, purchase, spend, refund), `platform.admins`, and
  `llm_usage.paid_with_credit`. When decide() refuses on a person scope and
  the person has a credit, the gateway takes it with `credit_reserve` before
  the call and gives it back with `credit_refund` if the call fails; the app
  scopes are never skipped. The person sums in `llm_spend_and_calls` leave
  out calls paid with a credit. Admins grant with the `credits-grant`
  function (`platform/src/credits/grant.ts`); the workflow's `admin` command
  adds or removes admins. Payment (Paddle) is a later slice.
- **Reservations** (PManager, 28 Dec; `shared/0019_llm_reservations.sql`,
  `platform/src/gateway/reserve.ts`). Calls made at the same time used to read
  the same sums, so together they could pass a cap.
  - Before the model call, `platform.llm_reserve` takes a lock per app and per
    person, reads the sums with the calls in flight counted, decides (the same
    checks in the same order as `decide()`), and inserts a reservation. It
    counts as one call and as what the call may cost, in every window.
  - **The amount:** the prompt at the cache-write price, one token per 3 bytes
    of text, 5,000 tokens per image, plus the whole `max_tokens`, at the
    requested model's price in `pricing.ts` (the default model's for a model
    outside the table). A PDF, a file named by URL or id, and a server-side
    tool count 100,000 tokens each, an assumption, since the request does not
    show their size. The amount is a high estimate for ordinary text, not a
    bound: dense text, or an answer from a dearer fallback model, can cost
    more. The caps on the number of calls are exact.
  - A call is still refused only once a cap is reached, and the last call
    admitted can still end above it, as before. On a person's own caps, once
    their earlier calls have settled, the size of a reservation refuses nobody.
    Calls in flight can refuse others: on the app's caps anyone's count, in
    app-key mode every visitor's (they share one stand-in user), and for one
    person an earlier call that still runs, even if they closed the page.
  - `platform.llm_settle` replaces the reservation by the `llm_usage` row in one
    transaction, also when the call fails or the worker is stopped. A call
    stopped by the worker's shutdown before its answer is recorded with the
    estimated input and, if it was not streaming, `max_tokens` as output. If
    the worker dies without that, the reservation stops counting ten minutes
    after the call began, and the next call settled, for any app, removes it.
    If the account was deleted during the call, the row is kept without the
    person.
  - A 429 caused only by calls in flight has the usual body, but `resets_at`
    is when the last of them must have ended, at most ten minutes away. Check
    mode counts reservations the same way.
  - Order to ship: `apply-shared`, then `deploy-gateway`. The older gateway
    ignores the new table and functions; the newer one answers 500 without them.
- **Default model:** `claude-opus-5-5` ($4 in, $20 out per million tokens,
  cache reads $0.20, cache writes 1.25x input), about 100 typical calls per
  $2 day. Apps may allow `claude-sonnet-5-5` ($2 / $10, cache reads $0.10)
  or `claude-haiku-5-5` ($0.10 / $0.50, prompts up to 100K tokens) for bulk
  work. The pricing table is `platform/src/gateway/pricing.ts`, checked
  against https://platform.claude.com/docs/en/about-claude/pricing on 18 Nov;
  check it again when a model is added. Cache writes are priced at the
  5-minute rate.
- Deploying the gateway: `deploy-gateway` in the Supabase admin workflow
  (Supabase CLI via `supabase/setup-cli@v3`, `supabase functions deploy
  llm-gateway`), and `set-gateway-key` writes the `ANTHROPIC_API_KEY` function
  secret from the repo secret of the same name. The gateway's pure logic
  (caps, pricing, request validation, thinking settings, streaming and its
  accounting) is in plain TypeScript modules with vitest tests; the Deno
  entry point only wires them.
- **Post-deploy check** (owner, 18 Nov: "21b yes"): `gateway-check` in the
  Supabase admin workflow, after every `deploy-gateway`.
  - It is not read-only, so it waits for the owner's approval like
    `deploy-gateway`.
  - It works as a test app, `gateway-check`, which it upserts and switches
    on at the start of each run, and switches off at the end of every run,
    passed or failed, so no one can use it between runs:
    - only `claude-haiku-5-5`, `max_tokens` 512;
    - caps of $0.05 a day, $0.20 a week, $0.50 a month and $0.05 a person a
      day;
    - the stand-in sign-in `visitors+gateway-check@hintwise.org`, made the
      way `anon-setup` does.
  - Each run makes a fresh random app key. The log masks it, and only its
    sha256 is stored.
  - It makes three calls in app-key mode, with `thinking` disabled and fixed
    prompts:
    - a. a non-streaming call, `max_tokens` 32;
    - b. a stream read to `message_stop`, `max_tokens` 32;
    - c. a long stream ("count from one to three hundred in words", far more
      than its `max_tokens` 512), which it leaves after the first
      `content_block_delta`. The model then has several seconds of reply
      left, so the abort reaches the gateway well before `message_stop`.
  - Then it reads the run's `llm_usage` rows, waiting up to 30 s. It expects
    exactly three, all `ok`. The third must have the `ClientLeft` note and
    at least 200 output tokens from `message_delta`, far more than had
    streamed when the caller left. That proves the gateway read the
    abandoned stream to its end on the real runtime.
  - It prints statuses, event counts, tokens, notes and the cost, never the
    content or a secret. The cost should be about $0.0003; the check fails
    at $0.01.
  - It exits 1 on any mismatch, with the reason. "No ClientLeft note" means
    the reply finished before the abort reached the gateway, so the drain
    was not tested: run it again.

## 4. Usage reporting to the owner

- `llm_usage` is the ledger. `.github/workflows/llm-usage-report.yml` runs
  `platform/llm-usage-report.mjs` daily at 9:10 Pacific (same two-cron pattern
  as daily-project-ideas' digest) with `SUPABASE_URL`,
  `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API`, `ADMIN_EMAIL`. It emails from
  `builder@hintwise.org`: on a day when any app used the owner's key, a table
  per app (yesterday, week to date, month to date, each against its cap,
  calls, distinct users, errors); every Monday a weekly summary even when
  quiet. No usage, no email, except the Monday summary.
- On demand: `usage` in the Supabase admin workflow prints the same table in
  the run log.

## First-party analytics (app-events)

Since 17 November 2026 (owner: "my own endpoint"), apps can send cookieless
event analytics to the platform. The first two are MyUni (`myuni`) and
StepWise (`stepwise`).

- **The script.** `platform/src/analytics/hw-events.js`, copied unchanged
  into the app: `<script defer src="/hw-events.js" data-app="<slug>">`. It
  sends `pageview` (path only, never the query or hash; referrer host on the
  first), `engaged` (seconds visible), `outbound` (link host), `error` (first
  3 per page) and the app's own events through
  `window.hintwise.track(name, props)`. Names are lower-case words; props are
  at most 8 short scalars. Nothing is sent under Global Privacy Control, Do
  Not Track, or `navigator.webdriver`. No cookie or storage.
- **The endpoint.** `https://auth.hintwise.org/functions/v1/app-events`
  (`supabase/functions/app-events`, logic in `src/analytics/`), public. It
  validates the body, drops bots, and calls `platform.app_events_record` with
  the Origin, the IP's network and the user agent.
- **The data.** `platform.app_events` (shared/0014). The visitor id is a hash
  of a daily random salt, the app, the IP and the user agent; the salt is
  deleted after its day, so days cannot be linked and the IP is never stored.
  `platform.analytics_apps` lists the apps and their exact origins; an app
  not listed, or a wrong Origin, is refused. Service role only.
- **Reading it.** pisan-analytics (pisanuw/dashboards) shows an App events
  section from `platform.app_events_summary` (shared/0015: aggregates only,
  plus signed-in people and model calls for every app) through the
  `app-events-report` function, which checks the shared secret
  `APP_EVENTS_REPORT_SECRET` (`report-secret on` sets it in the function and
  on the site). `platform/supabase/ops/app-events-report.sql` (Supabase admin,
  `sql`) gives the same numbers by hand.
- **Every app in this repo (since 17 November 2026, owner: "add analytics to
  the rest of the apps").** The Deploy workflow adds it, like the footer:
  `scripts/site-analytics.mjs` copies the script to `/hw-events.js` and puts
  the tag (`data-app` = the folder name) on every full page of the build, and
  the runner registers the app's origin with `supabase-admin.mjs
  analytics-register <slug> <origin>` before the deploy goes live (best
  effort: a failure is a warning, and the app's events are dropped until it
  succeeds). `analytics: false` in `target.yml` opts an app out. Each app gets
  it with its next deploy; nothing redeploys by itself.
- **What never reaches the table.** Every app's path is made canonical
  first, with or without `data-mask`: runs of `/` become one, escapes of
  unreserved characters are decoded (`/%61/` is `/a/`), and everything from
  a segment holding an encoded slash or backslash (`%2F`, `%5C`) is sent as
  `:id` (so pages whose paths hold `%2F` count as one row). Then a path
  segment that looks like an id or a token (a UUID, long hex or number, an
  `@` or `%40`, or a random-looking word such as `V1StGXR8`; escapes of
  accented letters are not counted) is sent and stored as `:id`. An error
  message has quoted text, emails and long numbers replaced by `…` (browsers
  quote the input in JSON errors). All of this runs in the browser and again
  in `events.ts`.
- **Codes in a path.** A share code, invite or access key can be too short
  or plain for the id rule (UpvoteMe's `/t/<code>`, PasteMD's `/p/<id>`). Such
  an app adds `data-mask="/t/ /a/"` to the tag: the segment right after each
  listed prefix is always sent as `:id`. Same attribute on every page. A
  prefix is read like the path (`/t` is read as `/t/`, `/%74/` as `/t/`),
  matches in any letter case, and the longest listed prefix that matches
  wins. This runs in the browser only: the server cannot know an app's
  prefixes. Keep the app's own guards too.
- **An app in its own repository** (MyUni, StepWise, udebt): copy
  `hw-events.js` unchanged into the app's static files, add the tag, register
  the origin (`analytics-register`, or an `sql` run), and say in the app's
  privacy text what is sent. Update the copy when the platform's changes.

## 5. What a weekly build does with this

In `<slug>/deploy/target.yml`: `supabase: true` when the app has a schema
(the Deploy workflow then runs its migrations and exposes the schema), and
`env` with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` copied from
`platform/supabase.json`. In the app:

- `supabase/migrations/0001_init.sql`: the schema, tables, RLS, grants, and an
  `insert into platform.llm_apps (slug) values ('<slug>') on conflict do
  nothing` row if the app uses the gateway.
- `src/lib/supabase.ts`, `src/lib/auth.ts`, `src/lib/llm.ts` copied from
  `platform/templates/app/` and adjusted: the client with the app's schema,
  the sign-in panel, the BYOK/gateway switch.
- A new app with email sign-in: `npm run app-hosts` in `platform/` (the
  sign-in-link allow-list, `platform/src/signin/app-hosts.ts`; CI fails
  while it is stale), commit, and `deploy-function sign-in-link` after the
  app's first deploy, or its sign-in links are refused.
- Data access behind a small repository interface with an in-memory
  implementation for tests, so vitest never touches the network; the live
  implementation uses supabase-js. A Playwright walkthrough of the main flow
  runs against `vite preview` with the in-memory repository.
- README for the business owner says what is stored, where (Supabase,
  US East), and how to delete an account: "Delete my account", in the
  panel that opens from the person's name next to Sign out (section
  "Account deletion"). Every table holding
  a user's rows needs a foreign key to `auth.users(id)` (`on delete cascade`,
  or `set null` for rows to keep), or deletion will not find them.

## 6. Owner actions, one time

1. JWT secret: the first `inspect` run printed it in a public workflow log for
   about six minutes on 9 Nov (log deleted, script fixed). The owner decided
   not to rotate it (9 Nov). If that changes: Dashboard, Project Settings,
   API or JWT Keys, generate a new secret, then update
   `SUPABASE_SERVICE_ROLE_KEY` and the keys in every app on the project.
2. Done 9 Nov: the owner added the redirect URI
   `https://arktxlrlyceffyozdwhq.supabase.co/auth/v1/callback` to the
   HintWise OAuth client, and the project's Google sign-in moved to it.
3. Done 9 Nov: the owner set a monthly spend limit in the Anthropic console
   as the backstop behind the gateway caps.
4. Say whether anything found by `inspect` may be removed (the quiz tables,
   `chess_kv`, the `deploy` bucket); nothing is dropped without that.

## 7. Not confirmed yet

- Whether magic links need any flag beyond `external_email_enabled` (the
  project already sends email sign-in links, so probably not).
- Settled 9 Nov: the current CLI takes `--remote=<ref>` (it calls
  `--project-ref` deprecated) and needs `--yes`, or it refuses to change a
  remote project without a terminal; the workflow passes both.
- `SUPABASE_DB_PASSWORD` is unused while migrations go through the Management
  API; it stays for a future direct-connection need.

Added by the scaffolding (branch `platform-scaffold`, 9 Nov):

- Settled 9 Nov: the CLI bundles the gateway entry's imports from outside
  `supabase/functions` (`index.ts` imports `../../../src/gateway/*.ts`); the
  first deploy went through and the function answers.
- The Management API's `database/query` response for statements that are not
  a select: the script treats any HTTP 2xx as success and reads rows only
  from arrays.
- `GET /v1/projects/{ref}/api-keys`: `keys` expects `[{name, api_key, type?}]`
  and picks the `anon` or `publishable` entry; on another shape it prints the
  key names and stops. `POST /v1/projects/{ref}/secrets` is not used; the
  function secret is set with the CLI (`supabase secrets set`).
- The usage report relies on Resend's `Idempotency-Key` header (key
  `llm-usage-<UTC date>`) to make the second scheduled run of a PDT day a
  no-op; not exercised yet. The scheduled runs pass
  `--not-before-pacific-hour=9` as the digest does; a manual run sends when
  asked, and `--dry-run` renders without sending.
- Deviations from the text above, settled while building: Haiku 5.5 has no
  server-side refusal fallback (a `fallbacks` list even returns a 400), so the
  gateway sends the `server-side-fallback-2026-07-01` beta and
  `fallbacks: 'default'` only for Opus and Sonnet (one switch,
  `SERVER_SIDE_FALLBACK` in `platform/src/gateway/request.ts`). The per-user
  day sum (`user_day` in `platform.llm_spend`) counts the user's spend across
  all apps, so one account cannot drain the key by hopping between apps; the
  per-app `cap_user_day_usd` is the cap it is compared with. `authenticated`
  gets `select` on `platform.profiles` and `update (display_name)` only, so a
  user cannot change the email on their profile row. The cap check names the
  widest app window first (month, week, day), then the user's day.
  `apply-shared` re-runs a shared file whose hash changed (the shared SQL is
  idempotent by contract); `migrate` refuses a changed app migration.
  `platform.llm_usage_report(p_days)` returns one jsonb document with the
  last `p_days` UTC days before today, the ISO week to date and the month to
  date per app, plus the caps; the email and the `usage` command render it.
  The gateway's `config.toml` keeps `verify_jwt = true`: the user's session
  token passes the platform check and the function verifies the user again.
- Unknown models (one the owner adds to `allowed_models` before the pricing
  table, or a fallback model named in the response) are billed at Opus
  prices in the ledger so the caps still bind; add the model to
  `platform/src/gateway/pricing.ts` when it appears.

Added with the sign-in links (10 Nov), not exercised live yet:

- **Client IP.** The function reads `cf-connecting-ip` first, then the
  right-most `x-forwarded-for` entry (security review, 10 Nov; the design
  said the first entry, which a client can forge). Cloudflare sets
  `cf-connecting-ip` and overwrites a client's value. Proxies append to
  `X-Forwarded-For`, so the right-most entry is the last proxy's.

  To check live after the deploy (the parent session): send one request
  with a made-up `X-Forwarded-For` and check that its `ip_hash` is the same
  as an ordinary request's from the same machine (`clientIp` in
  `platform/src/signin/keys.ts`).
- **Env files.** The workflow passes secrets to `supabase secrets set
  --env-file` as `NAME='value'` lines. The CLI's dotenv parser is assumed to
  take single-quoted values literally; values with a quote or a newline are
  refused before writing.
- **First-time addresses.** `generate_link` with `type: 'magiclink'` creates
  the user. GoTrue's `adminGenerateLink` turns it into a signup; source read
  10 Nov. `verifyOtp` with `type: 'email'` accepts both the signup and the
  magic-link hash; `verify.go` was read the same day. If an Auth version
  answers "user not found", the function creates the user
  (`/auth/v1/admin/users`, `email_confirm: false`) and asks once more.
- **Hook errors.** A hook answers HTTP 200 with
  `{error: {http_code, message}}`, and Auth fails the app's request with that
  status and message (GoTrue's `hookserrors.Check`, read 10 Nov; the docs
  only show it for Postgres hooks). Other statuses reach the app as a bare
  500.
- **Function secrets.** `set-sign-in-secrets` reads the secret names from
  `GET /v1/projects/{ref}/secrets`, which `inspect` already uses. The
  secrets themselves are set with the CLI, as for the gateway.

## Files

- `platform/supabase-admin.mjs`, `.github/workflows/supabase-admin.yml`:
  admin commands (inspect, sql, apply-shared, migrate, expose-schema,
  check-schema, configure-auth, keys, usage, email-hook, brand-upload,
  email-optout, gateway-check) and the CLI steps deploy-function,
  deploy-gateway, set-gateway-key and set-sign-in-secrets.
- `platform/supabase/shared/0001_platform.sql`: schema `platform`;
  `0002_sign_in.sql`: the sign-in log, alerts and their RPCs;
  `0003_email_optout.sql`: the email opt-out list and its RPCs;
  `0011_app_notify.sql`: the app-notify registry, seen items and sends (not
  applied yet).
- `platform/supabase/functions/app-notify/index.ts`, `platform/src/notify/`:
  the app-notify sender and its tested logic, `platform/src/notify/README.md`
  the contract (not deployed yet).
- `platform/supabase/config.toml`, `platform/supabase/functions/llm-gateway/index.ts`:
  the edge function; `platform/src/gateway/` (pricing, caps, validate, cors,
  request) its tested logic, `platform/src/gateway/README.md` the contract.
- `platform/supabase/functions/sign-in-link/index.ts`,
  `platform/supabase/functions/auth-email-hook/index.ts`,
  `platform/supabase/functions/email-optout/index.ts`: the sign-in and email
  functions; `platform/src/signin/` their tested logic,
  `platform/src/signin/README.md` the contract.
- `platform/llm-usage-report.mjs`, `platform/src/report/format.mjs`,
  `.github/workflows/llm-usage-report.yml`: the daily email.
- `platform/templates/app/`: the app baseline (README inside).
- `.github/workflows/deploy.yml`: the "Supabase migrations" step for apps with
  `supabase: true`.
- `.github/workflows/ci.yml`: the `platform` job (lint, typecheck, coverage).
- `platform/README.md`: what is here and the first-time command order.
- `platform/supabase.json`: public URL and anon key, committed by the
  Supabase admin workflow's `keys --write` (9 Nov), and the public Turnstile
  site key `turnstileSiteKey` (10 Nov; `keys --write` keeps it).
