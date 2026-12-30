/**
 * The run shown when a sign-in leaves the page (AC-32, S2-3): `sessionStorage` `two-losing-games.last`, the pattern
 * and seed as `<pattern>/<seed>`. It is written only when a sign-in takes the tab away (Google's round trip, or an
 * emailed link opened in this tab while a code was asked for here), read once when the page comes back from a
 * sign-in, and removed as soon as it is read, and on every change of person, so it never outlives the sign-in it
 * served. A link opened in a new tab finds nothing (sessionStorage belongs to one tab) and shows the home screen.
 */
export const LAST_KEY = 'two-losing-games.last';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface LastRun {
  pattern: string;
  seed: number;
}

/** Keeps the run shown; a browser that keeps nothing keeps nothing. */
export function keepLast(store: Store | null, run: LastRun | null): void {
  if (!store || !run) return;
  try {
    store.setItem(LAST_KEY, `${run.pattern}/${run.seed}`);
  } catch {
    /* not kept */
  }
}

/** Reads the kept run and removes it; anything that is not a pattern and a seed from 1 to 999999 is dropped. */
export function takeLast(store: Store | null): LastRun | null {
  if (!store) return null;
  let text: string | null = null;
  try {
    text = store.getItem(LAST_KEY);
    store.removeItem(LAST_KEY);
  } catch {
    return null;
  }
  const m = /^([AB]{1,20})\/([1-9]\d{0,5})$/.exec(text ?? '');
  return m ? { pattern: m[1], seed: Number(m[2]) } : null;
}

/** Removes the kept run (a change of person). */
export function forgetLast(store: Store | null): void {
  try {
    store?.removeItem(LAST_KEY);
  } catch {
    /* nothing to forget */
  }
}

/** True when the address is a sign-in coming back: Google's `?code=` (PKCE) or an emailed link's `?token_hash=`. */
export function isSignInReturn(search: string): boolean {
  const q = new URLSearchParams(search);
  return q.has('code') || q.has('token_hash');
}
