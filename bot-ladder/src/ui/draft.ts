/**
 * The editor's kept draft (AC-15): the text, and the saved bot it belongs to when one is open, in browser storage,
 * so a reload brings it back. Every read and write is wrapped: a blocked or full store leaves a working page with the
 * starter bot. AC-38 keeps a "save after sign-in" mark here too, for the sign-in that leaves the page (Google).
 */
export const DRAFT_KEY = 'bot-ladder.draft';
export const PENDING_SAVE_KEY = 'bot-ladder.saveAfterSignIn';

export interface Draft {
  source: string;
  /** The saved bot the text belongs to, or null for a new one. */
  bot: { id: string; name: string } | null;
  /** The bot name typed for a first save. */
  name: string;
  /** Who it belongs to: the signed-in person's id, or null for text typed signed out (AC-38). */
  owner: string | null;
}

export type KeyStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function defaultStore(): KeyStore | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function readDraft(store: KeyStore | null): Draft | null {
  try {
    const raw = store?.getItem(DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<Draft>;
    if (typeof d.source !== 'string') return null;
    const bot = d.bot && typeof d.bot.id === 'string' && typeof d.bot.name === 'string' ? { id: d.bot.id, name: d.bot.name } : null;
    return { source: d.source, bot, name: typeof d.name === 'string' ? d.name : '', owner: typeof d.owner === 'string' ? d.owner : null };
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

export function markPendingSave(store: KeyStore | null, on: boolean): void {
  try {
    if (on) store?.setItem(PENDING_SAVE_KEY, '1');
    else store?.removeItem(PENDING_SAVE_KEY);
  } catch {
    // As above.
  }
}

export function pendingSave(store: KeyStore | null): boolean {
  try {
    return store?.getItem(PENDING_SAVE_KEY) === '1';
  } catch {
    return false;
  }
}
