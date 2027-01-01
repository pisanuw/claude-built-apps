/**
 * The invitation code in this browser (AC-5): an invitation link ends `#invite=<code>`. The page takes the code out
 * of the address bar at once and keeps it in localStorage (so it survives Google's round trip in this tab and an
 * emailed sign-in link opened in a new tab) for at most 1 hour, with the time it was kept. It is cleared on sign-out,
 * after it was used, refused or declined, and when an hour has passed.
 */
export const INVITE_KEY = 'movie-recommender.invite';
export const INVITE_MAX_MS = 60 * 60 * 1000;
/** The longest text read as a code; the database reads at most 100 characters. */
export const MAX_CODE_TEXT = 100;

export interface KeyStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** A typed or linked code, without case, spaces or dashes; null for anything that cannot be one. */
export function normalizeCode(text: string | null | undefined): string | null {
  if (typeof text !== 'string' || text.length > MAX_CODE_TEXT) return null;
  const c = text.replace(/[\s-]/g, '').toLowerCase();
  return /^[0-9a-f]{24}$/.test(c) ? c : null;
}

/** The code in a hash of the form `#invite=<code>`, or null. `undefined` when the hash is no invitation at all. */
export function codeFromHash(hash: string): string | null | undefined {
  const m = /^#invite=(.*)$/.exec(hash);
  if (!m) return undefined;
  let raw = m[1];
  try {
    raw = decodeURIComponent(raw);
  } catch {
    return null;
  }
  return normalizeCode(raw);
}

export function keepCode(store: KeyStore | null, code: string, now: number): void {
  try {
    store?.setItem(INVITE_KEY, JSON.stringify({ code, at: now }));
  } catch {
    // a blocked store (like a missing one) keeps nothing; the page itself holds the code (App.setPerson) until it is
    // reloaded, someone signs out, or another person signs in
  }
}

/** The kept code if it is younger than an hour; an older or unreadable one is removed. */
export function keptCode(store: KeyStore | null, now: number): string | null {
  let raw: string | null = null;
  try {
    raw = store?.getItem(INVITE_KEY) ?? null;
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { code?: unknown; at?: unknown };
    const code = typeof v.code === 'string' ? normalizeCode(v.code) : null;
    if (code && typeof v.at === 'number' && now - v.at >= 0 && now - v.at < INVITE_MAX_MS) return code;
  } catch {
    // fall through: remove it
  }
  forgetCode(store);
  return null;
}

export function forgetCode(store: KeyStore | null): void {
  try {
    store?.removeItem(INVITE_KEY);
  } catch {
    // nothing kept
  }
}

/** The link the starter sends: this site's page, with the code after `#invite=`. */
export function inviteLink(origin: string, pathname: string, code: string): string {
  return `${origin}${pathname}#invite=${code}`;
}
