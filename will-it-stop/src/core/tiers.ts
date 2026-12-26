/**
 * The bank's rules (SPEC AC-5 and its tier table). Used by the bank test, and by milestone 2's generator: a puzzle
 * keeps a plain countdown or count-up out of tiers 3 to 5 by the rises-and-falls rules.
 */
import { holdsBig, step, startOf } from './interpret';
import { changedJars, jarIndex, type Condition, type Program } from './program';
import type { Verdict } from './referee';

/** Whether the stop rule's jar, going from `v` to `w`, moves toward the stop rule (SPEC, under the tier table). */
export function towardStop(c: Condition, v: bigint, w: bigint): boolean {
  if (c.op === 'eq' || c.op === 'ge') {
    const k = BigInt(c.k);
    const d = (x: bigint) => (x > k ? x - k : k - x);
    return d(w) < d(v);
  }
  return w < v;
}

export interface Trace {
  /** Turns in which the stop rule's jar went up, went down, moved toward the stop rule (counted over `turns`). */
  ups: number;
  downs: number;
  toward: number;
  /** Which lines (index; lines.length is Otherwise) ran at least once in the traced turns. */
  ran: Set<number>;
}

/** Counts over the first `turns` turns (or until the stop rule holds). */
export function trace(p: Program, turns: number): Trace {
  const j = jarIndex(p.stop.jar);
  const out: Trace = { ups: 0, downs: 0, toward: 0, ran: new Set() };
  let pos = startOf(p);
  for (let t = 0; t < turns && !holdsBig(p.stop, pos); t++) {
    const s = step(p, pos);
    out.ran.add(s.line);
    if (s.next[j] > pos[j]) out.ups++;
    if (s.next[j] < pos[j]) out.downs++;
    if (towardStop(p.stop, pos[j], s.next[j])) out.toward++;
    pos = s.next;
  }
  return out;
}

/** Every rule of AC-5 a puzzle breaks (empty when it keeps them all), given the referee's verdict on it. */
export function bankRuleProblems(p: Program, tier: number, v: Verdict): string[] {
  const out: string[] = [];
  const jars = p.start.length;
  const ifs = p.lines.length;
  if (v.kind !== 'stops' && v.kind !== 'circle' && v.kind !== 'grows') out.push(`verdict ${v.kind}`);
  if (v.kind === 'stops' && v.turns === 0) out.push('stops at turn 0');
  const all = [...p.lines.flatMap((l) => l.do), ...p.otherwise];
  if (!all.some((a) => changedJars(a).includes(p.stop.jar))) out.push("no line changes the stop rule's jar");
  const stopTurns = v.kind === 'stops' ? v.turns : 0;
  const ran = trace(p, v.kind === 'stops' ? stopTurns : 1000).ran;
  for (let i = 0; i <= ifs; i++) if (!ran.has(i)) out.push(`line ${i + 1} never runs`);

  const shape: Record<number, boolean> = {
    1: jars === 1 && ifs <= 1,
    2: (jars === 1 && ifs <= 2) || (jars === 2 && ifs <= 1),
    3: jars === 2,
    4: jars === 2 || jars === 3,
    5: true,
  };
  if (!shape[tier]) out.push(`tier ${tier}: jars and lines`);
  const range: Record<number, [number, number]> = { 1: [2, 8], 2: [5, 20], 3: [8, 40], 4: [15, 150], 5: [41, 2000] };
  if (tier === 1 && p.start.some((s) => s > 20)) out.push('tier 1: start above 20');
  if (v.kind === 'stops') {
    const [lo, hi] = range[tier];
    if (v.turns < lo || v.turns > hi) out.push(`tier ${tier}: stops after ${v.turns} turns`);
    const t = trace(p, v.turns);
    const need = tier === 3 ? 1 : tier >= 4 ? 3 : 0;
    if (t.ups < need || t.downs < need) out.push(`tier ${tier}: up ${t.ups}, down ${t.downs}`);
    if (tier === 5 && ifs < 1) out.push('tier 5: no "if" line');
  } else if (tier >= 3) {
    const t = trace(p, 30);
    const need = tier === 5 ? 3 : 1;
    if (t.toward < need) out.push(`tier ${tier}: toward the stop ${t.toward} times in 30 turns`);
  }
  return out;
}

