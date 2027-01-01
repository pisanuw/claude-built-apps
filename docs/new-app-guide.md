# New HintWise app: the standard instructions

Read this before building or deploying any new HintWise app, whether it lives in
this repository or in its own. Hand it to the session that builds the app.
It tells you what deployment systems exist, who can operate each one, and how
the HintWise footer, logo and favicon work.

The details live in the documents it points to: `docs/platform.md` (Supabase,
sign-in, gateway, email), `BUILD_ROUTINE.md` ("The usual architecture", the
Google button rules) and `platform/brand/README.md` (the brand kit). When this
guide and one of those disagree, that document wins; fix this one.

This repository is public, so a session that only needs to read it can run
`git clone --depth 1 https://github.com/pisanuw/claude-built-apps /tmp/cba`.

Written 12 Nov 2026, from the photo2pgn hand-off.

## 1. Where the app lives

| | **A. A folder in this repo (the default)** | **B. Its own repository** |
|---|---|---|
| Examples | the 60+ apps here, Qualified Overtime Checker, Delivery Canary | UpvoteMe (pisanuw/upvote), PasteMD (pisanuw/pastemd), StepWise (pisan-labs/visualizing-data-structures), photo2pgn (pisan-labs/photo2pgn, created as photo2png and renamed before its first deploy) |
| Netlify site, `<slug>.hintwise.org`, Cloudflare DNS | the Deploy workflow creates them from `<slug>/deploy/target.yml` | the owner imports the repo in Netlify once; then the Plabs session runs "Attach custom domain" |
| Footer | injected at deploy time | embedded in the app's HTML, byte for byte, with a sha256 test (section 6) |
| Analytics | injected at deploy time, origin registered by the deploy | `hw-events.js` copied byte for byte, tag in `<head>`, origin registered with `analytics-register` (section 6) |
| Database migrations | applied by the Deploy workflow (`supabase: true`) | copied byte for byte into `<slug>/supabase/migrations/` here and applied by the Plabs session, the way StepWise's were done (`stepwise/README.md`) |
| Email sign-in allow-list | generated from target.yml (`npm run app-hosts` in `platform/`) | the label added to `EXTERNAL_APP_LABELS` in `platform/src/signin/validate.ts`, then sign-in-link and delete-account redeployed |
| CI | the app's job in `.github/workflows/ci.yml` | the app's own CI |
| Deploys cost credits | only when target.yml changes (or a manual Deploy run) | on every push Netlify builds; turn off Deploy Previews and branch deploys, and put `[skip netlify]` in docs-only commits |
| Public repo | mirrored to `pisan-labs/<repo>` by the Mirror workflow (`.github/mirrors.txt`) | the repo itself |

Choose A unless the owner asks for B. With B:
- **The repository's name is the app's name.** The `<slug>` in `<slug>.hintwise.org` and the repo name must match. Rename a misnamed repo **before the first deploy** (GitHub, Settings, General, Repository name); GitHub redirects the old name, and each clone runs `git remote set-url origin <new url>`.
- The Netlify import is the owner's step, because linking a repository needs the owner's Netlify login.

## 2. The stack

The usual architecture (owner, 10 Nov 2026; the table in BUILD_ROUTINE.md has the details). The owner pays for Netlify, Render, Supabase and Resend. Add no other provider without the owner's yes.

| Need | Use |
|---|---|
| The app | Vite + TypeScript from `platform/templates/app/`, static on Netlify at `https://<slug>.hintwise.org` |
| Server-side code (a secret, a webhook, sending email) | Netlify Functions in the same site (`netlify/functions/`, at `/api/*`). For option A, a secret reaches them through target.yml `envPassthrough`, from a GitHub repo secret mapped in `.github/workflows/deploy.yml`. Functions that touch the database act with the user's token; apps never get the service-role key |
| Sign-in | Supabase Auth at `https://auth.hintwise.org`: Google and an emailed 6-digit code, the link also working during the move (section 4) |
| Data | Supabase Postgres, the app's own schema `app_<slug_>`, row level security (section 5) |
| Files | Supabase Storage, one private bucket per app named `<slug>`, signed URLs |
| Model calls | the LLM gateway, plus bring-your-own-key (section 7) |
| App email | Resend from a Netlify Function, sender `<slug>@hintwise.org` (section 8) |
| Scheduled work | Netlify Scheduled Functions for light jobs; Render for heavy ones |
| A long-running server | Render: a path prefix in `backend-hub` by default (owner, 22 Nov 2026): one paid instance, 0.5 CPU, 512 MB, always on. A service of its own only when the app cannot share it; a paid one needs the owner's yes |
| DNS | Cloudflare, zone hintwise.org |

**How it looks:** read `docs/design-guide.md` before the first line of CSS, and write its five lines into the spec (owner, 1 January 2027).

## 3. Deployment systems and who runs them

The GitHub secrets (Netlify, Render, Cloudflare, Supabase, Resend, Anthropic) live in this repository. No cloud session can read them, so the workflows below do the work. Run them with the GitHub tools (`actions_run_trigger`). A run's inputs and logs are public: never put a secret in an input.

| Workflow | What it does | Who |
|---|---|---|
| **Deploy** (`deploy.yml`) | builds and deploys every changed `*/deploy/target.yml`: Netlify site, env, functions, footer injection, `<slug>.hintwise.org` CNAME, and Supabase migrations for `supabase: true`. Runs on a push to main that changes a target.yml, or by hand with app names or `all` | any session, for option A |
| **Supabase admin** (`supabase-admin.yml`) | `migrate <slug>`, `expose-schema`, `check-schema`, `deploy-function <name>`, `usage`, `sql` and more (`platform/supabase-admin.mjs`) | the Plabs session, with the owner's yes for production changes |
| **Attach custom domain** / **Set Netlify domain** | give an existing Netlify site (any repo) a `<name>.hintwise.org`: CNAME (DNS only), primary domain, certificate | Plabs, for option B |
| **Set CNAME** / **Render domain** | point a hintwise.org name at a Render service; add the domain or an env var on Render | Plabs |
| **Netlify env** | show or set a plain URL variable on a site this repo doesn't deploy | Plabs |
| **List hosts**, **List DNS**, **Check Cloudflare** | read-only inventories | anyone |
| **Mirror apps** | splits each app in `.github/mirrors.txt` into `pisan-labs/<repo>` | automatic on push |
| **Retire Netlify site** | deletes a site and only the CNAMEs pointing at it; refuses while target.yml exists | only on the owner's word |

Rules:
- **The owner's approval gate** (owner's decision, 18 November 2026): Supabase admin (every command except the read-only inspect, check-schema, keys, usage, check-google, domain-status and external-hosts), Attach custom domain, Set Netlify domain, Remove Netlify domain, Set CNAME, Render domain, Redirect rule, Migrate domains and Retire Netlify site run on the `owner-approval` environment: each run waits until the owner approves it in GitHub (Actions, the run, "Review deployments"). Deploy and the read-only workflows do not wait.
- **Netlify deploys cost credits.** Never redeploy every app for a small change; let each app pick it up on its next deploy unless the owner asks.
- **The owner says yes before any production change:** deploying a function, applying a migration, changing DNS, or a deploy the owner didn't ask for. Pushing to main is fine.
- In option A, write `netlify.customDomain: <slug>.pisan.me` in target.yml. The runner swaps in hintwise.org (`scripts/domains.mjs`). Link only the hintwise.org address.

## 4. Sign-in

Details: docs/platform.md sections 2 and "Sign-in links".

- **Public values** (public by design):
  - `VITE_SUPABASE_URL=https://auth.hintwise.org`
  - `VITE_SUPABASE_ANON_KEY` from `platform/supabase.json`
- **Copy the template** from `platform/templates/app/src/lib/`: `supabase.ts`, `auth.ts`, `account.ts`, `llm.ts`, `repository.ts`, `signin-styles.ts` and `google-g-light.svg`, with their tests. Its README shows the `SLUG` replacement.
- **Google:** `signInWithOAuth` through Supabase. Never add a Google client, a redirect URI or an auth setting for one app. The button follows Google's branding rules (BUILD_ROUTINE.md); the template's button does.
- **Look:** UpvoteMe's (owner, 18 November 2026): mount the template's `mountSignIn` at the right of the app's top bar. It draws "Sign in with Google" and "Email code" (round icon buttons below 640 px), and signed in, the person and "Sign out". The template's README, "The sign-in look", has the details.
- **Email: a 6-digit code** (owner, 22 November 2026: "it should send a 6 digit code like upvoteme, so all hintwise apps have the same approach to sign-in and magic link/code", and "That should be the default for all new apps"). The platform's `sign-in-link` function emails the code, with the link below it while apps move to the code; the template's `sendMagicLink` asks for it and `mountSignIn` shows the code box. **Never `signInWithOtp`**: the email hook refuses that for hintwise.org pages. An app with its own sign-in UI uses `sendMagicLink` and `verifySignInCode` and has the same box (the template's README, "Email sign-in").
- **New app label:** in option A, run `npm run app-hosts` in `platform/` and commit it (CI fails while it's stale). In option B, add the label to `EXTERNAL_APP_LABELS`. In both cases `sign-in-link` and `delete-account` are then redeployed, or email links and account deletion are refused for the app.
- **"Delete my account" is required** (`account.ts`, in the person's panel next to Sign out).
- **Data kept outside the shared project** (Netlify Blobs, its own database): the app answers the forget contract and is listed in `platform/src/account/outside-apps.ts`, then `delete-account` is redeployed, so a deletion from any HintWise app reaches it (docs/platform.md, "Account deletion").
- Sign-in returns only to `https://*.hintwise.org/**`: not localhost, netlify.app or deploy previews. Tests and the Playwright walkthrough use fakes.

## 5. Data

Details: docs/platform.md sections 1 and "Account deletion".

- Schema `app_<slug with _>`, migrations `supabase/migrations/NNNN_<name>.sql`, written idempotently. An applied file never changes; changes go in a new file.
- Every table holding a person's rows has `user_id uuid not null default auth.uid() references auth.users(id) on delete cascade`, row level security with own-row policies, grants to `authenticated`, and nothing for `anon`. `check-schema` fails the deploy otherwise.
- Never touch `public` or another app's schema: the project is shared with live non-HintWise apps.
- The app's README says what is stored (Supabase, US East) and how to delete an account.

## 6. The HintWise footer, logo and favicon

### The footer

Every HintWise app has the same "built by" footer: the HintWise icon, then the owner's own wording (six lines, then his name).

- **One source:** `scripts/site-footer.mjs`.
  - `footerHtml(app)` returns the markup.
  - `app` names the app in the email subject, `mailto:builder@hintwise.org?subject=Project idea (via <app>)`.
  - `LOGO_SVG` is the icon inside it.
  - `FOOTER_STYLE_CSP` is the CSP source for its style.
- **How it renders:** it is a declarative shadow root (`<site-footer data-site-footer><template shadowrootmode="open">...`). The app's CSS can't restyle it, and its CSS can't leak out. It inherits the page's text colour, so it suits light and dark pages, and it hides itself in print.
- **Option A:** the deploy injects it before `</body>` of the built `index.html` (`injectFooterIntoDir`). **Don't add it yourself.** Set `footer: false` in target.yml only if the app can't host it.
- **Option B:** embed the exact output of `footerHtml('<slug>')` in the page's HTML source, just before `</body>`, and test its sha256. UpvoteMe's `src/__tests__/site-footer.test.tsx` is the pattern. Generate it with:

  ```bash
  node -e "import('/tmp/cba/scripts/site-footer.mjs').then(m => process.stdout.write(m.footerHtml('<slug>')))"
  ```

  **Put it in the HTML the server sends** (`index.html` for a Vite app, outside `#root`; the root layout for Next.js). A browser builds a declarative shadow root only while parsing HTML. If React or `innerHTML` inserts it, nothing shows.
- **Layout:** don't make `body` a row flexbox, or the footer sits beside the app. Column flex and grid are fine (`:host` spans every grid column).
- **CSP:** a `style-src` without `'unsafe-inline'` must list `FOOTER_STYLE_CSP` (today `'sha256-4VDViIffTKl8oDDJg58VHCVBOHSQm7GPM7eZ1fAKuzc='`). Otherwise the browser drops the style, and the footer shows unstyled and left-aligned (PasteMD, 11 Nov).
- **Live check:** `curl -s https://<slug>.hintwise.org/ | grep -c data-site-footer` prints 1.
- **Every app at once:** `node scripts/footer-audit.mjs` compares each live app's footer with `footerHtml()` today (read-only; exit 1 when any app is stale, differs, missing or duplicated). Keeper runs it every week (owner, 18 Nov 2026). A stale footer in an option A app means the app has not been deployed since the footer changed. A footer whose "More apps" link is still the old studio.hintwise.org (it answers 301 to hintwise.org) counts as current: the link moved to hintwise.org on 7 Dec 2026 with no app redeployed for it. Such an app is marked: `oldLink: true` in `--json`, "old link" at the end of its row, and a count after the summary line. `OLD_PROJECTS_LINK` goes once that count is 0; removing it earlier turns those apps into `differs`.
- **Changing the footer:**
  - Only the owner changes the wording. Edit `scripts/site-footer.mjs` and run `node --test scripts/site-footer.test.mjs`.
  - Apps in this repo pick it up on their next deploy; a manual Deploy run with `all` costs credits for every app.
  - Own-repo apps need the new markup and sha256 copied in: UpvoteMe, PasteMD, StepWise, photo2pgn, and Chess TD (pisan-labs/chess-tournament-director, in its `index.html`, live since 12 Nov).
  - A change to the style also changes `FOOTER_STYLE_CSP`, and PasteMD's `netlify.toml` lists it.

### The logo

From `platform/brand/README.md`:
- The wordmark is a lowercase "hintwise" in deep indigo `#312E81` with coral `#FF7A45` sparks over the i's. The icon is a white "h" on an indigo rounded square, with a coral spark.
- Use the files in `platform/brand/`: the SVGs for pages; the PNGs for email, at `https://auth.hintwise.org/storage/v1/object/public/brand/<file>`.
- **Sizes:** the wordmark at least 80 px wide, the icon at least 16 px. Keep clear space at least the height of a spark on every side.
- **Backgrounds:** the indigo wordmark on light backgrounds only; `hintwise-wordmark-white.svg` on dark ones.
- **Don't:** recolour the sparks, stretch, rotate or outline the logo, set the word in another font, or bring back round dots.
- **Text:** in running text the name is "HintWise". Coral is never a text colour.
- **Where it appears today:**
  - every email from the platform, at the top;
  - the opt-out page;
  - the footer icon.

  An app needs nothing more. A small header logo is optional and follows the rules above.

### The favicon

- An app with its own icon keeps it. Chess TD keeps its chess piece, for example.
- An app with none uses the HintWise icon: paste the tag in `platform/brand/favicon-link.html` into `<head>`. It's an inline SVG, so there's no file to serve. Its `data:` address is percent-encoded, which the HTML validator requires. Encode an app's own inline icon the same way: write the SVG with single quotes and pass it through `encodeURIComponent`. By hand, encode at least space (`%20`), `<` (`%3C`), `>` (`%3E`), `%` (`%25`), `{`, `}`, `|`, `^`, `\` and line breaks, and `#` (`%23`, as in `fill='%23312E81'`): a browser ends the address at a bare `#`, so the icon is cut off there and does not show.
- `platform/brand/favicon.ico`, `hintwise-icon-*.png` and `apple-touch-icon.png` are there if a manifest needs PNGs.

### Light and dark mode

Every HintWise app has a light and dark mode switch (owner, 27 Nov 2026; Manager's standing requirement 13). The owner's example is beyankontrol.com: one round button in the header, beside any other header controls, showing a moon in light mode and a sun in dark mode.

- **Behaviour:** one click switches the whole page at once. The first visit follows the device setting (`prefers-color-scheme`). The choice is remembered on that device (`localStorage`, wrapped in try/catch so a blocked store falls back to the device setting) and applied before the first paint, so the page never flashes the wrong theme.
- **Colours:** define them as CSS custom properties on `:root`, and override them for dark twice, with the same values: under `@media screen { :root[data-theme="dark"] { ... } }` (the switch) and under `@media screen and (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { ... } }` (the device setting, before or without scripts). Both themes meet contrast: no serious issue in an accessibility-lens scan of each. Put both dark overrides in `screen` queries (`@media screen { ... }` and `@media screen and (prefers-color-scheme: dark)`), and hide the switch in print (`hw-theme-toggle { display: none !important; }`): browsers leave backgrounds out when printing, so the dark set's pale text would land on white paper.
- **The button:** a real `<button>` with an accessible name that says what it does ("Switch to dark mode" / "Switch to light mode") and `aria-pressed` or an updated label; reachable by keyboard; at least 44 by 44 px on a phone.
- **One source:** the shared switch in `platform/src/theme/`; [its README](../platform/src/theme/README.md) has the exact snippets for a Vite app, a React app, plain HTML pages and Next.js, the CSS token pattern, the CSP hash for the inline head script (or the file to load instead under `script-src 'self'`), the sha256 to pin the copy of `hw-theme.js`, and the test to copy.
  - Put the head snippet first in `<head>`, copy `hw-theme.js` unchanged, and put `<hw-theme-toggle></hw-theme-toggle>` at the right of the header, before the sign-in controls.
  - Whichever option the app uses, it is copied into the app and checked by sha256 (like `hw-events.js` in option B): the deploy does not add it, because the button belongs in the app's own header. In this repository, the platform CI job checks every copy against the source on every push; own-repo copies are checked by `node scripts/theme-audit.mjs`.
  - Examples: accessibility-lens (React and Tailwind, colours moved to CSS variables) and PasteMD (plain HTML pages under a strict CSP).
- **The footer** inherits the page's text colour, so it suits both themes; the HintWise wordmark needs `hintwise-wordmark-white.svg` in dark mode.

### Analytics

- **Option A:** the deploy adds the platform's cookieless analytics (`scripts/site-analytics.mjs`): `/hw-events.js` and its tag on every page, and the app's origin registered in `platform.analytics_apps`. **Don't add it yourself.** Set `analytics: false` in target.yml only if the app must not count visits.
- **Option B:** copy `platform/src/analytics/hw-events.js` unchanged into the app's static files, add `<script defer src="/hw-events.js" data-app="<slug>"></script>` to `<head>`, and register the origin (Supabase admin, `analytics-register <slug> https://<host>`). A test that pins the copy's sha256 keeps it unchanged (StepWise's `src/analytics.test.ts`). If a path carries a share code, invite or access key, add `data-mask="/t/ /join/"` (the prefixes before such codes) to the tag on every page: the next segment is then always sent as `:id`.
- **App events:** `window.hintwise?.track('<name>', { short: 'props' })` for the actions that matter (a search picked, an operation run). Never put what a visitor typed in a prop.
- **Privacy text:** don't promise "no tracking" or "nothing is sent anywhere". Say what stays private (what the visitor enters or uploads) and that visits are counted without cookies.
- **CSP:** a `connect-src` must allow `https://auth.hintwise.org`.

### robots.txt and sitemap

- **Option A:** the deploy writes `robots.txt` and `sitemap.xml` for `https://<app>.hintwise.org` (`scripts/site-sitemap.mjs`) when the built publish dir has none: the root plus every other top-level `.html` page, skipping `404.html` and pages with `<meta name="robots" content="noindex">`. **Don't add them yourself** unless the app needs more (then ship both, with a `Sitemap:` line in robots.txt). Set `sitemap: false` in target.yml only if the app must stay out of search.
- **Option B:** ship `robots.txt` (with `Sitemap: https://<host>/sitemap.xml`) and `sitemap.xml` in the app's static files, and keep any SPA fallback non-forced so the files are served.

### Security headers

- **Option A:** the deploy writes Netlify's `_headers` file into the built publish dir (`scripts/site-headers.mjs`), with three headers for every path. **Don't add them yourself.**

  ```
  /*
    X-Content-Type-Options: nosniff
    Referrer-Policy: strict-origin-when-cross-origin
    X-Frame-Options: SAMEORIGIN
  ```

  An app gets them on its next deploy after this step was added.
- **No other site can frame the app by default.** An app meant to be embedded (in Canvas, in slides) says so at the top level of target.yml:

  ```yaml
  headers:
    frameAncestors:          # these sites, and the app itself
      - https://canvas.example.edu
  ```

  If the app has a Content-Security-Policy of its own, the list has no effect: the deploy warns, other sites still can't frame the app, and the origins go in that policy. `frameAncestors: any` lets every site frame it. An app where people sign in or delete data should name its origins. `headers: false` switches off all three headers; use it only if the app can't work with them.
- **An app's own `_headers` always wins.** Put it in the app's static files (`public/_headers` for Vite). The deploy never changes its lines; it appends the headers the file doesn't set on any path. If it sets one on some paths only, set it under `/*` too: the deploy warns and leaves that header out for the other paths.
- **When the deploy adds no frame restriction:**
  - the app sets `X-Frame-Options` itself. If that is on some paths only, any site can frame the other pages;
  - the app has `frame-ancestors` under `/*` and no other policy without it. The app's rule then holds everywhere;
  - target.yml says `headers: false` or `frameAncestors: any`;
  - the step fails, or the app's file has the deploy's marker comments with other lines in or after them (next point). Both are warnings on the run.

  `frame-ancestors` on some paths only, such as `/embed/*`, decides for those pages. The others keep `SAMEORIGIN`.
- **Don't copy a published `_headers` into the app with its "HintWise baseline" comments.** If the app's file has them with other lines in or after them, the deploy leaves it as it is, adds nothing, and warns with the headers it lacks. Take the comments out.
- **A Content-Security-Policy is the app's own work**, since each app has its own list of sources. Generate `_headers` from the files the policy allows, and test it, as share-a-deck does (`scripts/csp.ts`, `test/csp.test.ts`) or bot-ladder (its build writes `dist/_headers`). The list needs:
  - `style-src`: `FOOTER_STYLE_CSP` (the footer) and the sign-in panel's style, by hash;
  - `script-src`: the theme's inline head script, by hash, and the Turnstile hosts if people sign in;
  - `connect-src`: `https://auth.hintwise.org` (analytics, sign-in, the gateway);
  - `frame-ancestors`: `'none'`, or the sites that may frame the app. `headers.frameAncestors` in target.yml never changes an app's own policy.
- **Permissions-Policy** is not in the default, because some apps use the microphone, the camera or the clipboard. An app may add its own.
- **Functions:** `_headers` covers the files Netlify serves, not what a function answers. A function that returns a page sets its own headers.
- **Option B:** set the same headers in the app's own `netlify.toml` (`[[headers]]`) or framework config.
- **Live check:** `curl -sI https://<slug>.hintwise.org/ | grep -iE 'x-content-type-options|referrer-policy|x-frame-options|content-security-policy'`.

## 7. Model calls

Details: docs/platform.md section 3.

- **The owner's key is used only through the LLM gateway** (`https://auth.hintwise.org/functions/v1/llm-gateway`), for signed-in users, behind caps. **Never put an Anthropic key in Netlify or in an app, and never write a separate rate limiter.**
- **Bring-your-own-key is always offered:** the visitor's key stays in their browser and goes only to api.anthropic.com.
- **The template's `llm.ts`** does both modes, plus `off`. The app works without a model wherever deterministic code does the job.
- **Registering the app:** `insert into platform.llm_apps (slug) values ('<slug>') on conflict do nothing;` in its migration.
- **Spending limits:** see "Spending limits" below.
- **Request limits:**
  - the body is at most 1,000,000 bytes, so downscale images in the browser;
  - only `model`, `max_tokens`, `system`, `messages`, `tools`, `thinking`, `output_config` (only `effort`) and `stream` pass through;
  - no `tool_choice` (the gateway can be extended);
  - `max_tokens` is clamped to the app's limit, 4096 by default;
  - models are the app's `allowed_models`: Opus 5.5, Sonnet 5.5 and Haiku 5.5 by default, with `claude-opus-5-5` used when the request names none.
- **Thinking** (platform.md section 3 has the table):
  - All three models think before they answer unless told otherwise. A reply can begin with a `thinking` block whose text is empty, and thinking uses up `max_tokens`.
  - So read every content block by its `type`, never `content[0].text`, and leave room in `max_tokens`: the API documentation's own one-word classifier on `claude-haiku-5-5` uses `max_tokens: 1024` at effort `low`.
  - To think less, send `output_config: { effort: "low" }` (`low`, `medium`, `high`, `xhigh` or `max`).
  - To turn thinking off, send `thinking: { type: "between_tools" }` on `claude-sonnet-5-5` or `thinking: { type: "disabled" }` on `claude-haiku-5-5`, with effort `high` or below. `claude-opus-5-5` cannot turn it off.
  - Any other setting is a 400 from the gateway.
- **Streaming:**
  - Send `"stream": true`. After the same checks, the answer is Anthropic's server-sent events, unchanged, as `text/event-stream`.
  - Check the `content-type`: an error before the first event is still a JSON answer (502, or a 4xx from the checks).
  - An `error` event in the stream is a failed call. The gateway sends one itself (type `api_error`) when the upstream breaks.
  - **How it is counted:**
    - One `llm_usage` row per call, written when the stream ends.
    - Input and cache tokens come from `message_start`, and output tokens from `message_delta`.
    - The cost and the caps work as for any call.
  - **If the person closes the stream early,** the model does not stop.
    - The gateway reads the reply to its end, then records and charges all of it as one call: call caps, dollar caps, and a credit if one was spent.
    - Closing early saves nothing, so stop a reply by not asking for it, or with a smaller `max_tokens`.
  - **If the reply cannot be read to its end** (the worker stops, or the upstream breaks), the row counts the request's whole `max_tokens` as output. That is the most it can cost, and a long `max_tokens` is charged in full then.
  - **A refunded credit:** a call that fails with a credit spent gets the credit back, and its cost then counts for the person's own allowance.
  - Supabase stops a worker after at most 400 s, so keep each streamed reply to a few minutes.
  - The template's `llm.ts` does not stream. An app that streams parses the events itself, as YPai's backend does.
- **Visitors who are not signed in** (shared/0013, owner, 15 Nov; udebt first): an app's own server code may call the gateway for them, all counted as one stand-in user. It sends `Authorization: Bearer <the public anon key>` (verify_jwt needs a project JWT) and `x-hintwise-app-key: <secret>`; browsers cannot send that header. The owner makes the secret with `openssl rand -base64 32` (required: random, never a passphrase, because its sha256 appears in the public workflow log), puts it in the app's Netlify env as a secret `HINTWISE_APP_KEY` (Functions scope) and gives Plabs only its sha256 (`printf %s "$KEY" | shasum -a 256`); Plabs runs `anon-setup <slug> --key-sha256=<hex>` after the owner's yes (`anon-off <slug>` undoes it). The per-person caps (`user-day`, and any app-user caps) are then the visitors' shared allowance, inside the app caps; answers carry `anonymous: true`. Put a bot check (Turnstile, verified in the app's function) in front of it.
- **Calling Claude from scripts:** use the local `claude` CLI. Using an Anthropic API key needs the owner's yes.

### Spending limits

Every call on the owner's key is checked against caps before it reaches Anthropic: in US dollars, or for one person in an app optionally in readings (successful calls). The cost of each call is recorded in `platform.llm_usage` from the pricing table (`platform/src/gateway/pricing.ts`). Windows are UTC: the day starts at 00:00 UTC, the week on Monday 00:00 UTC, the month on the 1st. A call is refused once the spend has reached a cap.

| Scope in the 429 answer | What it counts | Column in `platform.llm_apps` | Default |
|---|---|---|---|
| `app-month` | everyone's spend in this app, this month | `cap_month_usd` | $20 |
| `app-week` | everyone's spend in this app, this week | `cap_week_usd` | $10 |
| `app-day` | everyone's spend in this app, today | `cap_day_usd` | $2 |
| `app-user-week-calls` | one person's successful calls in this app, this week | `cap_app_user_week_calls` | none (null) |
| `app-user-week` | one person's spend in this app, this week | `cap_app_user_week_usd` | none (null) |
| `app-user-day-calls` | one person's successful calls in this app, today | `cap_app_user_day_calls` | none (null) |
| `app-user-day` | one person's spend in this app, today | `cap_app_user_day_usd` | none (null) |
| `user-day` | one person's spend across all HintWise apps, today | `cap_user_day_usd` | $0.25 |

Notes:
- The caps are checked in that order, so the answer names the scope that takes longest to clear.
- `cap_user_day_usd` is a column on each app's row, but it is compared with the person's spend in every app, so one account can't drain the key by hopping between apps.
- A cap of 0 blocks every call, and so does a cap that can't be read. A null per-person-in-app cap means none.
- A call cap counts successful calls only (`llm_usage.ok`), since `shared/0007`. Use it when the app sells or gives readings: "3 free readings a day" is then exact, while a dollar cap can only be estimated. Keep the app caps in dollars as the ceiling, and set `cap_user_day_usd` high enough not to cut the readings short.
- Behind all of this sits a monthly spend limit in the Anthropic console (owner, 9 Nov).

**An app's own, stricter limits** (owner, 12 Nov; the per-person-in-app caps since `shared/0006`):
- **The owner decides the numbers.** The app's session doesn't put caps in its migration: its `llm_apps` insert stays `on conflict do nothing`.
- **The Plabs session sets them** with a small SQL file in `platform/supabase/ops/`, run with the Supabase admin `sql` command after the owner's yes. `ops/photo2pgn-llm-caps.sql` is the pattern: an upsert of the app's row, then a select that prints it.
- **photo2pgn** (the first app with its own limits): the app as a whole $1 a day, $5 a week, $10 a month; each person in photo2pgn 3 readings a day and 9 a week (owner, 13 Nov), with no per-person dollar cap in the app; across apps $1.00 a day for calls through photo2pgn.
- **To choose numbers,** measure first. Run the app's typical call on real input and read `usage` from the response: input and output tokens, priced in `pricing.ts`. Then work out how many calls a person should get per day. For example, at $0.03 a call, $0.10 a day is 3 calls.
- **Changing them later** is one SQL update. It takes effect on the next call, with no deploy.

**What the app shows on a 429:**
- The body is `{ error: 'cap', scope, resets_at, message }`; the template's `llm.ts` throws `CapReached` with `scope` and `resetsAt`.
- Say it in plain words:
  - `app-user-day` / `app-user-week`, and the `-calls` versions: "your daily (weekly) allowance in this app is used up";
  - `user-day`: "your daily HintWise allowance is used up";
  - `app-*`: "this app's shared allowance is used up".
- Show `resets_at` in the person's local time.
- Offer "use your own key" (BYOK), which no cap touches.

**Showing what is left before a call (check mode):**
- POST to the gateway with the person's session token and `{ "app": "<slug>", "check": true }`. It makes no model call and costs nothing.
- The answer (200) is what the gateway would decide now:
  `{ allowed, scope, resets_at, app_open, limits: [{ scope, unit: 'calls' | 'usd', used, cap, resets_at }], calls_left }`.
- `calls_left` is exact for an app with call caps (0 when any cap refuses), and null for an app without them.
- `app_open` is false when one of the app's own caps is reached; the app's totals are never shown.
- For example: "3 free readings left today; new ones at 01:00" from `calls_left` and the day limit's `resets_at` in local time.

**Credits** (since `shared/0008`, owner, 13 Nov; photo2pgn first):
- One credit is one successful gateway call in one app. A person's credits are spent only once their free allowance (the per-person caps) is used up, never past the app's own caps.
- The gateway takes the credit before the call and gives it back if the call fails. A call paid with a credit counts for the app caps but not for the person's.
- The check answer also gives `credits` (this app's balance), `uses_credit` (the next call would spend one) and `admin`.
- A person reads their own balance and history through PostgREST (`platform.credits`, `platform.credit_ledger`, row level security).
- **Granting:** a HintWise admin calls the `credits-grant` function with their session token and `{ app, email, credits, note? }`. A negative number removes credits; 0 only reads the balance; a grant that would go below 0 is refused. The answer is `{ email, balance }`, or 401, 403 (not an admin), 400, 404 (no such account).
- **Listing an app's people** (since `shared/0009`): the admin posts `{ app, list: true, limit? }` to `credits-grant` and gets `{ app, count, users: [{ email, first_seen, last_seen, free_left, free_resets_at, credits, readings_today, readings_total }] }`, most recent first, up to 2000; since `shared/0010` each row also has `name` (the HintWise profile's display name, or null) and `counts`, an app's own per-person numbers from an optional `app_<slug>.admin_user_counts()` returning `(user_id uuid, counts jsonb)` (service role only; photo2pgn's gives `{ games }`). The gateway records who used which app (`platform.app_users`) on every check and call; an app's privacy text should say it keeps when each person first and last used it.
- **Admins** are in `platform.admins`, changed only with the Supabase admin workflow: command `admin`, arg `add`, `remove` or `list`, the address in the `email` input (masked in the log). The account must have signed in to a HintWise app first.
- **Buying credits** (Paddle) is not built yet: it needs the owner's account and prices.

**Seeing the spend:** the "LLM usage report" email goes to the owner each day any app used the key, plus a Monday summary. On demand, run `usage` in the Supabase admin workflow.


## 8. Email

Details: docs/platform.md "Email footer, logo and opt-out".

- **Sign-in email:** nothing to build; sign-in-link sends the code and the link, and the template's panel has the code box.
- **App email:** Resend from a Netlify Function, sender `<slug>@hintwise.org`, display name the app's name. No sending subdomains.
- **Transactional only** (owner, 11 Nov): only what the person opted into about the app they use, never promotion as the email's purpose. That is why no postal address is needed (CAN-SPAM). Promotional mail would first need a PO box in the footer and the owner's yes.
- **Recurring mail** is opt-in, carries the platform's unsubscribe, and is capped per user and per day in code. Every app shares hintwise.org's sending reputation.

## 9. Quality and conventions

- **Conventional Commits.** In this repo, add the app's scope to the CLAUDE.md list.
- **Before every push:** `npm run lint && npm run typecheck && npm run coverage && npm run build`. Coverage at least 85%. A Playwright walkthrough of the main flow runs against `vite preview` with fakes.
- **No model identifiers** in commit messages, PRs, code comments or docs, beyond the model id the code calls.
- **The user README:** what it does and for whom, what is stored and where, how to delete the account, and one honest limitation.
- **Option A also needs:**
  - a row in the root README's audience table;
  - a PROJECTS.md section;
  - for a finished app: daily-project-ideas `implemented.json` and `studio.json` entries, and the Studio image (from daily-project-ideas, `node scripts/studio_media.js <claude-built-apps dir> <slug>`, then its thumbnail with `python3 scripts/studio_thumbs.py <slug>`).
- `CHANGES.md` is append-only.

## 10. Checklist before the first deploy

1. The slug, the repo name (option B) and `<slug>.hintwise.org` all match.
2. Sign-in comes from the template; email goes through sign-in-link and the panel has the code box; "Delete my account" is present.
3. The label is on the sign-in allow-list, and sign-in-link and delete-account are redeployed (owner's yes).
4. The migration passes `check-schema`, and includes the `llm_apps` row if the app uses the gateway. If the app needs its own limits, the owner has named the numbers and Plabs has set them (section 7, "Spending limits"); the app shows each 429 scope in plain words.
5. No Anthropic key and no service-role key anywhere in the app.
6. The footer is present once (`grep -c data-site-footer` gives 1); the favicon is set; the page doesn't scroll sideways at 375 px; the light and dark mode switch is in the header and both themes pass the scan.
7. Option B: the owner has imported the repo in Netlify with previews off, and the domain is attached by "Attach custom domain".
8. The app links only `https://<slug>.hintwise.org`.

## 11. Working with the Plabs session

The Plabs session is a long-running cloud session titled "Plabs: <date>". It runs the platform, and its current id is in `HANDOFF.md`, "Scheduling". It applies migrations, redeploys the platform functions, attaches domains and changes gateway settings, each production step after the owner's yes.

Send it, with send_message:
- the migration's commit and sha256;
- "ready for Netlify and the domain";
- any gateway need (caps, models, `max_tokens`, new fields).
