/**
 * The Reidemeister engine, in the plane: a port of spec/research/engine.py (SPEC.md section 5.1 to 5.3), which
 * test/fixtures/engine.json pins move for move. Where SPEC.md's text and engine.py differ, engine.py wins.
 *
 * A diagram with n >= 1 crossings is `theta` (4n dart numbers) and `outer` (one dart of the unbounded region).
 * Crossing c has darts 4c .. 4c+3, slots 0 to 3 counterclockwise; slots 0 and 2 are the under strand, 1 and 3 the
 * over strand. theta[d] is the dart at the other end of d's strand piece. The region left of d is the cycle
 * d, cw(theta[d]), ... The plain circle is { theta: [], outer: null }.
 */

export interface Diagram {
  readonly theta: readonly number[];
  readonly outer: number | null;
}

export type Kind = 'R1-' | 'R2-' | 'R3' | 'R1+' | 'R2+';

export interface Move {
  readonly kind: Kind;
  /** R1-, R2-: the region's smallest dart; R3: the triangle's darts; R1+: the strand's smaller end; R2+: [x, y]. */
  readonly where: number | readonly number[];
  /** R1+: the variant 0 to 3; R2+: 0 to 3 (x over 0, under 1, plus 2 when the half next to y stays outside). */
  readonly variant: number;
  readonly token: string;
  readonly result: Diagram;
}

export const TRIVIAL: Diagram = Object.freeze({ theta: Object.freeze([]) as readonly number[], outer: null });

/** The most crossings a position may have (SPEC.md section 5.2). */
export const CAP = 14;

const mod4 = (x: number) => ((x % 4) + 4) % 4;
/** The dart straight across the crossing. */
export const opp = (d: number) => d - mod4(d) + mod4(mod4(d) + 2);
export const cw = (d: number) => d - mod4(d) + mod4(mod4(d) - 1);
export const ccw = (d: number) => d - mod4(d) + mod4(mod4(d) + 1);

export const size = (d: Diagram) => d.theta.length / 4;

export function faceOf(theta: readonly number[], d: number): number[] {
  const out = [d];
  let x = cw(theta[d]);
  while (x !== d) {
    out.push(x);
    x = cw(theta[x]);
  }
  return out;
}

/** Every region, each starting at its smallest dart, in the order of their smallest darts. */
export function faces(theta: readonly number[]): number[][] {
  const seen = new Uint8Array(theta.length);
  const out: number[][] = [];
  for (let d = 0; d < theta.length; d++) {
    if (seen[d]) continue;
    const f = faceOf(theta, d);
    for (const x of f) seen[x] = 1;
    out.push(f);
  }
  return out;
}

const freeze = (theta: number[], outer: number | null): Diagram => Object.freeze({ theta: Object.freeze(theta), outer });

/** Throws when the diagram is not a planar one-strand knot diagram (engine.py `check`). */
export function check(d: Diagram): void {
  const { theta, outer } = d;
  if (theta.length === 0) {
    if (outer !== null) throw new Error('the circle has no outer dart');
    return;
  }
  const n = theta.length / 4;
  if (!Number.isInteger(n)) throw new Error('theta is not 4n long');
  for (let x = 0; x < theta.length; x++) {
    const y = theta[x];
    if (!Number.isInteger(y) || y < 0 || y >= theta.length || y === x || theta[y] !== x) throw new Error('theta is not a pairing');
  }
  if (outer === null || !Number.isInteger(outer) || outer < 0 || outer >= theta.length) throw new Error('outer is not a dart');
  if (faces(theta).length !== n + 2) throw new Error('not a planar map');
  let x = 0;
  let steps = 0;
  do {
    x = opp(theta[x]);
    steps++;
  } while (x !== 0 && steps <= 2 * n);
  if (steps !== 2 * n) throw new Error('not a knot');
}

// ------------------------------------------------------------------------------------------------- removal moves

/** Deletes the crossings in `gone`, joining each strand straight through, and keeps the outer region (`_delete`). */
export function deleteCrossings(d: Diagram, gone: ReadonlySet<number>): Diagram {
  const { theta } = d;
  const outer = d.outer as number;
  const n = theta.length / 4;
  const keep: number[] = [];
  for (let c = 0; c < n; c++) if (!gone.has(c)) keep.push(c);
  if (keep.length === 0) return TRIVIAL;
  const index = new Map<number, number>();
  keep.forEach((c, i) => index.set(c, i));
  const ren = (x: number) => 4 * (index.get(Math.floor(x / 4)) as number) + mod4(x);
  const isGone = (x: number) => gone.has(Math.floor(x / 4));
  const next: number[] = new Array(4 * keep.length);
  for (const c of keep) {
    for (let s = 0; s < 4; s++) {
      const x = 4 * c + s;
      let y = theta[x];
      while (isGone(y)) y = theta[opp(y)];
      next[ren(x)] = ren(y);
    }
  }
  // In the plane the deleted region is never the outer one, so the outer region only grows, and a corner of it at
  // a crossing that stays is still a corner of it.
  const around = faceOf(theta, outer);
  for (const x of around) if (!isGone(x)) return freeze(next, ren(x));
  // No corner stays: follow a strand piece of it back to a crossing that does.
  for (const x0 of around) {
    let x = x0;
    let guard = 0;
    while (isGone(x) && guard <= 4 * n) {
      x = theta[opp(x)];
      guard++;
    }
    if (!isGone(x)) return freeze(next, ren(x));
  }
  /* c8 ignore next */
  throw new Error('no crossing of the outer region stays');
}

const crossingsOf = (f: readonly number[]) => new Set(f.map((x) => Math.floor(x / 4)));

function outerSet(d: Diagram): Set<number> {
  return new Set(d.theta.length ? faceOf(d.theta, d.outer as number) : []);
}

// ------------------------------------------------------------------------------------------------- tokens

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';
export function base36(n: number): string {
  return n < 36 ? DIGITS[n] : base36(Math.floor(n / 36)) + DIGITS[n % 36];
}

// ------------------------------------------------------------------------------------------------- moves

export function removals(d: Diagram, outerFace = outerSet(d)): Move[] {
  const { theta } = d;
  const out: Move[] = [];
  if (!theta.length) return out;
  for (const f of faces(theta)) {
    if (outerFace.has(f[0])) continue;
    if (f.length === 1) {
      out.push({ kind: 'R1-', where: f[0], variant: 0, token: 'u' + base36(f[0]), result: deleteCrossings(d, crossingsOf(f)) });
    } else if (f.length === 2 && Math.floor(f[0] / 4) !== Math.floor(f[1] / 4)) {
      const x = f[0];
      if (x % 2 === theta[x] % 2) {
        out.push({ kind: 'R2-', where: x, variant: 0, token: 'p' + base36(x), result: deleteCrossings(d, crossingsOf(f)) });
      }
    }
  }
  return out;
}

/** The regions where a slide (R3) is legal. */
export function triangles(d: Diagram, outerFace = outerSet(d)): number[][] {
  const { theta } = d;
  if (!theta.length) return [];
  return faces(theta).filter(
    (f) =>
      f.length === 3 &&
      !outerFace.has(f[0]) &&
      crossingsOf(f).size === 3 &&
      // cyclic (no strand is on top at both ends) is not a slide
      !f.every((x) => x % 2 !== theta[x] % 2),
  );
}

export function r3(d: Diagram, f: readonly number[]): Diagram {
  const { theta } = d;
  const outer = d.outer as number;
  const move = new Map<number, number>();
  const inner = new Set<number>();
  for (const p of f) {
    const q = theta[p];
    inner.add(p);
    inner.add(q);
    move.set(opp(p), q);
    move.set(opp(q), p);
  }
  const next: number[] = new Array(theta.length);
  const join = (a: number, b: number) => {
    next[a] = b;
    next[b] = a;
  };
  const m = (u: number) => move.get(u) ?? u;
  for (let u = 0; u < theta.length; u++) {
    if (inner.has(u)) continue;
    join(m(u), m(theta[u]));
  }
  for (const p of f) join(opp(theta[p]), opp(p));
  let newOuter = outer;
  for (const u of faceOf(theta, outer)) {
    if (!inner.has(u)) {
      newOuter = m(u);
      break;
    }
  }
  return freeze(next, newOuter);
}

/**
 * The four twists (R1+) on the strand piece of `dart`, in variant order: 0 left/under, 1 right/under, 2 left/over,
 * 3 right/over. "left" is the side of the piece the loop goes on, walking from `dart`; "under" says the strand,
 * walking from `dart`, first passes under. The new crossing is number n.
 */
export function kinks(d: Diagram, dart: number): Diagram[] {
  const { theta, outer } = d;
  const u = dart;
  const v = theta[dart];
  const n = theta.length / 4;
  const out: Diagram[] = [];
  for (const a of [0, 1]) {
    for (const turn of [1, 3]) {
      const b = (a + turn) % 4;
      const t = [...theta, -1, -1, -1, -1];
      const A = 4 * n + a;
      const B = 4 * n + b;
      const P = opp(A);
      const Q = opp(B);
      t[u] = A;
      t[A] = u;
      t[v] = B;
      t[B] = v;
      t[P] = Q;
      t[Q] = P;
      out.push(freeze(t, outer));
    }
  }
  return out;
}

/**
 * The pushes (R2+) of x's strand piece across y's, x and y different darts of one region. Results in the order of
 * engine.py: x over, then x under; when the region is the outer one, for each the half next to x stays outside,
 * then the half next to y. Returns [variant, result] pairs.
 */
export function pokes(d: Diagram, x: number, y: number): [number, Diagram][] {
  const { theta, outer } = d;
  const f = faceOf(theta, x);
  const n = theta.length / 4;
  const splitOuter = f.includes(outer as number);
  const x2 = theta[x];
  const y2 = theta[y];
  const out: [number, Diagram][] = [];
  for (const top of [0, 1]) {
    const [E, N, W, S] = top === 0 ? [0, 1, 2, 3] : [3, 0, 1, 2];
    const P = 4 * n;
    const Q = 4 * n + 4;
    const t = [...theta, -1, -1, -1, -1, -1, -1, -1, -1];
    const pairs: [number, number][] = [
      [x, P + S],
      [P + N, Q + N],
      [Q + S, x2],
      [y, Q + E],
      [Q + W, P + E],
      [P + W, y2],
    ];
    for (const [a, b] of pairs) {
      t[a] = b;
      t[b] = a;
    }
    Object.freeze(t);
    if (splitOuter) {
      out.push([top, freeze(t, x)]);
      out.push([top + 2, freeze(t, y)]);
    } else {
      out.push([top, freeze(t, outer)]);
    }
  }
  return out;
}

export function increases(d: Diagram, cap: number): Move[] {
  const { theta } = d;
  const out: Move[] = [];
  if (!theta.length) return out;
  const n = theta.length / 4;
  if (n + 1 <= cap) {
    for (let x = 0; x < theta.length; x++) {
      if (x < theta[x]) {
        kinks(d, x).forEach((result, v) => out.push({ kind: 'R1+', where: x, variant: v, token: `t${base36(x)}.${v}`, result }));
      }
    }
  }
  if (n + 2 <= cap) {
    for (const f of faces(theta)) {
      for (let i = 0; i < f.length; i++) {
        for (let j = i + 1; j < f.length; j++) {
          const [x, y] = [f[i], f[j]];
          for (const [v, result] of pokes(d, x, y)) {
            out.push({ kind: 'R2+', where: [x, y], variant: v, token: `k${base36(x)}.${base36(y)}.${v}`, result });
          }
        }
      }
    }
  }
  return out;
}

/** The lit moves: untwist, pull apart and slide (never in the outer region). */
export function litMoves(d: Diagram): Move[] {
  const outerFace = outerSet(d);
  const out = removals(d, outerFace);
  for (const f of triangles(d, outerFace)) {
    out.push({ kind: 'R3', where: f, variant: 0, token: 's' + base36(Math.min(...f)), result: r3(d, f) });
  }
  return out;
}

/** Every move whose result has at most `cap` crossings, in engine.py's order. */
export function moves(d: Diagram, cap: number = CAP): Move[] {
  return [...litMoves(d), ...increases(d, cap)];
}

// ------------------------------------------------------------------------------------------------- replay tokens

export type MoveErrorCode = 'malformed' | 'illegal' | 'too-many';

export class MoveError extends Error {
  constructor(
    readonly code: MoveErrorCode,
    readonly text: string,
  ) {
    super(
      code === 'malformed'
        ? `not a move: ${JSON.stringify(text.slice(0, 40))}`
        : code === 'illegal'
          ? `not a legal move here: ${text}`
          : `${text} would pass ${CAP} crossings`,
    );
    this.name = 'MoveError';
  }
}

const B36 = '[0-9a-z]{1,3}';
export const TOKEN = new RegExp(`^(?:[ups]${B36}|t${B36}\\.[0-3]|k${B36}\\.${B36}\\.[0-3])$`);

export type Applied = { ok: true; move: Move; diagram: Diagram } | { ok: false; error: MoveError };

/** The diagram after one token, or a typed error; the diagram given is never changed. */
export function apply(d: Diagram, text: string, cap: number = CAP): Applied {
  if (typeof text !== 'string' || !TOKEN.test(text)) return { ok: false, error: new MoveError('malformed', String(text)) };
  const kind = text[0];
  const move = kind === 't' ? twistMove(d, text) : kind === 'k' ? pushMove(d, text) : litMoves(d).find((m) => m.token === text);
  if (!move) return { ok: false, error: new MoveError('illegal', text) };
  if (size(move.result) > cap) return { ok: false, error: new MoveError('too-many', text) };
  return { ok: true, move, diagram: move.result };
}

/** The twist a `t` token names, made alone (as increases() would list it), or null. */
function twistMove(d: Diagram, text: string): Move | null {
  const [a, v] = text.slice(1).split('.');
  const x = parseInt(a, 36);
  const { theta } = d;
  if (!theta.length || x >= theta.length || !(x < theta[x]) || base36(x) !== a) return null;
  const variant = Number(v);
  return { kind: 'R1+', where: x, variant, token: text, result: kinks(d, x)[variant] };
}

/** The push a `k` token names, made alone (as increases() would list it), or null. */
function pushMove(d: Diagram, text: string): Move | null {
  const [a, b, v] = text.slice(1).split('.');
  const [x, y] = [parseInt(a, 36), parseInt(b, 36)];
  const { theta } = d;
  if (!theta.length || x >= theta.length || y >= theta.length || base36(x) !== a || base36(y) !== b) return null;
  const f = faces(theta).find((g) => g.includes(x)) as number[];
  // x comes before y going round their region from its smallest dart
  if (!(f.indexOf(y) > f.indexOf(x))) return null;
  const found = pokes(d, x, y).find(([variant]) => variant === Number(v));
  return found ? { kind: 'R2+', where: [x, y], variant: found[0], token: text, result: found[1] } : null;
}

// ------------------------------------------------------------------------------------------------- canonical key

/** Equal exactly when two diagrams agree up to isotopy of the plane (engine.py `key`, plane). */
export function key(d: Diagram): Uint8Array {
  const { theta } = d;
  if (!theta.length) return new Uint8Array(0);
  const n = theta.length / 4;
  const around = faceOf(theta, d.outer as number);
  const isOuter = new Uint8Array(theta.length);
  for (const x of around) isOuter[x] = 1;
  const starts = around.sort((a, b) => a - b);
  // Every start's code has the same length, so the least is found byte by byte: a start is dropped as soon as its
  // code passes the best one so far (the hint search computes this key for every position it looks at).
  let best: Uint8Array | null = null;
  let code: Uint8Array = new Uint8Array(1 + 8 * n);
  const label = new Int32Array(n);
  const entry = new Int32Array(n);
  for (const d0 of starts) {
    label.fill(-1);
    let found = 1;
    entry[0] = d0;
    label[d0 >> 2] = 0;
    let k = 0;
    // 0: equal to best so far; -1: already less than best (or no best yet)
    let order = best === null ? -1 : 0;
    const put = (byte: number): boolean => {
      if (order === 0) {
        const b = (best as Uint8Array)[k];
        if (byte > b) return false;
        if (byte < b) order = -1;
      }
      code[k++] = byte;
      return true;
    };
    let worse = !put(d0 & 1);
    for (let i = 0; i < found && !worse; i++) {
      let x = entry[i];
      for (let s = 0; s < 4; s++) {
        const p = theta[x];
        const c = p >> 2;
        let j = label[c];
        if (j < 0) {
          j = label[c] = found;
          entry[found++] = p;
        }
        if (!put(j * 8 + mod4(p - entry[j]) * 2 + (p % 2 === 0 ? 1 : 0)) || !put(isOuter[x])) {
          worse = true;
          break;
        }
        x = ccw(x);
      }
    }
    if (!worse && order < 0) {
      const last: Uint8Array | null = best;
      best = code;
      code = last ?? new Uint8Array(1 + 8 * n);
    }
  }
  return best as Uint8Array;
}

export function compare(a: Uint8Array, b: Uint8Array): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
}

export const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
export const keyHex = (d: Diagram) => hex(key(d));

// ------------------------------------------------------------------------------------------------- the two puzzles

/** Goeritz's 11-crossing unknot (SPEC.md section 5.1). */
export const START: Diagram = freeze(
  [17, 4, 7, 43, 1, 8, 11, 2, 5, 12, 15, 6, 9, 16, 40, 10, 13, 0, 23, 22, 34, 25, 19, 18, 39, 21, 29, 28, 27, 26, 33, 32, 31, 30, 20, 36, 35, 42, 41, 24, 14, 38, 37, 3],
  3,
);

/** The warm-up (AC-35): the position after the first 13 moves of the 18-move way; 5 lit moves untie it. */
export const WARM_UP: Diagram = freeze([15, 4, 7, 23, 1, 8, 11, 2, 5, 16, 20, 6, 22, 18, 17, 0, 9, 14, 13, 21, 10, 19, 12, 3], 3);

/** One shortest way without going above 12 crossings (SPEC.md section 5.3). */
export const WAY = 'tr.2-sq-sk-pk-sk-so-u13-tm.1-sm-si-pi-sd-pd-s9-p9-ud-p5-u0';

/** The crossings a removal deletes, or none. */
export function removedCrossings(before: Diagram, move: Move): Set<number> {
  if (move.kind !== 'R1-' && move.kind !== 'R2-') return new Set();
  return crossingsOf(faceOf(before.theta, move.where as number));
}
