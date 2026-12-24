/**
 * The tab's unsaved deck (AC-57): kept in `sessionStorage` under `share-a-deck.draft`, so a reload in the same tab
 * brings it back and closing the tab removes it. Where the storage throws (blocked, full, or a private mode that
 * refuses it), the draft lives in page memory only, and `memoryOnly` is true so the editor can say so.
 */
import { DRAFT_KEY, draftJson, readDraft, type Draft } from '../core/deck';

export interface DraftStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export class DraftStore {
  private value: Draft | null;
  private memory = false;

  constructor(private readonly storage: () => DraftStorage | null) {
    let s: DraftStorage | null = null;
    try {
      s = storage();
      if (!s) this.memory = true;
      else s.getItem(DRAFT_KEY);
    } catch {
      this.memory = true;
    }
    this.value = this.memory ? null : readDraft(() => s);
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

  clear(): void {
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
