/**
 * Self-service account deletion: the logic of the delete-account edge
 * function (platform/supabase/functions/delete-account, docs/platform.md
 * "Account deletion"). Plain fetch, no SDK, so vitest covers all of it.
 *
 * Request: POST application/json { confirm: "DELETE", expectedUserId } from a
 * deployed HintWise app page (Origin https://<app>.hintwise.org), with
 * Authorization: Bearer <the user's session token>. expectedUserId is the id
 * of the person the page shows. App copies older than 31 December 2026 do
 * not send it; without it, the token alone says whose account it is.
 *
 * Steps:
 *   1. The token must belong to a live user (GET /auth/v1/user),
 *      and that user must be expectedUserId when the request has one: a
 *      browser's session can change to another person's under an open page.
 *   2. That session must come from a sign-in within RECENT_SIGN_IN_MS: the
 *      newest amr[].timestamp in the token, which belongs to the session and
 *      survives token refreshes (the user's last_sign_in_at does not: a
 *      fresh sign-in on another device would make an old session pass). So
 *      a session left open, or an old stolen token, cannot delete the account.
 *   3. Every app that keeps data outside the shared project (OUTSIDE_APPS,
 *      outside-apps.ts) is asked, with this same session token, to forget
 *      the person. Unless every one answers that it is done (or that nothing
 *      was stored), nothing more is deleted and the person is told the
 *      account was not deleted and to try again. So the account is never
 *      deleted while an outside app may still hold the person's data. An
 *      app's data may be gone before the account is (it answered late, or
 *      done beside one that failed); a retry finishes the job.
 *   4. platform.delete_hintwise_data(uid) deletes the user's rows in
 *      platform and every app_% schema (0004_account_deletion.sql) and says
 *      which other schemas on the shared project still refer to the user.
 *   5. Only when none do, the auth user is deleted (Auth admin API). If some
 *      do, the sign-in stays: another app on the project uses it, and
 *      deleting it would delete that app's data too.
 *
 * Answers (JSON, shown to the person by the app):
 *   200 { status: 'deleted', message }               sign-in and HintWise data gone
 *   200 { status: 'data-deleted', message }          HintWise data gone, sign-in kept
 *   401 { status: 'error', message }                 no or expired session
 *   403 { status: 'reauth', message }                sign in again first
 *   409 { status: 'session-changed', message }       the token is not expectedUserId's; nothing deleted
 *   503 { status: 'error', message }                 an outside app did not answer done; account not deleted
 *   400/403/405/413/500 { status: 'error', message }
 *
 * The log holds counts and outcomes only: never the user id or address, and
 * never whether an outside app held anything for the person.
 */
import { jsonHeaders, preflight, type CorsOptions } from '../gateway/cors.ts';
import { restDb } from '../signin/db.ts';
import { isAppOrigin } from '../signin/validate.ts';
import { errorText, readBody } from '../signin/util.ts';
import { forgetOutside, listNames, NOT_REACHED_APPS, type KnownApp, type OutsideApp } from './outside-apps.ts';

export interface DeleteEnv {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
}

export interface DeleteDeps {
  env: DeleteEnv;
  fetch: typeof fetch;
  now?: () => number;
  log?: (line: string) => void;
  /** The outside apps to ask (OUTSIDE_APPS unless a test gives others). */
  outsideApps?: readonly OutsideApp[];
  /** A signal that aborts after `ms` (AbortSignal.timeout unless a test gives one). */
  timeoutSignal?: (ms: number) => AbortSignal;
}

export type DeleteAnswer =
  | { status: 'deleted'; message: string }
  | { status: 'data-deleted'; message: string }
  | { status: 'reauth'; message: string }
  | { status: 'session-changed'; message: string }
  | { status: 'error'; message: string };

/** The word the person types to confirm. */
export const CONFIRM_WORD = 'DELETE';
/** A sign-in older than this must be repeated before deleting. */
export const RECENT_SIGN_IN_MS = 15 * 60 * 1000;
export const MAX_BODY_BYTES = 1024;

/** What a deletion did, naming the apps it does not reach yet (NOT_REACHED_APPS), so it claims no more than is done. */
export function deletedMessage(notReached: readonly KnownApp[]): string {
  if (!notReached.length) return 'Your account is deleted, and so is your data in every HintWise app.';
  const those = notReached.length === 1 ? 'it' : 'any of them';
  return (
    `Your account is deleted, and so is your data in every HintWise app but ${listNames(notReached)}. ` +
    `If you used ${those}, delete what you made there, or email support@hintwise.org.`
  );
}

/**
 * What the page says before deleting, while the advice can still be
 * followed (an app keyed to the sign-in cannot be reached once it is gone).
 * The template's "Delete my account" description carries these words.
 */
export function notReachedNote(notReached: readonly KnownApp[]): string {
  return notReached.length ? `It does not reach ${listNames(notReached, 'or')}: delete what you made there first.` : '';
}

function dataDeleted(notReached: readonly KnownApp[]): string {
  return `Your data in every HintWise app${notReached.length ? ` but ${listNames(notReached)}` : ''} is deleted`;
}

/** The same when the sign-in had to be kept. */
export function signInKeptMessage(notReached: readonly KnownApp[]): string {
  const there = notReached.length ? `, or your data in ${listNames(notReached)}` : ' too';
  return (
    `${dataDeleted(notReached)}. Your sign-in is also used by another app on this service, so it was kept. ` +
    `To remove it${there}, email support@hintwise.org from this address.`
  );
}

/** The same when the sign-in's removal failed. */
export function signInNotRemovedMessage(notReached: readonly KnownApp[]): string {
  return `${dataDeleted(notReached)}, but your sign-in could not be removed. Try again, or email support@hintwise.org.`;
}

/**
 * When an outside app did not answer done: the account stays. Only that is
 * certain: an app may have removed the data and answered late, or its
 * answer may have been lost, so the message says the removal could not be
 * confirmed, not that it failed. `later` when an app asked to slow down
 * (429): its limit may last the hour.
 */
export function outsideFailedMessage(failed: readonly KnownApp[], later = false): string {
  return (
    `We could not confirm that your data in ${listNames(failed)} was removed, so your account was not deleted. ` +
    `Try again ${later ? 'later' : 'in a minute'}, or email support@hintwise.org.`
  );
}

export const DELETED = deletedMessage(NOT_REACHED_APPS);
export const NOT_REACHED_NOTE = notReachedNote(NOT_REACHED_APPS);
export const SIGN_IN_KEPT = signInKeptMessage(NOT_REACHED_APPS);
export const SIGN_IN_NOT_REMOVED = signInNotRemovedMessage(NOT_REACHED_APPS);
export const REAUTH =
  'For your safety, sign in again, then delete your account within 15 minutes.';
/** The template's SIGN_IN_CHANGED carries the same words. */
export const SIGN_IN_CHANGED = 'The sign-in in this browser changed. Nothing was deleted.';

const CORS: CorsOptions = { dev: false, allow: (o) => isAppOrigin(o) };

export interface DeletionResult {
  deleted: Record<string, number>;
  other_schemas: string[];
}

function bearer(req: Request): string {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '');
  return m ? m[1] : '';
}

function adminHeaders(key: string): Record<string, string> {
  return {
    apikey: key,
    ...(key.startsWith('sb_') ? {} : { authorization: `Bearer ${key}` }),
    accept: 'application/json',
  };
}

/** The user behind a session token, or null when it is not a live session. */
export async function sessionUser(
  fetchFn: typeof fetch,
  env: DeleteEnv,
  token: string,
): Promise<{ id: string } | null> {
  const res = await fetchFn(`${env.SUPABASE_URL.replace(/\/+$/, '')}/auth/v1/user`, {
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${token}`, accept: 'application/json' },
  });
  if (!res.ok) return null;
  const u = (await res.json().catch(() => null)) as { id?: unknown } | null;
  if (!u || typeof u.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(u.id)) return null;
  return { id: u.id };
}

/**
 * When this session's sign-in happened, in ms: the newest amr[].timestamp
 * (seconds) of the token's payload, or null. Call only after
 * /auth/v1/user accepted the token, which checks its signature.
 */
export function sessionSignInAt(token: string): number | null {
  const part = token.split('.')[1];
  if (!part) return null;
  let payload: { amr?: unknown };
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    payload = JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))) as { amr?: unknown };
  } catch {
    return null;
  }
  if (!Array.isArray(payload?.amr)) return null;
  const ts = payload.amr
    .map((a) => Number((a as { timestamp?: unknown } | null)?.timestamp))
    .filter((t) => Number.isFinite(t) && t > 0);
  return ts.length ? Math.max(...ts) * 1000 : null;
}

/** True when the sign-in is no older than RECENT_SIGN_IN_MS (and not in the future by more than a minute). */
export function signedInRecently(signInAt: number | null, now: number): boolean {
  if (signInAt === null || !Number.isFinite(signInAt)) return false;
  return now - signInAt <= RECENT_SIGN_IN_MS && signInAt - now <= 60_000;
}

export async function handleDeleteAccount(req: Request, deps: DeleteDeps): Promise<Response> {
  const origin = req.headers.get('origin');
  const log = deps.log ?? ((l: string) => console.log(l));
  const now = (deps.now ?? Date.now)();
  const reply = (status: number, body: DeleteAnswer): Response =>
    new Response(JSON.stringify(body), { status, headers: jsonHeaders(origin, CORS) });

  if (req.method === 'OPTIONS') {
    const p = preflight(origin, CORS);
    return new Response(null, p);
  }
  if (req.method !== 'POST') return reply(405, { status: 'error', message: 'Use POST.' });
  if (!isAppOrigin(origin)) return reply(403, { status: 'error', message: 'Delete your account from a HintWise app.' });
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = deps.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    log('delete-account: not configured');
    return reply(500, { status: 'error', message: 'Account deletion is not set up. Email support@hintwise.org.' });
  }

  const text = await readBody(req, MAX_BODY_BYTES);
  if (text === null) return reply(413, { status: 'error', message: 'The request is too large.' });
  let confirm: unknown;
  let expectedUserId: unknown;
  try {
    const body = JSON.parse(text) as { confirm?: unknown; expectedUserId?: unknown } | null;
    confirm = body?.confirm;
    expectedUserId = body?.expectedUserId;
  } catch {
    confirm = undefined;
  }
  if (confirm !== CONFIRM_WORD) return reply(400, { status: 'error', message: `Type ${CONFIRM_WORD} to confirm.` });

  const token = bearer(req);
  if (!token) return reply(401, { status: 'error', message: 'Sign in first.' });

  try {
    const user = await sessionUser(deps.fetch, deps.env, token);
    if (!user) return reply(401, { status: 'error', message: 'Your session has ended. Sign in again.' });
    // Absent from older app copies. Anything else that is not this user's id is refused, null and '' too.
    if (expectedUserId !== undefined && expectedUserId !== user.id) {
      log('delete-account: session changed');
      return reply(409, { status: 'session-changed', message: SIGN_IN_CHANGED });
    }
    if (!signedInRecently(sessionSignInAt(token), now)) {
      log('delete-account: reauth');
      return reply(403, { status: 'reauth', message: REAUTH });
    }

    // Outside apps first: their check of the token needs the sign-in to still exist.
    const outside = await forgetOutside(deps.fetch, token, { apps: deps.outsideApps, timeoutSignal: deps.timeoutSignal });
    const failed = outside.filter((o) => o.failure !== null);
    if (failed.length) {
      log(`delete-account: ${failed.length} of ${outside.length} outside app(s) failed (${failed.map((o) => `${o.app.label} ${o.failure}`).join(', ')}), account not deleted`);
      const later = failed.some((o) => o.failure === 'HTTP 429');
      return reply(503, { status: 'error', message: outsideFailedMessage(failed.map((o) => o.app), later) });
    }
    const asked = `${outside.length} outside app(s)`;

    const db = restDb(deps.fetch, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    const result = await db.rpc<DeletionResult>('delete_hintwise_data', { p_uid: user.id });
    const rows = Object.values(result?.deleted ?? {}).reduce((a, b) => a + Number(b || 0), 0);
    const others = Array.isArray(result?.other_schemas) ? result.other_schemas : [];

    if (others.length) {
      log(`delete-account: data deleted (${rows} rows, ${asked}), sign-in kept (used by ${others.length} other schema(s))`);
      return reply(200, { status: 'data-deleted', message: SIGN_IN_KEPT });
    }

    const res = await deps.fetch(`${SUPABASE_URL.replace(/\/+$/, '')}/auth/v1/admin/users/${user.id}`, {
      method: 'DELETE',
      headers: adminHeaders(SUPABASE_SERVICE_ROLE_KEY),
    });
    if (!res.ok && res.status !== 404) {
      log(`delete-account: data deleted (${rows} rows, ${asked}), auth delete failed HTTP ${res.status}`);
      return reply(500, { status: 'error', message: SIGN_IN_NOT_REMOVED });
    }
    log(`delete-account: deleted (${rows} rows, ${asked} and the sign-in)`);
    return reply(200, { status: 'deleted', message: DELETED });
  } catch (e) {
    // The error's code only: a Postgres DETAIL line can carry key values.
    const code = /"code"\s*:\s*"([0-9A-Z]{5})"/.exec(errorText(e))?.[1] ?? (/^delete_hintwise_data: HTTP (\d{3})/.exec(errorText(e))?.[1] ?? 'network');
    log(`delete-account: failed (${code})`);
    return reply(500, { status: 'error', message: 'Something went wrong. Try again, or email support@hintwise.org.' });
  }
}
