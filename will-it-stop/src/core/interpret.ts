/**
 * The interpreter (SPEC section 2): one turn checks the stop rule first; if it does not hold, the first line whose
 * condition holds does its actions. Positions are BigInt arrays, because doubling passes 2^53 in 53 turns; the
 * referee's box check uses the small-number twin `stepSmall`, which a test compares with `step`.
 */
import { jarIndex, type Action, type Condition, type Program } from './program';

export type Position = bigint[];

export function holdsBig(c: Condition, pos: readonly bigint[]): boolean {
  const v = pos[jarIndex(c.jar)];
  switch (c.op) {
    case 'eq':
      return v === BigInt(c.k);
    case 'ge':
      return v >= BigInt(c.k);
    case 'lt':
      return v < BigInt(c.k);
    case 'even':
      return v % 2n === 0n;
    case 'odd':
      return v % 2n === 1n;
  }
}

export function holdsSmall(c: Condition, pos: readonly number[]): boolean {
  const v = pos[jarIndex(c.jar)];
  switch (c.op) {
    case 'eq':
      return v === c.k;
    case 'ge':
      return v >= c.k;
    case 'lt':
      return v < c.k;
    case 'even':
      return v % 2 === 0;
    case 'odd':
      return v % 2 === 1;
  }
}

/** The index of the line that runs at `pos` (lines.length for Otherwise). The stop rule is not looked at. */
export function lineAt(p: Program, pos: readonly bigint[]): number {
  const i = p.lines.findIndex((l) => holdsBig(l.if, pos));
  return i < 0 ? p.lines.length : i;
}

export function lineAtSmall(p: Program, pos: readonly number[]): number {
  const i = p.lines.findIndex((l) => holdsSmall(l.if, pos));
  return i < 0 ? p.lines.length : i;
}

export const actionsOf = (p: Program, line: number): Action[] => (line < p.lines.length ? p.lines[line].do : p.otherwise);

function applyBig(a: Action, next: bigint[], pos: readonly bigint[]): void {
  if (a.op === 'pour') {
    const f = jarIndex(a.from);
    const t = jarIndex(a.to);
    next[t] = pos[t] + pos[f];
    next[f] = 0n;
    return;
  }
  const j = jarIndex(a.jar);
  const v = pos[j];
  switch (a.op) {
    case 'add':
      next[j] = v + BigInt(a.k);
      break;
    case 'take':
      next[j] = v > BigInt(a.k) ? v - BigInt(a.k) : 0n;
      break;
    case 'double':
      next[j] = v * 2n;
      break;
    case 'triple':
      next[j] = v * 3n + 1n;
      break;
    case 'halve':
      next[j] = v / 2n;
      break;
  }
}

function applySmall(a: Action, next: number[], pos: readonly number[]): void {
  if (a.op === 'pour') {
    const f = jarIndex(a.from);
    const t = jarIndex(a.to);
    next[t] = pos[t] + pos[f];
    next[f] = 0;
    return;
  }
  const j = jarIndex(a.jar);
  const v = pos[j];
  switch (a.op) {
    case 'add':
      next[j] = v + a.k;
      break;
    case 'take':
      next[j] = Math.max(0, v - a.k);
      break;
    case 'double':
      next[j] = v * 2;
      break;
    case 'triple':
      next[j] = v * 3 + 1;
      break;
    case 'halve':
      next[j] = Math.floor(v / 2);
      break;
  }
}

/** The position after one turn from `pos`, and the line that ran. The caller has checked the stop rule. */
export function step(p: Program, pos: readonly bigint[]): { next: Position; line: number } {
  const line = lineAt(p, pos);
  const next = pos.slice();
  // The actions of one line change different jars, so each reads the position before the turn.
  for (const a of actionsOf(p, line)) applyBig(a, next, pos);
  return { next, line };
}

export function stepSmall(p: Program, pos: readonly number[]): { next: number[]; line: number } {
  const line = lineAtSmall(p, pos);
  const next = pos.slice();
  for (const a of actionsOf(p, line)) applySmall(a, next, pos);
  return { next, line };
}

export const startOf = (p: Program): Position => p.start.map((v) => BigInt(v));

export const LIMIT_TURNS = 10_000;
export const BIG = 10n ** 30n;

export interface Run {
  /** positions[t] is the position after turn t (positions[0] is the start). */
  positions: Position[];
  /** lines[t] is the line that ran in turn t + 1. */
  lines: number[];
  /** The turn at which the stop rule held, or null. */
  stoppedAt: number | null;
  /** The first turn after which a jar passed 10^30, or null. */
  passedAt: number | null;
}

/**
 * Runs `p` until the stop rule holds, a jar passes 10^30 or `maxTurns` turns are done. The stop rule is checked
 * before every turn, so a program that meets it at the start stops at turn 0.
 */
export function run(p: Program, maxTurns = LIMIT_TURNS): Run {
  const positions: Position[] = [startOf(p)];
  const lines: number[] = [];
  let stoppedAt: number | null = null;
  let passedAt: number | null = null;
  for (let t = 0; ; t++) {
    const pos = positions[t];
    if (holdsBig(p.stop, pos)) {
      stoppedAt = t;
      break;
    }
    if (pos.some((v) => v > BIG)) {
      passedAt = t;
      break;
    }
    if (t >= maxTurns) break;
    const s = step(p, pos);
    positions.push(s.next);
    lines.push(s.line);
  }
  return { positions, lines, stoppedAt, passedAt };
}
