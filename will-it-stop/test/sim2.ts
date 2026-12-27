/**
 * The second simulator of SPEC AC-4, written apart from src/core/interpret.ts: jars are a record by name, a turn is
 * computed by matching on the words, and nothing is shared with the referee but the program's JSON shape.
 */
import { BIG, LIMIT_TURNS } from '../src/core/interpret';
import type { Program } from '../src/core/program';
import { invariantHolds, type Invariant } from '../src/core/referee';

export type Jars = Record<string, bigint>;

const NAMES = ['red', 'blue', 'gold'];

export function startJars(p: Program): Jars {
  const out: Jars = {};
  p.start.forEach((v, i) => (out[NAMES[i]] = BigInt(v)));
  return out;
}

function fits(c: Program['stop'], j: Jars): boolean {
  const v = j[c.jar];
  if (c.op === 'even' || c.op === 'odd') return (v & 1n) === (c.op === 'odd' ? 1n : 0n);
  const k = BigInt(c.k);
  return c.op === 'eq' ? v === k : c.op === 'ge' ? !(v < k) : v < k;
}

export const stopped = (p: Program, j: Jars): boolean => fits(p.stop, j);

/** One turn; the stop rule is the caller's. Returns the new jars and the index of the line that ran. */
export function turn(p: Program, j: Jars): { jars: Jars; line: number } {
  let line = 0;
  while (line < p.lines.length && !fits(p.lines[line].if, j)) line++;
  const acts = line < p.lines.length ? p.lines[line].do : p.otherwise;
  const out: Jars = { ...j };
  for (const a of acts) {
    if (a.op === 'pour') {
      out[a.to] = j[a.to] + j[a.from];
      out[a.from] = 0n;
    } else if (a.op === 'add') out[a.jar] = j[a.jar] + BigInt(a.k);
    else if (a.op === 'take') out[a.jar] = j[a.jar] - BigInt(a.k) < 0n ? 0n : j[a.jar] - BigInt(a.k);
    else if (a.op === 'double') out[a.jar] = j[a.jar] + j[a.jar];
    else if (a.op === 'triple') out[a.jar] = j[a.jar] + j[a.jar] + j[a.jar] + 1n;
    else out[a.jar] = j[a.jar] >> 1n;
  }
  return { jars: out, line };
}

export const values = (p: Program, j: Jars): bigint[] => NAMES.slice(0, p.start.length).map((n) => j[n]);

/** The simulator's run: the positions after each turn, up to the limit, the stop or a jar past 10^30. */
export function simulate(p: Program): { positions: bigint[][]; stoppedAt: number | null } {
  let jars = startJars(p);
  const positions = [values(p, jars)];
  for (let t = 0; t < LIMIT_TURNS; t++) {
    if (stopped(p, jars)) return { positions, stoppedAt: t };
    if (positions[t].some((v) => v > BIG)) break;
    jars = turn(p, jars).jars;
    positions.push(values(p, jars));
  }
  return { positions, stoppedAt: stopped(p, jars) ? positions.length - 1 : null };
}

/** The invariant checked "the way verify checks its box", on each jar 0 to 400, 80 or 48 (by jar count). */
export function holdsOnLargeBox(p: Program, inv: Invariant): boolean {
  const top = [0, 400, 80, 48][p.start.length];
  const pos = p.start.map(() => 0);
  for (;;) {
    if (invariantHolds(inv, pos)) {
      const jars = startJars({ ...p, start: pos });
      if (stopped(p, jars)) return false;
      if (!invariantHolds(inv, values(p, turn(p, jars).jars).map(Number))) return false;
    }
    let i = 0;
    while (i < pos.length && pos[i] === top) pos[i++] = 0;
    if (i === pos.length) return true;
    pos[i]++;
  }
}
