/**
 * The draft kept in the browser (AC-29): the layer text, the tiling (as the
 * canonical brick text) with its settings, and the proposed name, so a reload
 * brings the work back.
 *
 * - Work that never was saved to an account is the signed-out draft, one for
 *   the browser, whoever is signed in.
 * - A model that came from an account (opened or saved, milestone 5) is kept
 *   under that person's id and given back only while that id is signed in.
 *   So a failed session refresh, which reports nobody, hides it without
 *   deleting it, and the same person's next sign-in brings it back. Drafts of
 *   at most 3 person ids are kept; the one used longest ago goes first.
 * - A draft over 500,000 characters is not stored (and the one it would have
 *   replaced is removed, so a reload never brings back older work unsaid).
 * - Every use of storage is wrapped: with storage blocked the page works and
 *   says "Your work is not kept in this browser."
 *
 * The reader checks the shape of what it reads; the page checks the bricks
 * against the layer text (AC-61's checks, `readBrickText`) before using them.
 */
import { LIMITS, type Limits } from '../core/limits';

export interface Draft {
  /** The layer text of the model. */
  readonly text: string;
  /** The canonical brick text of its tiling, or null with no tiling. */
  readonly bricks: string | null;
  /** The tiling's settings (seed, effort, engine version; milestone 4 fills them). */
  readonly settings: Readonly<Record<string, string | number>>;
  /** The proposed name (a sample's, a file's, or "Model"). */
  readonly name: string;
  /** How the model was made: `sample`, `vox`, `picture` or `drawn`. */
  readonly source: string;
  /** The sample it is, while it is that sample unchanged. */
  readonly sampleId: string | null;
  /** The saved row it was opened from or saved as, kept only in a person's draft (milestone 5), so Save after a reload updates that row. */
  readonly row?: string | null;
}

export type SaveResult = 'saved' | 'cleared' | 'too-large' | 'blocked';

export const DRAFT_KEY = 'brick-by-constraint.draft';
export const PEOPLE_KEY = 'brick-by-constraint.draft-people';
export const MAX_PEOPLE = 3;

const personKey = (id: string) => `${DRAFT_KEY}.${id}`;

interface Stored extends Draft {
  readonly v: 1;
  /** When it was written (ms), so the newer of two drafts is the one given back. */
  readonly at: number;
}

function isDraft(x: unknown): x is Stored {
  if (typeof x !== 'object' || x === null) return false;
  const d = x as Record<string, unknown>;
  return (
    d.v === 1 &&
    typeof d.text === 'string' &&
    (d.bricks === null || typeof d.bricks === 'string') &&
    typeof d.settings === 'object' &&
    d.settings !== null &&
    !Array.isArray(d.settings) &&
    typeof d.name === 'string' &&
    typeof d.source === 'string' &&
    (d.sampleId === null || typeof d.sampleId === 'string') &&
    (d.row === undefined || d.row === null || typeof d.row === 'string') &&
    typeof d.at === 'number'
  );
}

export class DraftStore {
  constructor(
    /** The storage, or a function that throws when it is blocked. */
    private readonly storage: () => Storage | null = () => window.localStorage,
    private readonly now: () => number = () => Date.now(),
    private readonly limits: Limits = LIMITS,
  ) {}

  private store(): Storage | null {
    try {
      return this.storage();
    } catch {
      return null;
    }
  }

  /** True when the browser keeps nothing (blocked or absent storage). */
  blocked(): boolean {
    const s = this.store();
    if (!s) return true;
    try {
      s.setItem(`${DRAFT_KEY}.probe`, '1');
      s.removeItem(`${DRAFT_KEY}.probe`);
      return false;
    } catch {
      return true;
    }
  }

  private people(s: Storage): string[] {
    try {
      const v = JSON.parse(s.getItem(PEOPLE_KEY) ?? '[]') as unknown;
      return Array.isArray(v) ? v.filter((p): p is string => typeof p === 'string') : [];
    } catch {
      return [];
    }
  }

  private read(s: Storage, key: string): Stored | null {
    try {
      const raw = s.getItem(key);
      if (raw === null || raw.length > this.limits.maxDraftChars) return null;
      const v = JSON.parse(raw) as unknown;
      return isDraft(v) ? v : null;
    } catch {
      return null;
    }
  }

  /**
   * Keeps the draft: under `owner` (a person's id) for a model from that
   * person's account, else as the signed-out draft. `null` removes it.
   */
  save(draft: Draft | null, owner: string | null): SaveResult {
    const s = this.store();
    if (!s) return 'blocked';
    const key = owner ? personKey(owner) : DRAFT_KEY;
    try {
      if (draft === null) {
        s.removeItem(key);
        if (owner) s.setItem(PEOPLE_KEY, JSON.stringify(this.people(s).filter((p) => p !== owner)));
        return 'cleared';
      }
      // The signed-out draft never names a saved row: a row belongs to a person (AC-58).
      const text = JSON.stringify({ v: 1, ...draft, row: owner ? (draft.row ?? null) : null, at: this.now() } satisfies Stored);
      if (text.length > this.limits.maxDraftChars) {
        s.removeItem(key);
        return 'too-large';
      }
      s.setItem(key, text);
      if (owner) {
        const people = [...this.people(s).filter((p) => p !== owner), owner];
        while (people.length > MAX_PEOPLE) s.removeItem(personKey(people.shift() as string));
        s.setItem(PEOPLE_KEY, JSON.stringify(people));
      }
      return 'saved';
    } catch {
      return 'blocked';
    }
  }

  /**
   * The draft to give back while `person` is signed in (null: nobody): that
   * person's own draft or the signed-out draft, the newer of the two. Another
   * person's draft is never given back.
   */
  load(person: string | null): { draft: Draft; owner: string | null } | null {
    const s = this.store();
    if (!s) return null;
    const open = this.read(s, DRAFT_KEY);
    const own = person ? this.read(s, personKey(person)) : null;
    const pick = own && (!open || own.at >= open.at) ? { d: own, owner: person } : open ? { d: open, owner: null } : null;
    if (!pick) return null;
    const { text, bricks, settings, name, source, sampleId } = pick.d;
    const row = pick.owner && typeof pick.d.row === 'string' ? pick.d.row : null;
    return { draft: { text, bricks, settings, name, source, sampleId, row }, owner: pick.owner };
  }
}
