/**
 * HintWise LLM gateway: a Supabase Edge Function (Deno) that calls Anthropic
 * with the owner's key for signed-in users of registered apps, within the
 * caps in platform.llm_apps, and writes one platform.llm_usage row per call
 * (docs/platform.md, section 3). Deployed by the "Supabase admin" workflow
 * (deploy-gateway). All logic that can be unit tested lives in
 * platform/src/gateway/ (vitest); this file only wires it.
 *
 * Request:  POST with Authorization: Bearer <user session token> and a JSON
 *           body { app, model?, max_tokens?, system?, messages, tools?,
 *           thinking?, output_config?, stream? }; thinking and effort from
 *           the allow-list in src/gateway/thinking.ts.
 * Response: the Messages API response unchanged (200), or a JSON error:
 *           401 auth, 403 app, 400/413 request, 429 cap {scope, resets_at},
 *           502 upstream {name, status, message}.
 * Stream:   with "stream": true, after the same checks, Anthropic's
 *           server-sent events unchanged as text/event-stream (200), and one
 *           llm_usage row when the stream ends (src/gateway/stream.ts). An
 *           error before the first event is the 502 JSON answer. If the
 *           caller goes away, the gateway stops sending but reads the
 *           upstream to its end and records the real usage (waitUntil keeps
 *           the worker for it). Supabase stops a worker at its wall-clock
 *           limit (400 s on paid plans); on beforeunload open streams end
 *           with an error event and are recorded with max_tokens as output.
 * Check:    body { app, check: true } makes no model call and costs nothing:
 *           200 with allowance() from src/gateway/caps.ts (allowed,
 *           uses_credit, scope, resets_at, app_open, the person's own limits,
 *           calls_left, credits, admin).
 * Anonymous: an app's own server may send `x-hintwise-app-key: <secret>`
 *           (with the public anon key as the bearer, which verify_jwt
 *           needs). When the secret's sha256 matches the app's row in
 *           platform.llm_app_anon (shared/0013), the call runs as that row's
 *           stand-in user, so every cap applies to all such visitors as one
 *           person. Answers then carry anonymous: true. Browsers cannot send
 *           the header (it is not in the CORS allow list).
 * App key only: when the app's row sets llm_apps.app_key_only (shared/0018),
 *           every call for it without the app key, including check, is
 *           refused with 403 app; a wrong key is still 401 auth.
 * Reserved: before the model call, platform.llm_reserve (shared/0019) decides
 *           under a lock per app and per person and holds the most the call can
 *           cost (src/gateway/reserve.ts), so calls made together cannot all
 *           pass a cap. The call's llm_usage row replaces the reservation;
 *           check counts the reservations too.
 * Credits:  once the free allowance is used up, a call is paid with one of
 *           the person's credits (platform.credits, shared/0008), taken before
 *           the call and given back if it fails; never past the app's caps.
 */
import Anthropic from 'npm:@anthropic-ai/sdk';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { jsonHeaders, preflight, sseHeaders } from '../../../src/gateway/cors.ts';
import { appSlug, parseBody, validateRequest, type AppRow } from '../../../src/gateway/validate.ts';
import { allowance, type Limits, type Spend } from '../../../src/gateway/caps.ts';
import { ANON_HEADER, appKeyMatches, appKeyOnlyError, refusesWithoutAppKey } from '../../../src/gateway/anon.ts';
import { buildAnthropicParams, describeError, errorRow, shutdownRow, usageRow, type UsageRow } from '../../../src/gateway/request.ts';
import { openCall, type ReserveDb, type ReserveRow } from '../../../src/gateway/reserve.ts';
import { startRelay, streamRecord, type Relay, type StreamOutcome, type UpstreamError } from '../../../src/gateway/stream.ts';

// Supabase injects SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY into every
// function; ANTHROPIC_API_KEY is the function secret set by set-gateway-key.
const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
  db: { schema: 'platform' },
  auth: { persistSession: false, autoRefreshToken: false },
});
const anthropic = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY') ?? '' });

const NO_SPEND: Spend = {
  app_day: 0,
  app_week: 0,
  app_month: 0,
  user_day: 0,
  app_user_day: 0,
  app_user_week: 0,
  app_user_day_calls: 0,
  app_user_week_calls: 0,
};

/** A set-returning function's one row, as PostgREST sends it. */
const firstRow = (data: unknown): unknown => (Array.isArray(data) ? data[0] : data);

async function spendFor(app: string, userId: string): Promise<{ spend: Spend } | { error: string }> {
  const { data, error } = await admin.rpc('llm_spend_and_held', { p_app: app, p_user: userId });
  if (error) return { error: error.message };
  return { spend: (firstRow(data) as Spend | undefined) ?? NO_SPEND };
}

function json(origin: string | null, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: jsonHeaders(origin) });
}

async function creditsOf(app: string, userId: string): Promise<number> {
  const { data, error } = await admin.from('credits').select('balance').eq('user_id', userId).eq('app', app).maybeSingle();
  if (error) console.error('credits read failed:', error.message);
  return Number(data?.balance ?? 0) || 0;
}

async function isAdmin(userId: string): Promise<boolean> {
  const { data, error } = await admin.from('admins').select('user_id').eq('user_id', userId).maybeSingle();
  if (error) console.error('admins read failed:', error.message);
  return Boolean(data);
}

const db: ReserveDb = {
  async reserve(app, userId, amountUsd, credit) {
    const { data, error } = await admin.rpc('llm_reserve', { p_app: app, p_user: userId, p_amount: amountUsd, p_credit: credit });
    if (error) return { error: error.message };
    const row = firstRow(data) as ReserveRow | undefined;
    return row ? { value: row } : { error: 'llm_reserve returned no row.' };
  },
  async takeCredit(app, userId) {
    // Atomic: two calls at once cannot spend the same credit.
    const { data, error } = await admin.rpc('credit_reserve', { p_app: app, p_user: userId });
    return error ? { error: error.message } : { value: (data as number | null | undefined) ?? null };
  },
  credits: creditsOf,
  async settle(reservationId, row) {
    const { error } = await admin.rpc('llm_settle', { p_reservation: reservationId, p_row: row });
    if (error) console.error('llm_settle failed:', error.message);
  },
  async refund(app, userId, note) {
    const { error } = await admin.rpc('credit_refund', { p_app: app, p_user: userId, p_note: note });
    if (error) console.error('credit refund failed:', error.message);
  },
};

// Supabase's runtime keeps the worker alive for promises passed to waitUntil.
const runtime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime;

// Calls still open when the worker is about to stop (wall clock, CPU, memory):
// each is recorded, which removes its reservation; a stream first ends with an
// error event.
const openCalls = new Set<{ stop(error: UpstreamError): Promise<void> }>();
addEventListener('beforeunload', (ev) => {
  const reason = String((ev as Event & { detail?: { reason?: unknown } }).detail?.reason ?? 'shutdown');
  for (const c of openCalls) void c.stop({ name: 'Shutdown', status: null, message: `The gateway stopped before the call ended (${reason}).` });
});

Deno.serve(async (req: Request): Promise<Response> => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') {
    const p = preflight(origin);
    return new Response(null, { status: p.status, headers: p.headers });
  }
  if (req.method !== 'POST') return json(origin, 405, { error: 'method', message: 'Use POST.' });

  const appKey = req.headers.get(ANON_HEADER);
  const anonymous = appKey !== null;
  let user: { id: string };
  let parsed: ReturnType<typeof parseBody>;
  let slug: ReturnType<typeof appSlug>;
  if (anonymous) {
    // An app's server for its visitors who are not signed in (shared/0013).
    parsed = parseBody(await req.text());
    if (!parsed.ok) return json(origin, parsed.status, { error: 'request', message: parsed.error });
    slug = appSlug(parsed.body);
    if (!slug.ok) return json(origin, slug.status, { error: 'request', message: slug.error });
    const { data: anonRow, error: anonError } = await admin.from('llm_app_anon').select('user_id, key_sha256').eq('slug', slug.slug).maybeSingle();
    if (anonError) {
      console.error('llm_app_anon read failed:', anonError.message);
      return json(origin, 500, { error: 'database', anonymous: true, message: 'The gateway could not check the app key.' });
    }
    if (!anonRow?.user_id || !(await appKeyMatches(appKey, anonRow.key_sha256))) {
      return json(origin, 401, { error: 'auth', anonymous: true, message: `The app key is not valid for app "${slug.slug}".` });
    }
    user = { id: anonRow.user_id as string };
  } else {
    const auth = req.headers.get('authorization') ?? '';
    const jwt = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (!jwt) return json(origin, 401, { error: 'auth', message: 'Sign in first: send Authorization: Bearer <session token>.' });
    const { data: userData, error: userError } = await admin.auth.getUser(jwt);
    if (userError || !userData?.user) return json(origin, 401, { error: 'auth', message: 'The session token is invalid or expired; sign in again.' });
    user = userData.user;
    parsed = parseBody(await req.text());
    if (!parsed.ok) return json(origin, parsed.status, { error: 'request', message: parsed.error });
    slug = appSlug(parsed.body);
    if (!slug.ok) return json(origin, slug.status, { error: 'request', message: slug.error });
  }
  const anonFlag = anonymous ? { anonymous: true } : {};

  const { data: app, error: appError } = await admin.from('llm_apps').select('*').eq('slug', slug.slug).maybeSingle();
  if (appError) return json(origin, 500, { error: 'database', message: appError.message });
  if (!app || !app.enabled) return json(origin, 403, { error: 'app', message: `App "${slug.slug}" is not enabled for the HintWise key.` });
  // An app-key-only app (shared/0018) answers only its own server: a signed-in
  // account's direct call, check or not, is refused before anything is read
  // or recorded for it. In app-key mode the key was already checked above.
  if (refusesWithoutAppKey(app, anonymous)) return json(origin, 403, appKeyOnlyError(slug.slug));

  // Who has used this app (platform.app_users, shared/0009); best effort.
  const { error: seenError } = await admin.rpc('app_seen', { p_app: slug.slug, p_user: user.id });
  if (seenError) console.error('app_seen failed:', seenError.message);

  if (parsed.body.check === true) {
    const found = await spendFor(slug.slug, user.id);
    if ('error' in found) return json(origin, 500, { error: 'database', message: found.error });
    const [credits, adminFlag] = await Promise.all([creditsOf(slug.slug, user.id), isAdmin(user.id)]);
    return json(origin, 200, { ...allowance(found.spend, app as Limits, new Date(), { credits, admin: adminFlag }), ...anonFlag });
  }

  const valid = validateRequest(parsed.body, app as AppRow);
  if (!valid.ok) return json(origin, valid.status, { error: 'request', message: valid.error });
  const request = valid.request;

  const call = await openCall(db, request, user.id, app as Limits);
  if (!call.ok) {
    if ('error' in call) return json(origin, 500, { error: 'database', message: call.error });
    const { scope, resets_at, in_flight } = call.refused;
    const why = in_flight
      ? `Calls still running hold the rest of the ${scope} cap for the HintWise key; try again when they end, at the latest at ${resets_at}.`
      : `The ${scope} spending cap for the HintWise key is reached; it resets at ${resets_at}.`;
    return json(origin, 429, { error: 'cap', scope, resets_at, credits: 0, ...anonFlag, message: `${why} You can use your own key meanwhile.` });
  }

  // Every way a call ends comes through here; the worker stays alive for it.
  const settle = (row: UsageRow, refundNote: string | null): Promise<void> => {
    openCalls.delete(waiting);
    const work = call.settle(row, refundNote);
    runtime?.waitUntil(work);
    return work;
  };
  // Until the call has a relay (or its answer), the worker's shutdown ends it here.
  const waiting = { stop: (err: UpstreamError): Promise<void> => settle(shutdownRow(request, user.id, err), err.name) };
  openCalls.add(waiting);

  const failed = async (err: unknown): Promise<Response> => {
    const d = describeError(err);
    // A paid call's credit is refunded here, so its row is not paid with it.
    await settle(errorRow(request, user.id, err), d.name);
    return json(origin, 502, { error: 'upstream', name: d.name, status: d.status, message: d.message });
  };

  if (request.stream) {
    // asResponse() gives the raw server-sent events; an HTTP error from
    // Anthropic throws here, before anything is streamed.
    const upstream = new AbortController();
    let res: Response;
    try {
      const params = buildAnthropicParams(request) as unknown as Parameters<typeof anthropic.beta.messages.create>[0];
      res = await anthropic.beta.messages.create(params, { signal: upstream.signal }).asResponse();
    } catch (err) {
      return await failed(err);
    }
    let relay: Relay | null = null;
    let ended = false; // a short stream can end inside startRelay, before relay is set
    const onEnd = async (outcome: StreamOutcome): Promise<void> => {
      ended = true;
      if (relay) openCalls.delete(relay);
      const { row, refund } = streamRecord(request, user.id, outcome, call.paid);
      await settle(row, refund ? (outcome.error?.name ?? 'stream') : null);
    };
    const started = await startRelay(res.body, { onEnd, abortUpstream: () => upstream.abort() });
    if (!started.ok) {
      const e = started.error;
      return json(origin, 502, { error: 'upstream', name: e.name, status: e.status, message: e.message });
    }
    relay = started;
    openCalls.delete(waiting);
    if (!ended) openCalls.add(relay);
    // After the caller leaves, the upstream is still read to its end.
    runtime?.waitUntil(relay.done);
    return new Response(relay.body, { status: 200, headers: sseHeaders(origin) });
  }

  try {
    const params = buildAnthropicParams(request) as unknown as Parameters<typeof anthropic.beta.messages.create>[0];
    const response = await anthropic.beta.messages.create(params);
    await settle({ ...usageRow(request, user.id, response as { model?: string; usage?: Anthropic.Beta.BetaUsage }), paid_with_credit: call.paid }, null);
    // Unchanged, including stop_reason "refusal": the app decides what to show.
    return json(origin, 200, response);
  } catch (err) {
    return await failed(err);
  }
});
