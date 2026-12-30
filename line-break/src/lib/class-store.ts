/**
 * The class this browser joined (AC-69, AC-70): its code and name, the nickname's two word numbers, the member hash it
 * joined with (SHA-256 of the device id and the class code, kept so that a later new device id does not end the
 * membership), the first answer of each level key made in the class, and the best World 4 result the class recorded.
 *
 * - One class at a time. It is kept in this browser's local storage until "Leave class", until the server says the
 *   member is gone (`not_member`: removed by the instructor, or the class deleted), or until the site's data is
 *   cleared; then only the instructor can remove the member.
 * - It follows the person, as progress and the rule do (AC-50): signed out it is kept under `line-break:class`;
 *   signed in, under `line-break:class:u:<user id>`. At sign-in the signed-out note moves to the person (when they have
 *   none); a change away from a person forgets theirs on this browser (the member stays in the class, and the
 *   instructor can remove them), so nothing of one person's class reaches the next person's screens or answers.
 * - A class answer is pending until the class records it or refuses it for good (S3-2).
 */
import type { Cloud } from './cloud';
import { playerHash } from './device';

export const CLASS_KEY = 'line-break:class';
export const CLASS_PERSON_PREFIX = 'line-break:class:u:';
export const classKey = (userId: string | null): string => (userId ? `${CLASS_PERSON_PREFIX}${userId}` : CLASS_KEY);

/** The member hash (AC-69): SHA-256 of the device id, a colon and the class code, as a player hash is made. */
export const memberHash = (deviceId: string, code: string): string => playerHash(deviceId, code);

export type ClassFirstState = 'pending' | 'recorded' | 'refused';

/** A level's first answer in the class. */
export interface ClassFirst {
  readonly answer: readonly number[];
  readonly moves: number;
  readonly state: ClassFirstState;
  /** Why it was refused: `full`, `limit`, `changed` (409) or `bad` (400). */
  readonly code?: string;
}

/** The best World 4 result the class recorded for a set key (AC-70, as AC-67). */
export interface ClassBest {
  readonly key: string;
  readonly total: number;
  readonly steps: number;
  /** The ten settings as sent (without p.n), and the variant they went as (D-135, D-154). */
  readonly canon?: string;
  readonly variant?: number;
}

export interface ClassNote {
  readonly code: string;
  readonly name: string;
  readonly adjective: number;
  readonly noun: number;
  readonly hash: string;
  readonly levels: Readonly<Record<string, ClassFirst>>;
  readonly best?: ClassBest;
}

const HASH = /^[0-9a-f]{64}$/;
const CODE = /^[23456789abcdefghjkmnpqrstuvwxyz]{8}$/;
const isInt = (x: unknown, lo: number, hi: number): x is number => typeof x === 'number' && Number.isInteger(x) && x >= lo && x <= hi;

function firstOf(x: unknown): ClassFirst | null {
  if (!x || typeof x !== 'object') return null;
  const f = x as Record<string, unknown>;
  if (!Array.isArray(f.answer) || !f.answer.every((n) => isInt(n, 1, 4000)) || !isInt(f.moves, 0, 10_000)) return null;
  if (f.state !== 'pending' && f.state !== 'recorded' && f.state !== 'refused') return null;
  return { answer: f.answer as number[], moves: f.moves, state: f.state, ...(typeof f.code === 'string' ? { code: f.code } : {}) };
}

/** Reads a stored note; anything else (unreadable, another shape) reads as no class. */
export function parseNote(text: string | null): ClassNote | null {
  if (!text) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.code !== 'string' || !CODE.test(r.code) || typeof r.name !== 'string' || !isInt(r.adjective, 0, 63) || !isInt(r.noun, 0, 63)) return null;
  if (typeof r.hash !== 'string' || !HASH.test(r.hash)) return null;
  const levels: Record<string, ClassFirst> = {};
  if (r.levels && typeof r.levels === 'object')
    for (const [k, v] of Object.entries(r.levels as Record<string, unknown>)) {
      const f = firstOf(v);
      if (f) levels[k] = f;
    }
  const b = r.best as Record<string, unknown> | undefined;
  const best =
    b && typeof b.key === 'string' && isInt(b.total, 0, Number.MAX_SAFE_INTEGER) && isInt(b.steps, 0, 1_000_000_000)
      ? { key: b.key, total: b.total, steps: b.steps, ...(typeof b.canon === 'string' && isInt(b.variant, 0, 1023) ? { canon: b.canon, variant: b.variant } : {}) }
      : undefined;
  return { code: r.code, name: r.name.slice(0, 60), adjective: r.adjective, noun: r.noun, hash: r.hash, levels, ...(best ? { best } : {}) };
}

const sameAnswer = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Why this browser last forgot its class: "Leave class", or the server said the member is gone. */
export type Farewell = 'left' | 'gone';

export class ClassKeeper {
  private person: string | null = null;
  private why: Farewell | null = null;
  /** The page's own copy of each write storage refused; null for a refused removal (D-32's pattern, R6.1-5). */
  private memory = new Map<string, string | null>();
  private readonly listeners = new Set<() => void>();

  /**
   * `renew` gives this browser a new device id (the cloud's device). Another person's class note is left only by a
   * session that ended while no page saw it, or by one that could not be read at this load (an expired token whose
   * refresh failed, R6.2-1). So it is removed, with a new id, only when a different person signs in (R6.1-2, D-156,
   * D-162); a first state of nobody removes nothing. A signed-out visitor who joins while such a note exists gets a new
   * id first (`renewBeforeJoin`), so their member hash is not that person's.
   */
  constructor(
    private readonly storage: () => Storage | null,
    cloud: Cloud,
    private readonly renew: () => void = () => undefined,
    /** The user id of a sign-in session kept in this browser that the page could not read (src/lib/stored-session.ts). */
    private readonly storedSignIn: () => string | null = () => null,
  ) {
    cloud.on((e) => {
      if (e === 'person') this.onPerson(cloud.person()?.id ?? null);
    });
    const now = cloud.person()?.id ?? null;
    if (now) this.onPerson(now);
  }

  /**
   * Before a join: when this browser holds another person's class note, the device id is renewed, so the member hash
   * made from it is not that person's (R6.2-1). The note itself stays: if their session comes back, so does their class.
   * A note of the person whose session this browser still keeps, unread at this load, is not another person's: that
   * person is the one at the screen, and their join keeps their own member (R6.3-1).
   */
  renewBeforeJoin(): void {
    const kept = this.person ? null : this.storedSignIn();
    if (this.personKeys().some((k) => k !== classKey(this.person) && (kept === null || k !== classKey(kept)))) this.renew();
  }

  // ---- storage, with the page's own copy while storage cannot be used ---------------------------------------------
  private read(key: string): string | null {
    // A write storage refused is newer than what storage holds (R6.1-5).
    if (this.memory.has(key)) return this.memory.get(key) ?? null;
    try {
      return this.storage()?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  private write(key: string, value: string | null): void {
    this.memory.set(key, value);
    try {
      const s = this.storage();
      if (!s) return;
      if (value === null) s.removeItem(key);
      else s.setItem(key, value);
      this.memory.delete(key);
    } catch {
      // blocked or full: kept for this page
    }
  }

  /** The person keys of class notes in storage and in the page's copy. */
  private personKeys(): string[] {
    const keys = new Set<string>();
    for (const [k, v] of this.memory) if (v !== null && k.startsWith(CLASS_PERSON_PREFIX)) keys.add(k);
    try {
      const s = this.storage();
      if (s) for (let i = 0; i < s.length; i++) {
        const k = s.key(i);
        if (k && k.startsWith(CLASS_PERSON_PREFIX) && !(this.memory.has(k) && this.memory.get(k) === null)) keys.add(k);
      }
    } catch {
      // blocked: the page's copy only
    }
    return [...keys];
  }

  /**
   * Removes every person's class note but `keepId`'s. Such a note is left only when that person's session ended while
   * no page of this browser saw it (revoked, or "Delete my account" on another device): a change of person the page
   * sees removes it. The device id is renewed then, as a sign-out would have (R6.1-2).
   */
  private dropOthers(keepId: string | null): void {
    const stale = this.personKeys().filter((k) => k !== classKey(keepId));
    if (!stale.length) return;
    for (const k of stale) this.write(k, null);
    this.renew();
  }

  private noteOf(userId: string | null): ClassNote | null {
    return parseNote(this.read(classKey(userId)));
  }

  private keep(userId: string | null, note: ClassNote | null): void {
    this.write(classKey(userId), note ? JSON.stringify(note) : null);
  }

  on(f: () => void): () => void {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }

  /** Tells the listeners the note changed (also called for another tab's change, by the app's storage listener). */
  changed(): void {
    for (const f of [...this.listeners]) f();
  }

  /** Whether a storage key is the note of the person shown now. */
  isKey(key: string | null): boolean {
    return key === null || key === classKey(this.person);
  }

  // ---- the class ----------------------------------------------------------------------------------------------------
  /** The class this browser joined, for the person shown now, or null. */
  current(): ClassNote | null {
    return this.noteOf(this.person);
  }

  /** Keeps a class just joined (replacing none: the page asks a member of another class to leave it first). */
  join(note: Omit<ClassNote, 'levels' | 'best'>): void {
    this.why = null;
    this.keep(this.person, { ...note, levels: {} });
    this.changed();
  }

  /** Forgets the class on this browser: after "Leave class" (`left`), or when the server says the member is gone. */
  forget(code: string, why: Farewell = 'gone'): void {
    const note = this.current();
    if (!note || note.code !== code) return;
    this.why = why;
    this.keep(this.person, null);
    this.changed();
  }

  /** Why the class was last forgotten on this page, until another is joined or the person changes. */
  farewell(): Farewell | null {
    return this.current() ? null : this.why;
  }

  /** The level key's first answer in the class, or null. */
  first(levelKey: string): ClassFirst | null {
    return this.current()?.levels[levelKey] ?? null;
  }

  /** Notes the first answer of a level key in the class, pending; a later setting changes nothing. */
  setFirst(code: string, levelKey: string, answer: readonly number[], moves: number): void {
    const note = this.current();
    if (!note || note.code !== code || note.levels[levelKey]) return;
    this.keep(this.person, { ...note, levels: { ...note.levels, [levelKey]: { answer: [...answer], moves, state: 'pending' } } });
  }

  /** What the class said about a first answer: changes only the one stored with the same answer and moves. */
  markFirst(code: string, levelKey: string, first: ClassFirst, state: ClassFirstState, why?: string): void {
    const note = this.current();
    const stored = note?.levels[levelKey];
    if (!note || note.code !== code || !stored || stored.state !== 'pending' || stored.moves !== first.moves || !sameAnswer(stored.answer, first.answer)) return;
    this.keep(this.person, { ...note, levels: { ...note.levels, [levelKey]: { answer: stored.answer, moves: stored.moves, state, ...(why ? { code: why } : {}) } } });
  }

  /** The best World 4 result the class recorded for this set key, or null. */
  best(setKey: string): ClassBest | null {
    const b = this.current()?.best;
    return b && b.key === setKey ? b : null;
  }

  setBest(code: string, best: ClassBest): void {
    const note = this.current();
    if (!note || note.code !== code) return;
    this.keep(this.person, { ...note, best });
  }

  // ---- the person --------------------------------------------------------------------------------------------------
  private onPerson(next: string | null): void {
    const prev = this.person;
    if (prev === next) return;
    // The person before's class is forgotten on this browser: none of it reaches the next person (AC-50).
    if (prev) this.keep(prev, null);
    this.person = next;
    this.why = null;
    if (next && !prev) {
      this.dropOthers(next);
      // From nobody to a person: the signed-out note moves to the person when they keep none. When they keep one, it
      // stays where it is, the signed-out visitor's, shown again when nobody is signed in, where "Leave class" ends
      // it; it is not dropped, which would leave its member with no way back but the instructor (R6.1-2 (b)).
      const anon = this.noteOf(null);
      if (anon && !this.noteOf(next)) {
        this.keep(next, anon);
        this.keep(null, null);
      }
    }
    this.changed();
  }
}
