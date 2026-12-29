/**
 * The hint search (SPEC.md section 5.5; AC-31 to AC-33): a port of `search` in spec/research/goeritz.py, greedy
 * best-first, which test/fixtures/hints.json pins position for position (the diagrams looked at and the length of the
 * way found, as hints.py measured them).
 *
 * Best-first: fewest crossings first, then fewest moves, ties first in first out; only positions of at most `cap`
 * crossings; positions told apart by the canonical key; the search stops once it has looked at more than `limit`
 * positions. As in the reference, a position reached again by a shorter way is queued again and an entry already
 * bettered is still expanded when it comes out.
 */
import { apply, key, moves, size, type Diagram, type Move } from './engine';

/** The hint search's limit: at most 60,000 positions (section 5.5). */
export const LIMIT = 60_000;
/** The hint search never goes above max(HINT_CAP, the crossings now) (section 5.5). */
export const HINT_CAP = 12;

/** The canonical key as a string, for maps (one character a byte). */
export function keyString(d: Diagram): string {
  return String.fromCharCode.apply(null, key(d) as unknown as number[]);
}

interface Entry {
  n: number;
  g: number;
  tick: number;
  diagram: Diagram;
  key: string;
}

const before = (a: Entry, b: Entry) => a.n - b.n || a.g - b.g || a.tick - b.tick;

/** A binary heap ordered as Python's heapq orders `((n, g), tick, ...)`. */
class Heap {
  private items: Entry[] = [];
  get length(): number {
    return this.items.length;
  }
  push(e: Entry): void {
    const a = this.items;
    a.push(e);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (before(a[i], a[p]) >= 0) break;
      [a[i], a[p]] = [a[p], a[i]];
      i = p;
    }
  }
  pop(): Entry {
    const a = this.items;
    const top = a[0];
    const last = a.pop() as Entry;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && before(a[l], a[m]) < 0) m = l;
        if (r < a.length && before(a[r], a[m]) < 0) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]];
        i = m;
      }
    }
    return top;
  }
}

export interface Found {
  /** The keys of the positions after each move of the way found, or null when none was found within the limit. */
  keys: string[] | null;
  /** How many positions were looked at (distinct keys), as the reference counts them. */
  seen: number;
}

/** goeritz.py `search(start, cap, plane=True, greedy=True, limit)`. */
export function search(start: Diagram, cap: number, limit: number = LIMIT): Found {
  const k0 = keyString(start);
  const parent = new Map<string, string | null>([[k0, null]]);
  const depth = new Map<string, number>([[k0, 0]]);
  let tick = 0;
  const queue = new Heap();
  queue.push({ n: 0, g: 0, tick: tick++, diagram: start, key: k0 });
  while (queue.length) {
    const { diagram: d, key: k } = queue.pop();
    if (!d.theta.length) {
      const keys: string[] = [];
      let at: string | null = k;
      while (parent.get(at as string) !== null) {
        keys.push(at as string);
        at = parent.get(at as string) as string;
      }
      return { keys: keys.reverse(), seen: depth.size };
    }
    const g0 = depth.get(k) as number;
    for (const move of moves(d, cap)) {
      const res = move.result;
      const rk = keyString(res);
      const old = depth.get(rk);
      if (old === undefined || old > g0 + 1) {
        const g = g0 + 1;
        depth.set(rk, g);
        parent.set(rk, k);
        queue.push({ n: size(res), g, tick: tick++, diagram: res, key: rk });
      }
    }
    if (depth.size > limit) break;
  }
  return { keys: null, seen: depth.size };
}

/**
 * The moves of a way, as tokens for the diagram given: each step is the move whose result has the next key (the
 * search keeps one diagram a key, so its moves may be numbered for another drawing of the same position).
 */
export function tokensAlong(from: Diagram, keys: readonly string[], cap: number): string[] {
  const out: string[] = [];
  let d = from;
  for (const want of keys) {
    const move = moves(d, cap).find((m: Move) => keyString(m.result) === want);
    /* c8 ignore next */
    if (!move) throw new Error('the way found does not follow from this position');
    out.push(move.token);
    d = move.result;
  }
  return out;
}

export interface Hint {
  /** How many moves to go back first (0: from the position now). */
  back: number;
  /** The way from there to the circle, as tokens; null when no way was found from any earlier position either. */
  way: string[] | null;
}

/**
 * A hint for a line of play (its positions from the start): a way from the last position; when none is found within
 * the limit, a way from the newest earlier position that has one, and how far back that is (AC-33). Positions already
 * searched in vain (the same key) are not searched again.
 */
export function hintFor(line: readonly Diagram[], limit: number = LIMIT): Hint {
  const failed = new Set<string>();
  for (let i = line.length - 1; i >= 0; i--) {
    const d = line[i];
    const k = keyString(d);
    if (failed.has(k)) continue;
    const cap = Math.max(HINT_CAP, size(d));
    const found = search(d, cap, limit);
    if (found.keys) return { back: line.length - 1 - i, way: tokensAlong(d, found.keys, cap) };
    failed.add(k);
  }
  return { back: line.length - 1, way: null };
}

/** The positions of a line of tokens from a start, or null when a token cannot be played. */
export function lineOf(start: Diagram, tokens: readonly string[]): Diagram[] | null {
  const out = [start];
  let d = start;
  for (const t of tokens) {
    const r = apply(d, t);
    if (!r.ok) return null;
    d = r.diagram;
    out.push(d);
  }
  return out;
}
