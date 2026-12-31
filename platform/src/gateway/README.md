# LLM gateway

The pure logic of the `llm-gateway` Supabase Edge Function (design:
`docs/platform.md`, section 3). The Deno entry point is
`platform/supabase/functions/llm-gateway/index.ts`; it imports these modules
with `.ts` extensions and only wires them to supabase-js and the Anthropic SDK.

| Module | What it does |
|---|---|
| `pricing.ts` | `PRICES`, `KNOWN_MODELS`, `FALLBACK_MODELS`, `costUsd(model, usage)` (Haiku's 100K-token tier, unknown models billed at Opus prices) |
| `caps.ts` | `decide(spend, limits, now)`: allowed, or `{scope, resets_at}` for `app-month`, `app-week`, `app-day`, `app-user-week`, `app-user-day` (optional per-app caps for one user, 0006) and `user-day` (one user across all apps); UTC windows |
| `reserve.ts` | `worstCaseUsd(request)`: what a call reserves before it runs; `openCall`: reserve (shared/0019), take a credit when the person's own cap is reached, and settle once |
| `validate.ts` | `parseBody` (1 MB limit), `appSlug`, `validateRequest` (model in `allowed_models`, `max_tokens` clamped, at most 200 messages, `stream` a boolean) |
| `thinking.ts` | `checkThinking`: the allow-list for `thinking.type` and `output_config.effort` per model (`claude-opus-5-5`: adaptive only; `claude-sonnet-5-5`: also `between_tools`; `claude-haiku-5-5`: also `disabled`; thinking off needs effort `high` or below) |
| `cors.ts` | `https://*.hintwise.org` and `http://localhost:5173`; `preflight`, `jsonHeaders`, `sseHeaders` |
| `request.ts` | `buildAnthropicParams` (server-side refusal fallback behind `SERVER_SIDE_FALLBACK`, not for Haiku), `usageRow`, `errorRow`, `shutdownRow` |
| `anon.ts` | app-key mode (shared/0013): `ANON_HEADER` (`x-hintwise-app-key`), `appKeyMatches` (sha256, constant time, at least 32 characters); app-key-only apps (shared/0018): `refusesWithoutAppKey`, `appKeyOnlyError` |
| `stream.ts` | `SseMeter` (usage from `message_start` and `message_delta`), `startRelay` (events passed through unchanged; an error before the first event comes back as a JSON failure; after the caller leaves the upstream is read to its end; upstream errors, shutdown), `streamRow` (`max_tokens` as output when there was no final `message_delta`), `refundsCredit`, `streamRecord` (a refunded row is not `paid_with_credit`) |

Tests: `platform/test/*.test.ts` (`npm run coverage` in `platform/`).
`gateway-entry-db.test.ts` and `gateway-reserve-db.test.ts` need a Postgres 16
or later and are skipped without `PLATFORM_PG_URL` (CI sets it):

```bash
docker run -d --rm -e POSTGRES_PASSWORD=race -p 127.0.0.1:55438:5432 postgres:17
PLATFORM_PG_URL=postgres://postgres:race@127.0.0.1:55438/postgres npm test
```

## Contract

`POST https://<ref>.supabase.co/functions/v1/llm-gateway` with
`Authorization: Bearer <user session token>` and a JSON body
`{ app, model?, max_tokens?, system?, messages, tools?, thinking?,
output_config?, stream? }`. On success the Messages API response is returned
unchanged (a refusal arrives as `stop_reason: "refusal"`). With
`"stream": true` the answer is Anthropic's server-sent events, unchanged, as
`text/event-stream`, and one `llm_usage` row is written when the stream ends
(`stream.ts` has the rules). Errors are JSON with CORS headers:

| Status | Body |
|---|---|
| 401 | `{ error: 'auth', message }` no or invalid session token |
| 401 | `{ error: 'auth', anonymous: true, message }` app-key mode: the key is missing from `platform.llm_app_anon` or wrong |
| 403 | `{ error: 'app', message }` app not in `platform.llm_apps` or disabled, or an app-key-only app called without its key |
| 400 / 413 | `{ error: 'request', message }` bad body, disallowed model, a thinking or effort setting outside the allow-list, too many messages, body over 1 MB |
| 429 | `{ error: 'cap', scope, resets_at, message }` a cap is reached; when only calls in flight fill it, `resets_at` is when the last of them must have ended (at most ten minutes) |
| 502 | `{ error: 'upstream', name, status, message }` the Anthropic call failed (when streaming: before the first event) |

## App-key mode and app-key-only apps

An app's own server may call the gateway for visitors who are not signed in:
it sends `x-hintwise-app-key: <secret>`, with the public anon key as the
bearer. When the secret's sha256 matches the app's `platform.llm_app_anon`
row (shared/0013, admin command `anon-setup`), the call runs as that row's
stand-in user, so every cap counts all such visitors as one person, and
answers carry `anonymous: true`. Browsers cannot send the header (it is not
in the CORS allow list).

Such an app usually sets its per-person daily cap to its own daily cap, so a
signed-in account calling the gateway directly for it could use up the day.
`platform.llm_apps.app_key_only` (shared/0018, default false) closes that:
when true, every call for the app without the app's key, `check` included,
is refused with 403 `app` before anything is read or recorded for the
caller; a wrong key is still 401. With the switch on and no `llm_app_anon`
row, the app gets no answers on the HintWise key at all. Turn it on with
`anon-setup <slug> --key-sha256=<hex> --app-key-only` or SQL
(`supabase/ops/letmeclaudethat-app-key-only.sql`); off with
`update platform.llm_apps set app_key_only = false where slug = '<slug>';`.

## Running locally

Only with the Supabase CLI installed (not needed for the tests):

```bash
cd platform
supabase functions serve llm-gateway --env-file ./supabase/.env.local --no-verify-jwt
```

with `supabase/.env.local` (git-ignored by the root `.env` rule only if named
`.env`; do not commit it) holding `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
and `ANTHROPIC_API_KEY`. `--no-verify-jwt` skips the platform's JWT check; the
function still calls `auth.getUser` itself.

## Deploying

Dispatch the "Supabase admin" workflow with command `deploy-gateway` (project
dir `platform/`, `supabase/config.toml` names the entry point) and
`set-gateway-key` for the `ANTHROPIC_API_KEY` function secret. The
`platform.llm_apps` row for an app is added by the app's migration.
