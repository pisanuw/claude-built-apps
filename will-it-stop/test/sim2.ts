/**
 * The second simulator of SPEC AC-4, written apart from src/core/interpret.ts: jars are a record by name, a turn is
 * computed by matching on the words, and nothing is shared with the referee but the program's JSON shape.
 */
import type { Program } from '../src/core/program';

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
