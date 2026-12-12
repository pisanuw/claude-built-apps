/**
 * What survives Google's round trip (AC-55; Bot Ladder's src/ui/return-route.ts is the pattern). Sign-in with
 * Google leaves the page and comes back to the origin without the hash, with `?code=` for the sign-in library. Just
 * before leaving, from the Save prompt's button and from the top bar's alike, the page keeps the route and, when
 * Save was pressed signed out, the waiting save, each with the time, in this tab's sessionStorage. When the page
 * starts again they are put back once, if they are less than 10 minutes old.
 *
 * The draft (AC-29) carries the model, its tiling, its settings and its name across the reload; the waiting save
 * is only the mark that Save was pressed.
 */
export const RETURN_KEY = 'brick-by-constraint.returnRoute';
export const WAITING_KEY = 'brick-by-constraint.waitingSave';
/** How long a kept route or waiting save waits for the return. */
export const RETURN_MS = 10 * 60 * 1000;

export interface TabStore {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

/** A route the page knows the shape of: `#/` and a path of letters, digits, `/`, `_` and `-`. */
export const isRoute = (h: string): boolean => /^#\/[A-Za-z0-9/_-]{0,200}$/.test(h);

const fresh = (at: number, now: number): boolean => Number.isFinite(at) && at <= now && now - at < RETURN_MS;

/** Keeps the route just before the page leaves for Google; the workspace (`#/` or none) keeps nothing. */
export function rememberRoute(store: TabStore | null, hash: string, now: number = Date.now()): void {
  try {
    if (!store) return;
    if (isRoute(hash) && hash !== '#/') store.setItem(RETURN_KEY, `${now} ${hash}`);
    else store.removeItem(RETURN_KEY);
  } catch {
    // Storage refused: the person comes back to the workspace.
  }
}

/** When the page starts: a kept, fresh route goes back in place when the address has none; it is used once. */
export function restoreRoute(store: TabStore | null, loc: { hash: string; pathname: string; search: string }, replace: (url: string) => void, now: number = Date.now()): void {
  let kept: string | null = null;
  try {
    kept = store?.getItem(RETURN_KEY) ?? null;
    store?.removeItem(RETURN_KEY);
  } catch {
    return;
  }
  const [at, hash] = (kept ?? '').split(' ');
  if (hash && isRoute(hash) && fresh(Number(at), now) && !loc.hash) replace(`${loc.pathname}${loc.search}${hash}`);
}

/** Marks a Save pressed while signed out (AC-55). */
export function markWaitingSave(store: TabStore | null, now: number = Date.now()): void {
  try {
    store?.setItem(WAITING_KEY, String(now));
  } catch {
    // Storage refused: a sign-in in this page still finds the save waiting; a reload does not.
  }
}

/** Clears the waiting save: a sign-out, "Start over", a new model, its age, or the save done. */
export function clearWaitingSave(store: TabStore | null): void {
  try {
    store?.removeItem(WAITING_KEY);
  } catch {
    // Nothing kept.
  }
}

/** When the page starts: the time of a waiting save that is still fresh, taken out of storage (put back once), else null. */
export function takeWaitingSave(store: TabStore | null, now: number = Date.now()): number | null {
  let kept: string | null = null;
  try {
    kept = store?.getItem(WAITING_KEY) ?? null;
    store?.removeItem(WAITING_KEY);
  } catch {
    return null;
  }
  const at = Number(kept);
  return kept !== null && fresh(at, now) ? at : null;
}

/** True while a waiting save marked at `at` may still be done (the first sign-in within 10 minutes). */
export const waitingStillFresh = (at: number | null, now: number = Date.now()): boolean => at !== null && fresh(at, now);
