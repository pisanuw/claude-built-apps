/**
 * HintWise apps that keep a person's data in their own store, outside the
 * shared Supabase project (docs/platform.md, "Account deletion"). This file
 * is the one list. delete-account (delete-service.ts) asks every app in
 * OUTSIDE_APPS to forget the person before it deletes anything itself, and
 * deletes nothing of its own unless every one of them answers that it is
 * done. An app's forget cannot be undone: one that removed the data and
 * answered late, or answered done beside one that failed, has removed it
 * although the account stays; a retry finishes the job.
 *
 * The forget contract, which an app answers before it is listed here:
 *
 *   POST <forgetUrl>
 *   Authorization: Bearer <the person's HintWise session token>
 *   Content-Type: application/json
 *   { "confirm": "DELETE" }
 *
 * The app checks the token itself (GET https://auth.hintwise.org/auth/v1/user
 * with the public anon key) and removes everything it keeps for that
 * account. It answers 200 { "forgotten": true } when it removed something,
 * and 200 { "forgotten": false } when nothing was stored (so a repeat is
 * fine). Anything else is a failure: another status, a redirect, an answer
 * that is not JSON with a boolean `forgotten`, or no answer within
 * OUTSIDE_TIMEOUT_MS. The token goes nowhere but a
 * https://<label>.hintwise.org address whose label is on the sign-in
 * allow-list (isAppLabel).
 *
 * The token reads and writes the person's rows in every HintWise app until
 * it expires, so an app never logs, stores or forwards the Authorization
 * header or the token: it sends it only to the sign-in service to check it.
 * A listed app's function is reviewed for that before it joins the list.
 * Take an app out of OUTSIDE_APPS, and redeploy delete-account, before its
 * site is retired, so its name never gets anyone's token.
 */
import { readBody } from '../signin/util.ts';
import { isAppLabel } from '../signin/validate.ts';

export interface OutsideApp {
  /** The app's hintwise.org label. */
  label: string;
  /** The app's name as people know it, for the message when it fails. */
  name: string;
  /** https://<label>.hintwise.org/<path>, and nothing else. */
  forgetUrl: string;
}

export interface KnownApp {
  label: string;
  name: string;
}

/** Asked, all at once, to forget the person on every account deletion. */
export const OUTSIDE_APPS: readonly OutsideApp[] = [
  // pisan-labs/autocomplete-mess: the nickname, best streaks, board entries and
  // records of sentences shown, in Netlify Blobs (netlify/functions/lib/handler.ts, forget).
  { label: 'autocomplete-mess', name: 'Autocomplete Mess', forgetUrl: 'https://autocomplete-mess.hintwise.org/api/forget' },
];

/**
 * The rule: every HintWise app (one served at https://<app>.hintwise.org)
 * that keeps a person's data outside the shared project, under their
 * HintWise sign-in or their email address, is either in OUTSIDE_APPS or
 * here. The apps here have no forget address yet, so account deletion does
 * not reach them, and the messages name them, so they say no more than is
 * done. An app moves to OUTSIDE_APPS once it answers the contract above.
 * Data the shared project holds with no key to auth.users counts as
 * outside it (UpvoteMe).
 */
export const NOT_REACHED_APPS: readonly KnownApp[] = [
  // pisanuw/upvote: NextAuth users in app_upvoteme, with no key to auth.users.
  { label: 'upvoteme', name: 'UpvoteMe' },
  // pisanuw/pastemd: users and posts in Netlify Blobs, keyed by email address.
  { label: 'paste-md', name: 'PasteMD' },
  // pisanuw/digitalme: conversations and saved keys in SQLite on its Render server.
  { label: 'ypai', name: 'YPai' },
  // pisan-labs/chess-tournament-director: its own accounts (Google sign-in on
  // its Render server, td.hintwise.org; docs/google-oauth.md).
  { label: 'chesstd', name: 'Chess TD' },
  // pisanuw/meetme: its own accounts and calendar access (Google sign-in on its
  // Netlify functions; docs/google-oauth.md).
  { label: 'meetme', name: 'MeetMe' },
];

/** How long one outside app may take to answer: its own token check, its store's writes and a cold start. */
export const OUTSIDE_TIMEOUT_MS = 8_000;
/** The answer is a few bytes; anything longer than this is not one. */
export const MAX_ANSWER_BYTES = 4096;

const FORGET_URL = /^https:\/\/([a-z0-9-]{1,63})\.hintwise\.org\/[A-Za-z0-9/_-]*$/;

/**
 * True when the app's forget address is https://<its label>.hintwise.org/<plain path>
 * and the label is on the sign-in allow-list, so a mistyped or retired name
 * that someone else could take never gets a token.
 */
export function forgetUrlOk(app: OutsideApp): boolean {
  const m = FORGET_URL.exec(app.forgetUrl);
  return !!m && m[1] === app.label && isAppLabel(app.label);
}

/** "A", "A and B", "A, B and C" (or "A, B or C"). */
export function listNames(apps: readonly KnownApp[], word: 'and' | 'or' = 'and'): string {
  const names = apps.map((a) => a.name);
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${word} ${names[names.length - 1]}`;
}

/** Why an app's forget failed; null when it is done. No more than this is ever logged. */
export type ForgetFailure = 'bad-url' | 'timeout' | 'network' | 'bad-answer' | `HTTP ${number}`;

export interface ForgetOutcome {
  app: OutsideApp;
  failure: ForgetFailure | null;
}

export interface ForgetOptions {
  apps?: readonly OutsideApp[];
  /** A signal that aborts after `ms`; AbortSignal.timeout unless a test gives one. */
  timeoutSignal?: (ms: number) => AbortSignal;
}

async function forgetOne(fetchFn: typeof fetch, token: string, app: OutsideApp, timeoutSignal: (ms: number) => AbortSignal): Promise<ForgetFailure | null> {
  if (!forgetUrlOk(app)) return 'bad-url';
  try {
    const res = await fetchFn(app.forgetUrl, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ confirm: 'DELETE' }),
      // A redirect would send the token on to another address: it is a failure instead.
      redirect: 'error',
      signal: timeoutSignal(OUTSIDE_TIMEOUT_MS),
    });
    if (res.status !== 200) {
      await res.body?.cancel().catch(() => undefined);
      return `HTTP ${res.status}`;
    }
    const text = await readBody(res, MAX_ANSWER_BYTES);
    if (text === null) await res.body?.cancel().catch(() => undefined);
    let answer: unknown;
    try {
      answer = text === null ? null : JSON.parse(text);
    } catch {
      answer = null;
    }
    const forgotten = answer && typeof answer === 'object' ? (answer as { forgotten?: unknown }).forgotten : undefined;
    return typeof forgotten === 'boolean' ? null : 'bad-answer';
  } catch (e) {
    const name = (e as { name?: unknown } | null)?.name;
    return name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'network';
  }
}

/**
 * Asks every outside app, all at once, to forget the person behind `token`.
 * Never throws; each outcome says whether that app is done. The caller logs
 * outcomes only: whether an app had anything is the person's business.
 */
export async function forgetOutside(fetchFn: typeof fetch, token: string, opts: ForgetOptions = {}): Promise<ForgetOutcome[]> {
  const apps = opts.apps ?? OUTSIDE_APPS;
  const timeoutSignal = opts.timeoutSignal ?? ((ms: number) => AbortSignal.timeout(ms));
  return Promise.all(apps.map(async (app) => ({ app, failure: await forgetOne(fetchFn, token, app, timeoutSignal) })));
}
