/**
 * The tab's unsaved deck (AC-57): kept in `sessionStorage` under `share-a-deck.draft`, so a reload in the same tab
 * brings it back and closing the tab removes it. Where the storage throws (blocked, full, or a private mode that
 * refuses it), the draft lives in page memory only, and `memoryOnly` is true so the editor can say so.
 */
import { DRAFT_KEY, draftJson, readDraft, type Draft } from '../core/deck';

/** Who made the tab's draft (AC-62): a person's id, kept beside the draft and removed with it. */
export const DRAFT_BY_KEY = 'share-a-deck.draft-by';
/** The Save or Share asked for before signing in (AC-61), kept in the tab until it is done or dropped. */
export const PENDING_KEY = 'share-a-deck.pending';
export type Pending = 'save' | 'share';

export interface DraftStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export class DraftStore {
  private value: Draft | null;
  private memory = false;
  private by: string | null = null;
  private wants: Pending | null = null;

  /** `whoNow` names the person signed in now, so a draft made while signed in is that person's. */
  constructor(
    private readonly storage: () => DraftStorage | null,
    private readonly whoNow: () => string | null = () => null,
  ) {
    let s: DraftStorage | null = null;
    try {
      s = storage();
      if (!s) this.memory = true;
      else s.getItem(DRAFT_KEY);
    } catch {
      this.memory = true;
    }
    this.value = this.memory ? null : readDraft(() => s);
    if (!this.memory) {
      try {
        this.by = s!.getItem(DRAFT_BY_KEY) || null;
        const p = s!.getItem(PENDING_KEY);
        this.wants = p === 'save' || p === 'share' ? p : null;
      } catch {
        // read as none
      }
    }
  }

  /** The person who made the draft, or null for one made while signed out (kept for whoever signs in). */
  owner(): string | null {
    return this.get() ? this.by : null;
  }

  /** Marks the draft as this person's (a signed-out draft taken by the person who signs in). */
  setOwner(id: string | null): void {
    this.by = id;
    this.write(DRAFT_BY_KEY, id);
  }

  /** The action asked for before signing in, or null. */
  pending(): Pending | null {
    return this.get() ? this.wants : null;
  }

  setPending(p: Pending | null): void {
    this.wants = p;
    this.write(PENDING_KEY, p);
  }

  private write(key: string, v: string | null): void {
    if (this.memory) return;
    try {
      const s = this.storage()!;
      if (v === null) s.removeItem(key);
      else s.setItem(key, v);
    } catch {
      // the page's copy is the one that counts from here
    }
  }

  /** True when the draft is kept in this page only (the storage threw, or there is none). */
  get memoryOnly(): boolean {
    return this.memory;
  }

  /** The draft: read from the tab's storage each time (the storage is the one copy), or the page's in memory mode. */
  get(): Draft | null {
    if (this.memory) return this.value;
    return readDraft(() => this.storage());
  }

  set(d: Draft): void {
    if (this.by === null) this.setOwner(this.whoNow());
    this.value = d;
    if (!this.memory) {
      try {
        this.storage()!.setItem(DRAFT_KEY, draftJson(d));
      } catch {
        // From now on the page holds it; an older copy must not come back at the next load.
        this.memory = true;
        try {
          this.storage()?.removeItem(DRAFT_KEY);
        } catch {
          // nothing more to do
        }
      }
    }
  }

  /** Drops the draft with its maker and its pending action. */
  clear(): void {
    this.setOwner(null);
    this.setPending(null);
    this.value = null;
    if (!this.memory) {
      try {
        this.storage()!.removeItem(DRAFT_KEY);
      } catch {
        this.memory = true;
      }
    }
  }
}

/** "Make my own copy" pressed while signed out (AC-68): the shared deck's code, kept in the tab until the sign-in. */
export const PENDING_COPY_KEY = 'share-a-deck.pending-copy';
const COPY_CODE = /^[23456789abcdefghjkmnpqrstuvwxyz]{12}$/;

export class PendingCopy {
  private memory: string | null = null;

  constructor(private readonly storage: () => DraftStorage | null) {}

  /** The code waiting for a sign-in, or null. */
  get(): string | null {
    let v = this.memory;
    try {
      const s = this.storage();
      if (s) v = s.getItem(PENDING_COPY_KEY) ?? this.memory;
    } catch {
      // the page's copy
    }
    return v && COPY_CODE.test(v) ? v : null;
  }

  set(code: string | null): void {
    this.memory = code;
    try {
      const s = this.storage();
      if (!s) return;
      if (code === null) s.removeItem(PENDING_COPY_KEY);
      else s.setItem(PENDING_COPY_KEY, code);
    } catch {
      // kept in page memory only
    }
  }
}
