/**
 * "Delete my account" for a signed-in visitor (docs/platform.md, "Account
 * deletion"). The platform's delete-account function asks the apps that keep
 * data outside the shared project to forget the visitor, then deletes their
 * data in every app on it, then their sign-in, unless another app on the
 * shared sign-in service still uses it. It needs a sign-in from the last 15
 * minutes and the word DELETE typed out. The page's one client follows
 * whoever is signed in in this browser, another tab's sign-in too, so the
 * request is only for the person the panel shows (expectedUserId). A few apps it does not reach yet
 * (UpvoteMe, PasteMD, YPai, Chess TD, MeetMe); the description says so
 * before deleting, and the messages name them after.
 *
 * Each app keeps a copy in src/lib/, the same as platform/templates/app's.
 * The sign-in controls (auth.ts, mountSignIn) show deleteAccountControl in
 * the signed-in person's panel, next to "Sign out".
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabase, supabaseEnv } from './supabase';

export type AccountClient = Pick<SupabaseClient, 'auth'>;

/** The word the visitor types; the function checks the same word. */
export const CONFIRM_WORD = 'DELETE';

/** `otherSession`: a different account is signed in in this browser at the end, and stays so; the message says it. */
export type DeleteResult =
  | { status: 'deleted'; message: string; otherSession?: true }
  | { status: 'data-deleted'; message: string; otherSession?: true }
  | { status: 'reauth'; message: string }
  | { status: 'error'; message: string };

/** The function's own words for a deletion, the same as its DELETED (platform/src/account/delete-service.ts); used when it sends none. */
export const DELETED_MESSAGE =
  'Your account is deleted, and so is your data in every HintWise app but UpvoteMe, PasteMD, YPai, Chess TD and MeetMe. If you used any of them, delete what you made there, or email support@hintwise.org.';
/** The session is not the shown person's; the same as the function's SIGN_IN_CHANGED. */
export const SIGN_IN_CHANGED = 'The sign-in in this browser changed. Nothing was deleted.';
/** Added to the words for a deletion when the browser's session is someone else's by the time it is done. */
export const OTHER_SIGNED_IN = 'Meanwhile, this browser was signed in to a different account. That account was not deleted, and it stays signed in.';
/** Shown on the signed-out panel after "Sign in again". */
export const SIGN_IN_AGAIN = 'Sign in again, then open "Delete my account" within 15 minutes.';

/** The function's URL for the configured project, or null without Supabase env. */
export function deleteAccountUrl(env: Record<string, unknown> = import.meta.env): string | null {
  const e = supabaseEnv(env);
  return e ? `${e.url.replace(/\/+$/, '')}/functions/v1/delete-account` : null;
}

/** Reads the function's answer; anything unexpected becomes an error with a message to show. */
export function toDeleteResult(httpStatus: number, data: unknown): DeleteResult {
  const d = typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
  const message = typeof d.message === 'string' && d.message ? d.message : '';
  if (d.status === 'deleted') return { status: 'deleted', message: message || DELETED_MESSAGE };
  if (d.status === 'data-deleted') return { status: 'data-deleted', message: message || DELETED_MESSAGE };
  if (d.status === 'reauth') return { status: 'reauth', message: message || 'Sign in again, then delete your account.' };
  if (d.status === 'session-changed') return { status: 'error', message: SIGN_IN_CHANGED };
  return { status: 'error', message: message || `The account service answered ${httpStatus}.` };
}

export interface DeleteOptions {
  /** The id of the person the panel shows, as it was drawn: never looked up again at the press. */
  expectedUserId: string;
  client?: AccountClient;
  env?: Record<string, unknown>;
  fetch?: typeof fetch;
}

/**
 * Asks the platform to delete the account of `expectedUserId`, the person the
 * panel shows. Never throws. Any other session deletes nothing: the check is
 * on the session getSession() answered with, whose token is the one sent,
 * because that call may refresh the token first and answer with the session
 * of someone who signed in meanwhile. The function checks the id again.
 * After deleted, the sign-in is gone, and every session with it. After
 * data-deleted the sign-in is kept, so the service is asked to end all its
 * sessions, a forgotten or stolen one too, with the token that was sent: it
 * names only this person. That is a try: once the token has stopped working
 * (it expired, or they signed out in another tab), their others may go on.
 * Then this browser is signed out, unless someone else has signed in in it
 * by now: their session stays. Each request leaves time for that, so the
 * stored session is read after the first and again after the sign-out's own.
 * A sign-in in another tab at the very instant of the removal can still be
 * lost: that tab's change to the stored session may not have reached this
 * one yet, and the library has no "sign out only if it is still theirs".
 */
export async function deleteAccount(confirm: string, opts: DeleteOptions): Promise<DeleteResult> {
  const env = opts.env ?? import.meta.env;
  const e = supabaseEnv(env);
  const url = deleteAccountUrl(env);
  if (!e || !url) return { status: 'error', message: 'Account deletion is not set up for this app.' };
  const client = opts.client ?? getSupabase();
  const { data } = await client.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { status: 'error', message: 'Sign in first.' };
  // No id (a caller that is not type checked) deletes nothing either.
  if (!opts.expectedUserId || data.session?.user?.id !== opts.expectedUserId) return { status: 'error', message: SIGN_IN_CHANGED };
  let res: Response;
  try {
    res = await (opts.fetch ?? fetch)(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', apikey: e.anonKey, authorization: `Bearer ${token}` },
      body: JSON.stringify({ confirm, expectedUserId: opts.expectedUserId }),
    });
  } catch {
    return { status: 'error', message: 'Could not reach the account service. Check your connection and try again.' };
  }
  const result = toDeleteResult(res.status, await res.json().catch(() => null));
  if (result.status === 'deleted' || result.status === 'data-deleted') {
    const someoneElse = async (): Promise<boolean> => {
      const stored = (await client.auth.getSession().catch(() => null))?.data.session;
      return Boolean(stored && stored.user?.id !== opts.expectedUserId);
    };
    if (result.status === 'data-deleted') await client.auth.admin.signOut(token, 'global').catch(() => undefined);
    let other = await someoneElse();
    if (!other) {
      // Local: it takes the stored session away before its request, so nobody who signs in during that request loses theirs.
      await client.auth.signOut({ scope: 'local' }).catch(() => undefined);
      other = await someoneElse();
    }
    if (other) return { ...result, message: `${result.message} ${OTHER_SIGNED_IN}`, otherSession: true };
  }
  return result;
}

/**
 * The control: a closed "Delete my account" section with what it does, a
 * box for the word DELETE and the button. `onDone` gets the message to show
 * on the signed-out panel: after the account is gone, or after "Sign in
 * again" when the sign-in was too old. Not when deleteAccount found someone
 * else signed in in this browser (otherSession): the message then stays in
 * this control, so it is never kept for that person's own sign-out.
 *
 * Order matters to a panel that re-renders on sign-in changes: after a
 * deletion, onDone runs once deleteAccount has returned, and its sign-out's
 * SIGNED_OUT event has usually re-rendered the panel already (this control
 * is then off the page). After "Sign in again", onDone runs before the
 * sign-out. mountSignIn handles both (auth.ts, farewellFor).
 */
export function deleteAccountControl(opts: DeleteOptions & { onDone?: (message: string) => void }): HTMLElement {
  const box = document.createElement('details');
  box.className = 'hw-account-delete';
  const summary = document.createElement('summary');
  summary.textContent = 'Delete my account';
  const what = document.createElement('p');
  what.textContent =
    'This deletes your sign-in and what HintWise apps keep for you, and cannot be undone. ' +
    'It does not reach UpvoteMe, PasteMD, YPai, Chess TD or MeetMe: delete what you made there first. ' +
    'If you signed in more than 15 minutes ago, you will be asked to sign in again first.';
  const form = document.createElement('form');
  const label = document.createElement('label');
  label.textContent = `Type ${CONFIRM_WORD} to confirm `;
  const input = document.createElement('input');
  input.autocomplete = 'off';
  input.spellcheck = false;
  label.append(input);
  const go = document.createElement('button');
  go.type = 'submit';
  go.textContent = 'Delete my account';
  go.disabled = true;
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  const again = document.createElement('button');
  again.type = 'button';
  again.textContent = 'Sign in again';
  again.addEventListener('click', () => {
    opts.onDone?.(SIGN_IN_AGAIN);
    void (opts.client ?? getSupabase()).auth.signOut({ scope: 'local' }).catch(() => undefined);
  });
  input.addEventListener('input', () => {
    go.disabled = input.value.trim() !== CONFIRM_WORD;
  });
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (input.value.trim() !== CONFIRM_WORD) return;
    go.disabled = true;
    status.textContent = 'Deleting...';
    void deleteAccount(CONFIRM_WORD, opts).then((r) => {
      if ((r.status === 'deleted' || r.status === 'data-deleted') && !r.otherSession) opts.onDone?.(r.message);
      status.textContent = r.message;
      go.disabled = r.status === 'deleted' || r.status === 'data-deleted';
      if (r.status === 'reauth' && !again.isConnected) box.append(again);
    });
  });
  form.append(label, go);
  box.append(summary, what, form, status);
  return box;
}
