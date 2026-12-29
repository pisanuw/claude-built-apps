/**
 * The screen to come back to after a sign-in that leaves the page (AC-51, S3-4). Google returns to the page's address
 * with `?code=` and no hash, and the emailed link opens a new page with `?token_hash=…&type=email` and no hash, so the
 * route open when the sign-in started is kept in this browser's local storage, written when "Sign in with Google" is
 * pressed or a code is asked for, opened once by the page that comes back, and removed at any change of person on a
 * page that stayed (R3.1-6).
 */
import { parseRoute } from '../core/router';

export const RETURN_KEY = 'line-break:return';

/** Notes the route open now (a press in the sign-in controls). */
export function rememberRoute(hash: string, storage: () => Storage | null = () => window.localStorage): void {
  if (parseRoute(hash).name === 'notfound') return;
  try {
    storage()?.setItem(RETURN_KEY, hash || '#/');
  } catch {
    // Storage is blocked: the page comes back to the home screen.
  }
}

/** Removes the note: a sign-in that did not leave the page, or a sign-out (R3.1-6). */
export function forgetRoute(storage: () => Storage | null = () => window.localStorage): void {
  try {
    storage()?.removeItem(RETURN_KEY);
  } catch {
    // Storage is blocked: nothing was noted.
  }
}

/** The parts of window the return reads and changes. */
export interface ReturnWindow {
  readonly location: { readonly href: string; readonly hash: string };
  readonly history: { replaceState(data: unknown, unused: string, url?: string | URL | null): void; readonly state: unknown };
}

/**
 * On a page opened by a sign-in's return (a `code` or `token_hash` in the query and no hash), puts the noted route in
 * the address (keeping the query for the sign-in to finish) and forgets it. Returns the hash opened, or null.
 */
export function openReturnRoute(win: ReturnWindow = window, storage: () => Storage | null = () => window.localStorage): string | null {
  let url: URL;
  try {
    url = new URL(win.location.href);
  } catch {
    return null;
  }
  if (url.hash || !(url.searchParams.has('code') || url.searchParams.has('token_hash'))) return null;
  let hash: string | null = null;
  try {
    const s = storage();
    hash = s?.getItem(RETURN_KEY) ?? null;
    s?.removeItem(RETURN_KEY);
  } catch {
    return null;
  }
  if (!hash || !hash.startsWith('#') || parseRoute(hash).name === 'notfound') return null;
  win.history.replaceState(win.history.state, '', `${url.pathname}${url.search}${hash}`);
  return hash;
}
