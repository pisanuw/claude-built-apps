// Saved progress (AC-26, AC-27, AC-28): each hole's network, each hole's best
// network and the hole last played, kept in localStorage under one key
// (SPEC.md, section 5). No DOM here: the store reads any Storage-like object.
import { HOLES, MAX_COMPARATORS } from './course';
import { sorts, type Comparator, type Network } from './network';

export const STORAGE_KEY = 'sng.progress.v1';

/**
 * A stored value longer than this is unreadable and is not parsed. The
 * largest real value (seven holes, each with a network and a best of 40
 * comparators) is under 1,400 characters.
 */
export const MAX_STORED_LENGTH = 8192;

export interface HoleProgress {
  readonly network: Network;
  /** The fewest-stroke network that sorted this hole, or null. */
  readonly best: Network | null;
}

export interface Progress {
  /** The hole last played (1 to 7), or null. */
  readonly last: number | null;
  /**
   * An opaque id given to the stored value when it is first written into an
   * empty store (a first save, or the first save after a Reset). A tab that
   * finds another epoch than the one it knew learns that progress was reset
   * in another tab since (R3.1-2). It says nothing about the player.
   */
  readonly epoch?: string | null;
  /** One entry for each hole, hole 1 first. */
  readonly holes: readonly HoleProgress[];
}

export type Loaded =
  | { readonly kind: 'empty' }
  | { readonly kind: 'ok'; readonly progress: Progress }
  | { readonly kind: 'unreadable' };

/** "12 34" (0-based [0,1], [2,3]) is written "1234": each comparator as its two wires, from 1. */
export function encodePairs(network: Network): string {
  return network.map(([a, b]) => `${a + 1}${b + 1}`).join('');
}

/**
 * Reads pairs of wire digits for a hole of `wires` wires. A pair that is not
 * two digits a < b within the hole's wires is dropped (AC-26), as is a last
 * odd character and anything after the 40th comparator (AC-9).
 * Returns the comparators kept and whether any was dropped.
 */
export function decodePairs(text: string, wires: number): { network: Comparator[]; dropped: boolean } {
  const network: Comparator[] = [];
  let dropped = text.length % 2 === 1;
  for (let i = 0; i + 1 < text.length; i += 2) {
    const a = digit(text.charCodeAt(i));
    const b = digit(text.charCodeAt(i + 1));
    if (a < 1 || b > wires || a >= b || network.length >= MAX_COMPARATORS) {
      dropped = true;
      continue;
    }
    network.push([a - 1, b - 1]);
  }
  return { network, dropped };
}

/** 1 to 9 for the digits '1' to '9'; -1 for anything else. */
function digit(code: number): number {
  return code >= 49 && code <= 57 ? code - 48 : -1;
}

/** The stored value: only the holes that hold something. */
export function encodeProgress(p: Progress): string {
  const holes: Record<string, { network: string; best?: string }> = {};
  p.holes.forEach((h, i) => {
    if (h.network.length === 0 && !h.best) return;
    holes[String(i + 1)] = h.best ? { network: encodePairs(h.network), best: encodePairs(h.best) } : { network: encodePairs(h.network) };
  });
  return JSON.stringify(p.epoch ? { version: 1, epoch: p.epoch, last: p.last, holes } : { version: 1, last: p.last, holes });
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Reads a stored value. Null is a first visit. A value too long, not JSON, of
 * another version or with a field of the wrong type is unreadable (AC-27).
 * Within a readable value, a comparator outside its hole's wires is dropped
 * from the hole's network, and a best that does not sort, or that has such a
 * comparator, is dropped whole (AC-26). A hole last played outside 1 to 7 is
 * forgotten.
 */
export function decodeProgress(text: string | null): Loaded {
  if (text === null) return { kind: 'empty' };
  if (text.length > MAX_STORED_LENGTH) return { kind: 'unreadable' };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { kind: 'unreadable' };
  }
  if (!isRecord(raw) || raw.version !== 1) return { kind: 'unreadable' };
  const { last, holes, epoch } = raw;
  if (last !== undefined && last !== null && typeof last !== 'number') return { kind: 'unreadable' };
  if (epoch !== undefined && epoch !== null && typeof epoch !== 'string') return { kind: 'unreadable' };
  if (holes !== undefined && !isRecord(holes)) return { kind: 'unreadable' };
  const out: HoleProgress[] = [];
  for (const hole of HOLES) {
    const entry = holes?.[String(hole.number)];
    if (entry === undefined) {
      out.push({ network: [], best: null });
      continue;
    }
    if (!isRecord(entry)) return { kind: 'unreadable' };
    const { network, best } = entry;
    if ((network !== undefined && typeof network !== 'string') || (best !== undefined && best !== null && typeof best !== 'string')) {
      return { kind: 'unreadable' };
    }
    const net = decodePairs(network ?? '', hole.wires).network;
    let kept: Network | null = null;
    if (typeof best === 'string') {
      const b = decodePairs(best, hole.wires);
      if (!b.dropped && b.network.length > 0 && sorts(b.network, hole.wires)) kept = b.network;
    }
    out.push({ network: net, best: kept });
  }
  const lastHole = typeof last === 'number' && Number.isInteger(last) && last >= 1 && last <= HOLES.length ? last : null;
  const progress: Progress = typeof epoch === 'string' ? { last: lastHole, holes: out, epoch } : { last: lastHole, holes: out };
  return { kind: 'ok', progress };
}

/** The part of the Web Storage API the store uses. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Reads and writes the progress. Any access that throws (storage blocked, or
 * full) is caught: the game plays on, and `failing` says so until an access
 * works again (AC-27).
 */
export class ProgressStore {
  /** The last access to storage threw. */
  failing = false;

  /** `storage` is called at each access: reading `window.localStorage` itself can throw. */
  constructor(private readonly storage: () => StorageLike) {}

  load(): Loaded {
    return decodeProgress(this.read());
  }

  /** The stored text as it is, or null when there is none or the store throws. */
  read(): string | null {
    return this.attempt(() => this.storage().getItem(STORAGE_KEY));
  }

  /** Writes the progress; returns the text written, or null when the store threw. */
  save(p: Progress): string | null {
    const text = encodeProgress(p);
    return this.attempt(() => (this.storage().setItem(STORAGE_KEY, text), text));
  }

  /** "Reset": removes the stored value. */
  remove(): boolean {
    return this.attempt(() => (this.storage().removeItem(STORAGE_KEY), true)) ?? false;
  }

  private attempt<T>(f: () => T): T | null {
    try {
      const r = f();
      this.failing = false;
      return r;
    } catch {
      this.failing = true;
      return null;
    }
  }
}
