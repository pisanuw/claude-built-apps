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
  private memory = new Map<string, string>();
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly storage: () => Storage | null,
    cloud: Cloud,
  ) {
    cloud.on((e) => {
      if (e === 'person') this.onPerson(cloud.person()?.id ?? null);
    });
    const now = cloud.person()?.id ?? null;
    if (now) this.onPerson(now);
  }

  // ---- storage, with the page's own copy while storage cannot be used ---------------------------------------------
  private read(key: string): string | null {
    try {
      const s = this.storage();
      if (s) {
        const v = s.getItem(key);
        if (v !== null || !this.memory.has(key)) return v;
      }
    } catch {
      // blocked: the page's copy
    }
    return this.memory.get(key) ?? null;
  }

  private write(key: string, value: string | null): void {
    if (value === null) this.memory.delete(key);
    else this.memory.set(key, value);
    try {
      const s = this.storage();
      if (!s) return;
      if (value === null) s.removeItem(key);
      else {
        s.setItem(key, value);
        this.memory.delete(key);
      }
    } catch {
      // blocked or full: kept for this page
    }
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
      // From nobody to a person: the signed-out note moves to the person, unless they already keep one.
      const anon = this.noteOf(null);
      this.keep(null, null);
      if (anon && !this.noteOf(next)) this.keep(next, anon);
    }
    this.changed();
  }
}
