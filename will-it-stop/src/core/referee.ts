/**
 * The referee (SPEC section 2, "The referee"): deterministic code that gives a verdict with a certificate the
 * player can check. In order: run up to 10,000 turns (stopping early when a jar passes 10^30); stop rule met is
 * `stops`, a position seen before is `circle`; otherwise search for an invariant in a fixed order and verify it on
 * a finite box; for a verified invariant, look for jar weights whose total rises every turn (`grows`), else
 * `trapped`; with no verified invariant, `unknown`.
 */
import { BIG, LIMIT_TURNS, holdsBig, holdsSmall, actionsOf, startOf, step, stepSmall, type Position } from './interpret';
import { JARS, jarIndex, type Jar, type Program } from './program';

export type Clause = { kind: 'atLeast'; jar: Jar; n: number } | { kind: 'mod'; jars: Jar[]; m: number; rems: number[] };
export type Invariant = Clause[];

export type Verdict =
  | { kind: 'stops'; turns: number; highest: bigint }
  | { kind: 'circle'; first: number; second: number }
  | { kind: 'grows'; invariant: Invariant; weights: number[]; lastTurn: number; passedAt: number | null }
  | { kind: 'trapped'; invariant: Invariant; lastTurn: number; passedAt: number | null }
  | { kind: 'unknown'; lastTurn: number; passedAt: number | null };

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
const lcm = (a: number, b: number): number => (a / gcd(a, b)) * b;

/** M of SPEC section 2, step 3: the least common multiple of the invariant's moduli, 2 when it has none. */
export function modulusOf(inv: Invariant): number {
  const ms = inv.flatMap((c) => (c.kind === 'mod' ? [c.m] : []));
  return ms.length ? ms.reduce(lcm) : 2;
}

export function clauseHolds(c: Clause, pos: readonly number[]): boolean {
  if (c.kind === 'atLeast') return pos[jarIndex(c.jar)] >= c.n;
  let sum = 0;
  for (const j of c.jars) sum += pos[jarIndex(j)];
  return c.rems.includes(sum % c.m);
}

export function clauseHoldsBig(c: Clause, pos: readonly bigint[]): boolean {
  if (c.kind === 'atLeast') return pos[jarIndex(c.jar)] >= BigInt(c.n);
  let sum = 0n;
  for (const j of c.jars) sum += pos[jarIndex(j)];
  return c.rems.includes(Number(sum % BigInt(c.m)));
}

export const invariantHolds = (inv: Invariant, pos: readonly number[]): boolean => inv.every((c) => clauseHolds(c, pos));

type Test = (pos: readonly number[]) => boolean;

/** A clause as a fast test for the box loops (the same answer as `clauseHolds`). */
function compileClause(c: Clause): Test {
  if (c.kind === 'atLeast') {
    const j = jarIndex(c.jar);
    const n = c.n;
    return (pos) => pos[j] >= n;
  }
  const table = new Uint8Array(c.m);
  for (const r of c.rems) table[r] = 1;
  const m = c.m;
  const js = c.jars.map(jarIndex);
  if (js.length === 1) {
    const j = js[0];
    return (pos) => table[pos[j] % m] === 1;
  }
  const [a, b] = js;
  return (pos) => table[(pos[a] + pos[b]) % m] === 1;
}

function compileInvariant(inv: Invariant): Test {
  const tests = inv.map(compileClause);
  if (tests.length === 1) return tests[0];
  const [x, y] = tests;
  return (pos) => x(pos) && y(pos);
}

export const invariantHoldsBig = (inv: Invariant, pos: readonly bigint[]): boolean => inv.every((c) => clauseHoldsBig(c, pos));

/** Why `inv` is not an invariant of the referee's forms for a program of `jars` jars, or null. */
export function invariantProblem(inv: Invariant, jars: number): string | null {
  if (!Array.isArray(inv) || inv.length < 1 || inv.length > 2) return 'one or two clauses';
  const ok = (j: Jar) => JARS.indexOf(j) >= 0 && JARS.indexOf(j) < jars;
  for (const c of inv) {
    if (c.kind === 'atLeast') {
      if (!ok(c.jar) || !Number.isInteger(c.n) || c.n < 1 || c.n > 10) return '"at least n" takes n from 1 to 10';
    } else if (c.kind === 'mod') {
      if (!Number.isInteger(c.m) || c.m < 2 || c.m > 6) return 'm is from 2 to 6';
      if (c.jars.length < 1 || c.jars.length > 2 || !c.jars.every(ok) || new Set(c.jars).size !== c.jars.length) return 'one or two different jars';
      const rems = new Set(c.rems);
      if (rems.size !== c.rems.length || rems.size === 0 || rems.size >= c.m || c.rems.some((r) => !Number.isInteger(r) || r < 0 || r >= c.m))
        return 'the remainders are a set, not empty and not all';
    } else return 'no such clause';
  }
  if (inv.length === 2 && modulusOf(inv) > 12) return 'the moduli of two clauses have a least common multiple of at most 12';
  return null;
}

/**
 * The box of SPEC section 2, step 3, with each position's successor and whether the stop rule holds there, made
 * once per program and M.
 */
interface Box {
  positions: number[][];
  next: number[][];
  lines: number[];
  stops: boolean[];
}

class BoxCache {
  private boxes = new Map<number, Box>();
  constructor(private p: Program) {}

  get(M: number): Box {
    let box = this.boxes.get(M);
    if (box) return box;
    const top = 10 + 2 * M;
    const jars = this.p.start.length;
    const positions: number[][] = [];
    const walk = (prefix: number[]) => {
      if (prefix.length === jars) {
        positions.push(prefix);
        return;
      }
      for (let v = 0; v <= top; v++) walk([...prefix, v]);
    };
    walk([]);
    const next: number[][] = [];
    const lines: number[] = [];
    const stops: boolean[] = [];
    for (const pos of positions) {
      const s = stepSmall(this.p, pos);
      next.push(s.next);
      lines.push(s.line);
      stops.push(holdsSmall(this.p.stop, pos));
    }
    box = { positions, next, lines, stops };
    this.boxes.set(M, box);
    return box;
  }

  /** The indices of the box positions that satisfy `inv`. */
  satisfying(inv: Invariant): { box: Box; at: number[] } {
    const box = this.get(modulusOf(inv));
    const at: number[] = [];
    const holds = compileInvariant(inv);
    for (let i = 0; i < box.positions.length; i++) if (holds(box.positions[i])) at.push(i);
    return { box, at };
  }
}

const caches = new WeakMap<Program, BoxCache>();
const cacheFor = (p: Program): BoxCache => {
  let c = caches.get(p);
  if (!c) caches.set(p, (c = new BoxCache(p)));
  return c;
};

/**
 * SPEC section 2, step 3: `inv` is verified when it is of the referee's forms, holds at the start, and for every
 * position of the box that satisfies it the stop rule is false and the position after one turn satisfies it.
 */
export function verify(p: Program, inv: Invariant): boolean {
  if (invariantProblem(inv, p.start.length)) return false;
  if (!invariantHolds(inv, p.start)) return false;
  const box = cacheFor(p).get(modulusOf(inv));
  const holds = compileInvariant(inv);
  const { positions, next, stops } = box;
  for (let i = 0; i < positions.length; i++) {
    if (!holds(positions[i])) continue;
    if (stops[i] || !holds(next[i])) return false;
  }
  return true;
}

/** Weight vectors of 1 to 4 per jar, by smallest sum, then in lexicographic order with red's weight first. */
export function weightOrder(jars: number): number[][] {
  const all: number[][] = [];
  const walk = (prefix: number[]) => {
    if (prefix.length === jars) all.push(prefix);
    else for (let w = 1; w <= 4; w++) walk([...prefix, w]);
  };
  walk([]);
  const sum = (w: number[]) => w.reduce((s, v) => s + v, 0);
  const lex = (a: number[], b: number[]) => {
    const i = a.findIndex((v, k) => v !== b[k]);
    return i < 0 ? 0 : a[i] - b[i];
  };
  return all.sort((a, b) => sum(a) - sum(b) || lex(a, b));
}

/** True when, from every box position that satisfies `inv`, weights `w` show growth (SPEC section 2, step 5). */
export function growsWith(p: Program, inv: Invariant, w: number[], within = cacheFor(p).satisfying(inv)): boolean {
  const { box, at } = within;
  for (const i of at) {
    for (const a of actionsOf(p, box.lines[i])) {
      if (a.op === 'halve') return false;
      if (a.op === 'pour' && w[jarIndex(a.to)] < w[jarIndex(a.from)]) return false;
    }
    const pos = box.positions[i];
    const next = box.next[i];
    let delta = 0;
    for (let j = 0; j < pos.length; j++) delta += (next[j] - pos[j]) * w[j];
    if (delta <= 0) return false;
  }
  return true;
}

/** The first weights in `weightOrder` that show growth for a verified `inv`, or null. */
export function findWeights(p: Program, inv: Invariant): number[] | null {
  const within = cacheFor(p).satisfying(inv);
  for (const w of weightOrder(p.start.length)) if (growsWith(p, inv, w, within)) return w;
  return null;
}

/** The candidate clauses of SPEC section 2, step 4, from the positions of the run. */
export function candidateClauses(p: Program, positions: readonly Position[]): Clause[] {
  const jars = p.start.length;
  const out: Clause[] = [];
  for (let j = 0; j < jars; j++) {
    let min = positions[0][j];
    for (const pos of positions) if (pos[j] < min) min = pos[j];
    const top = min > 10n ? 10 : Number(min);
    for (let n = top; n >= 1; n--) out.push({ kind: 'atLeast', jar: JARS[j], n });
  }
  const groups: number[][] = [];
  for (let j = 0; j < jars; j++) groups.push([j]);
  for (let a = 0; a < jars; a++) for (let b = a + 1; b < jars; b++) groups.push([a, b]);
  for (const g of groups) {
    for (let m = 2; m <= 6; m++) {
      const seen = new Set<number>();
      const M = BigInt(m);
      for (const pos of positions) {
        let sum = 0n;
        for (const j of g) sum += pos[j];
        seen.add(Number(sum % M));
        if (seen.size === m) break;
      }
      if (seen.size < m) out.push({ kind: 'mod', jars: g.map((j) => JARS[j]), m, rems: [...seen].sort((x, y) => x - y) });
    }
  }
  return out;
}

/** Every candidate invariant in the order they are tried: single clauses, then all pairs (lcm of moduli <= 12). */
export function candidateInvariants(clauses: readonly Clause[]): Invariant[] {
  const out: Invariant[] = clauses.map((c) => [c]);
  for (let i = 0; i < clauses.length; i++)
    for (let j = i + 1; j < clauses.length; j++) {
      const inv = [clauses[i], clauses[j]];
      if (modulusOf(inv) <= 12) out.push(inv);
    }
  return out;
}

const key = (pos: readonly bigint[]) => pos.join(',');

/** The referee's verdict on `p` (SPEC section 2, "How it decides"). */
export function judge(p: Program): Verdict {
  const positions: Position[] = [startOf(p)];
  const seen = new Map<string, number>([[key(positions[0]), 0]]);
  let highest = positions[0].reduce((a, b) => (b > a ? b : a), 0n);
  let passedAt: number | null = null;
  let t = 0;
  for (; ; t++) {
    const pos = positions[t];
    if (holdsBig(p.stop, pos)) return { kind: 'stops', turns: t, highest };
    if (pos.some((v) => v > BIG)) {
      passedAt = t;
      break;
    }
    if (t >= LIMIT_TURNS) break;
    const { next } = step(p, pos);
    for (const v of next) if (v > highest) highest = v;
    const k = key(next);
    const before = seen.get(k);
    if (before !== undefined) {
      // The position after turn t + 1 equals the one after turn `before`; it did not meet the stop rule then.
      return { kind: 'circle', first: before, second: t + 1 };
    }
    seen.set(k, t + 1);
    positions.push(next);
  }
  try {
    for (const inv of candidateInvariants(candidateClauses(p, positions))) {
      if (!verify(p, inv)) continue;
      const weights = findWeights(p, inv);
      return weights ? { kind: 'grows', invariant: inv, weights, lastTurn: t, passedAt } : { kind: 'trapped', invariant: inv, lastTurn: t, passedAt };
    }
    return { kind: 'unknown', lastTurn: t, passedAt };
  } finally {
    // The boxes can hold a few hundred thousand small arrays; a verdict is made once per program.
    caches.delete(p);
  }
}

/** Whether a verdict means the program never stops. */
export const neverStops = (v: Verdict): boolean => v.kind === 'circle' || v.kind === 'grows' || v.kind === 'trapped';
