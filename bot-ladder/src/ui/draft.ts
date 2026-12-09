/**
 * The editor's kept draft (AC-15): the text, and the saved bot it belongs to when one is open, in browser storage,
 * so a reload brings it back. Every read and write is wrapped: a blocked or full store leaves a working page with the
 * starter bot. AC-38 keeps a "save after sign-in" mark here too, for the sign-in that leaves the page (Google).
 */
export const DRAFT_KEY = 'bot-ladder.draft';
export const PENDING_SAVE_KEY = 'bot-ladder.saveAfterSignIn';
/** A signed-in person's draft set aside when the page reports nobody (a sign-out, or a session that could not be refreshed). */
export const ASIDE_KEY = 'bot-ladder.draftAside';
/** How long a "save after sign-in" mark holds: long enough for Google's redirect or an emailed code (R2.1-8 (1)). */
export const PENDING_SAVE_MS = 30 * 60 * 1000;

export interface Draft {
  source: string;
  /** The saved bot the text belongs to, or null for a new one. */
  bot: { id: string; name: string } | null;
  /** The bot name typed for a first save. */
  name: string;
  /** Who it belongs to: the signed-in person's id, or null for text typed signed out (AC-38). */
  owner: string | null;
  /** The hash of the text last opened or saved, so a reload still knows what is unsaved (R2.2-3); null when not known. */
  loaded?: string | null;
  /**
   * Set aside only: the person has been offered this text (a question they cancelled, or the line under the editor),
   * so later reports show the line again and ask nothing (R2.F1-1, R2.F1-4 (2)).
   */
  offered?: boolean;
}

export type KeyStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function defaultStore(): KeyStore | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function parseDraft(raw: string | null | undefined): Draft | null {
  if (!raw) return null;
  const d = JSON.parse(raw) as Partial<Draft>;
  if (typeof d.source !== 'string') return null;
  const bot = d.bot && typeof d.bot.id === 'string' && typeof d.bot.name === 'string' ? { id: d.bot.id, name: d.bot.name } : null;
  const out: Draft = { source: d.source, bot, name: typeof d.name === 'string' ? d.name : '', owner: typeof d.owner === 'string' ? d.owner : null, loaded: typeof d.loaded === 'string' ? d.loaded : null };
  if (d.offered === true) out.offered = true;
  return out;
}

export function readDraft(store: KeyStore | null): Draft | null {
  try {
    return parseDraft(store?.getItem(DRAFT_KEY));
  } catch {
    return null;
  }
}

export function writeDraft(store: KeyStore | null, d: Draft): void {
  try {
    store?.setItem(DRAFT_KEY, JSON.stringify(d));
  } catch {
    // A full or blocked store: the draft is not kept, and the page goes on.
  }
}

export function clearDraft(store: KeyStore | null): void {
  try {
    store?.removeItem(DRAFT_KEY);
  } catch {
    // As above.
  }
}

/** The draft set aside for its owner (R2.1-2), or null. */
export function readAside(store: KeyStore | null): (Draft & { owner: string }) | null {
  try {
    const d = parseDraft(store?.getItem(ASIDE_KEY));
    return d && d.owner !== null ? { ...d, owner: d.owner } : null;
  } catch {
    return null;
  }
}

/** Keeps a signed-in person's draft aside, in place of any other (only one person's is kept). */
export function setAside(store: KeyStore | null, d: Draft & { owner: string }): void {
  try {
    store?.setItem(ASIDE_KEY, JSON.stringify(d));
  } catch {
    // As above.
  }
}

/** Records that the set-aside text has been offered to its owner (Draft.offered). */
export function markOffered(store: KeyStore | null): void {
  const aside = readAside(store);
  if (aside && !aside.offered) setAside(store, { ...aside, offered: true });
}

export function clearAside(store: KeyStore | null): void {
  try {
    store?.removeItem(ASIDE_KEY);
  } catch {
    // As above.
  }
}

/**
 * Marks (with the time, and the hash of the text Save was pressed for) or clears the "save after sign-in" of AC-38.
 * With the hash, only a tab that still holds that text saves it at the sign-in (RM2.R6-1, R2.F1-3).
 */
export function markPendingSave(store: KeyStore | null, on: boolean, now: number = Date.now(), sha: string | null = null): void {
  try {
    if (on) store?.setItem(PENDING_SAVE_KEY, sha ? `${now} ${sha}` : String(now));
    else store?.removeItem(PENDING_SAVE_KEY);
  } catch {
    // As above.
  }
}

/**
 * This tab's Save press (R6b.2-1): the time of the mark this tab wrote, in the tab's own sessionStorage, which keeps
 * it over a reload and the round trip to Google's sign-in; the emailed link's new tab has none. Only while the shared
 * mark still carries that time does this tab's typing move it, so after another tab's later Save it does not.
 */
export const SAVE_PRESS_KEY = 'bot-ladder.savePressedHere';

/** The time part of the save-after-sign-in mark, as written, or null when there is none. */
export function pendingSaveTime(store: KeyStore | null): string | null {
  try {
    const time = (store?.getItem(PENDING_SAVE_KEY) ?? '').split(' ')[0];
    return time === '' ? null : time;
  } catch {
    return null;
  }
}

/** A store in memory, for a page given no tab storage: the press then lasts as long as the page (as before R6b.2-1). */
export function memoryStore(): KeyStore {
  const map = new Map<string, string>();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

/** The text changed after Save was pressed signed out: the mark follows it, keeping its time (RM2.R6-1). */
export function retargetPendingSave(store: KeyStore | null, sha: string): void {
  try {
    const mark = store?.getItem(PENDING_SAVE_KEY);
    if (!mark) return;
    store?.setItem(PENDING_SAVE_KEY, `${mark.split(' ')[0]} ${sha}`);
  } catch {
    // As above.
  }
}

/**
 * True when a save was asked for signed out in the last PENDING_SAVE_MS (an older mark, or one in another form, is
 * not), and, when `sha` is given and the mark names a text, for that text.
 */
export function pendingSave(store: KeyStore | null, now: number = Date.now(), sha: string | null = null): boolean {
  try {
    const [time, markSha] = (store?.getItem(PENDING_SAVE_KEY) ?? '').split(' ');
    const at = time === '' ? Number.NaN : Number(time);
    if (sha && markSha && markSha !== sha) return false;
    return Number.isFinite(at) && at <= now && now - at < PENDING_SAVE_MS;
  } catch {
    return false;
  }
}
