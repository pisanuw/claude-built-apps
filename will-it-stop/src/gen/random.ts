/** A seeded generator of valid programs: AC-4's cross-check (test/referee-check.test.ts) and AC-23's bank generator. */
import { JARS, type Action, type Condition, type Jar, type Program } from '../core/program';

/** mulberry32: a small seeded generator of numbers in [0, 1). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(r: () => number, list: readonly T[]): T => list[Math.floor(r() * list.length)];
const int = (r: () => number, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));

export function randomCondition(r: () => number, jars: Jar[]): Condition {
  const jar = pick(r, jars);
  const op = pick(r, ['eq', 'ge', 'lt', 'even', 'odd'] as const);
  if (op === 'eq') return { jar, op, k: int(r, 0, 9) };
  if (op === 'ge' || op === 'lt') return { jar, op, k: int(r, 1, 9) };
  return { jar, op };
}

function randomAction(r: () => number, jars: Jar[], free: Set<Jar>): Action | null {
  const avail = jars.filter((j) => free.has(j));
  if (avail.length === 0) return null;
  const ops = avail.length >= 2 ? (['add', 'take', 'double', 'triple', 'halve', 'pour'] as const) : (['add', 'take', 'double', 'triple', 'halve'] as const);
  const op = pick(r, ops);
  if (op === 'pour') {
    const from = pick(r, avail);
    const to = pick(r, avail.filter((j) => j !== from));
    free.delete(from);
    free.delete(to);
    return { op, from, to };
  }
  const jar = pick(r, avail);
  free.delete(jar);
  if (op === 'add' || op === 'take') return { op, jar, k: int(r, 1, 9) };
  return { op, jar };
}

export function randomActions(r: () => number, jars: Jar[]): Action[] {
  const free = new Set(jars);
  const out = [randomAction(r, jars, free)!];
  if (r() < 0.5) {
    const second = randomAction(r, jars, free);
    if (second) out.push(second);
  }
  return out;
}

export interface GenOptions {
  jars?: number;
  maxIfs?: number;
  maxStart?: number;
}

export function randomProgram(r: () => number, o: GenOptions = {}): Program {
  const n = o.jars ?? int(r, 1, 3);
  const jars = JARS.slice(0, n) as Jar[];
  const maxStart = o.maxStart ?? 99;
  // Small starts are more interesting; about half the jars start under 10.
  const start = jars.map(() => (r() < 0.5 ? int(r, 0, Math.min(9, maxStart)) : int(r, 0, maxStart)));
  const ifs = int(r, 0, o.maxIfs ?? 3);
  return {
    start,
    stop: randomCondition(r, jars),
    lines: Array.from({ length: ifs }, () => ({ if: randomCondition(r, jars), do: randomActions(r, jars) })),
    otherwise: randomActions(r, jars),
  };
}
