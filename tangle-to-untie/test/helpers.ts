/** Seeded positions for the tests: a small PRNG and the two walks of the reference (goeritz.py, draw.py). */
import fs from 'node:fs';
import { CAP, moves, START, TRIVIAL, type Diagram, type Move } from '../src/engine/engine';

/** mulberry32: a seeded generator of numbers in [0, 1). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const pick = <T>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];

export interface Step {
  before: Diagram;
  move: Move;
}

/** goeritz.py's walk: a kind of move at random, then one of that kind; the circle starts again. */
export function walk(count: number, seed: number, cap = CAP): Step[] {
  const r = rng(seed);
  let d: Diagram = START;
  const out: Step[] = [];
  while (out.length < count) {
    const options = moves(d, cap);
    const kinds = [...new Set(options.map((m) => m.kind))].sort();
    const kind = pick(r, kinds);
    const move = pick(
      r,
      options.filter((m) => m.kind === kind),
    );
    out.push({ before: d, move });
    d = move.result.theta.length ? move.result : START;
  }
  return out;
}

/** draw.py's `heavy`: a player who mostly adds crossings, the hardest positions to draw. */
export function heavy(count: number, seed: number, cap = CAP, share = 0.7): Diagram[] {
  const r = rng(seed);
  let d: Diagram = START;
  const out: Diagram[] = [];
  while (out.length < count) {
    const options = moves(d, cap);
    const adds = options.filter((m) => m.kind === 'R1+' || m.kind === 'R2+');
    const rest = options.filter((m) => m.kind !== 'R1+' && m.kind !== 'R2+');
    d = pick(r, adds.length && (r() < share || !rest.length) ? adds : rest).result;
    if (d === TRIVIAL || !d.theta.length) d = START;
    out.push(d);
  }
  return out;
}

export interface EngineFixture {
  made: string;
  engine_sha256: string;
  cap: number;
  way: string;
  example: string;
  positions: { name: string; theta: number[]; outer: number; moves: [string, string][] }[];
}

export interface DrawFixture {
  spiral: string;
  drawings: {
    name: string;
    theta: number[];
    outer: number;
    points: [number, number][];
    chains: Record<string, number[]>;
    rects: Record<string, [number, number, number, number]>;
  }[];
}

export const readJson = <T>(file: string): T => JSON.parse(fs.readFileSync(file, 'utf8')) as T;
