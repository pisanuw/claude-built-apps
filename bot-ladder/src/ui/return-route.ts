/**
 * The page a person signed in from, kept across Google's round trip (R2.1-8 (2)). Sign-in with Google leaves the page
 * and comes back to the address without its hash (auth.ts defaultRedirect: the origin and the path), so a reader of a
 * shared link (`#/version/<id>`) or a ladder page came back to Home. The hash is kept in this tab's sessionStorage
 * just before leaving and put back once, when the page starts again.
 */
export const RETURN_KEY = 'bot-ladder.returnRoute';

interface TabStore {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

const isRoute = (h: string) => /^#\/[A-Za-z0-9/_-]{1,200}$/.test(h);

/** Called right before the page leaves for Google. */
export function rememberRoute(store: TabStore | null, hash: string): void {
  try {
    if (store && isRoute(hash)) store.setItem(RETURN_KEY, hash);
  } catch {
    // Storage refused: the person comes back to Home, as before.
  }
}

/** Called when the page starts: the kept route, if there is one and the address has none, goes back in place. */
export function restoreRoute(store: TabStore | null, loc: { hash: string; pathname: string; search: string }, replace: (url: string) => void): void {
  let kept: string | null = null;
  try {
    kept = store?.getItem(RETURN_KEY) ?? null;
    store?.removeItem(RETURN_KEY);
  } catch {
    return;
  }
  if (kept && isRoute(kept) && !loc.hash) replace(`${loc.pathname}${loc.search}${kept}`);
}
