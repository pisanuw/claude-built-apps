/**
 * The bank generator (SPEC AC-23), run at development time by scripts/gen-bank.mjs, never by the page.
 *
 * It keeps the hand-written puzzles of milestone 1 (ids 1 to 15, three per tier) as they were released (AC-24) and
 * adds generated ones, with new ids, until every tier holds 60. Within a tier the set of day N is the puzzle at
 * position (N - 1) mod 60 in id order (SPEC section 4), so the positions are filled in that order: position k of
 * tier t asks for a program that stops when k + t is even and for one that never stops when it is odd. That gives
 * every day of the 60-day cycle both kinds (AC-5) and each tier 24 to 36 that stop (AC-23); since each tier holds 60,
 * a puzzle comes back only after 60 days.
 *
 * Every candidate is a seeded random program of the tier's shape. It is kept only when the referee's verdict is the
 * kind asked for, every rule of AC-5 holds (`bankRuleProblems`), and no puzzle already in the bank has the same
 * program. A cheap run with plain numbers first throws out most candidates before the referee is asked.
 */
import type { BankVerdict, Puzzle } from '../core/bank';
import { holdsSmall, stepSmall } from '../core/interpret';
import { changedJars, jarsOf, type Program } from '../core/program';
import { judge } from '../core/referee';
import { bankRuleProblems } from '../core/tiers';
import { randomProgram, seeded, type GenOptions } from './random';

export const BANK_SEED = 20261226;
export const PER_TIER = 60;
export const TIERS = 5;

/** The turns a puzzle of each tier may take to stop (AC-5's table). */
const STOP_RANGE: Record<number, [number, number]> = { 1: [2, 8], 2: [5, 20], 3: [8, 40], 4: [15, 150], 5: [41, 2000] };

/** The shape of a candidate for `tier` (AC-5's "Jars and if lines" column, and tier 1's start of at most 20). */
export function shapeFor(tier: number, r: () => number): GenOptions {
  switch (tier) {
    case 1:
      return { jars: 1, maxIfs: 1, maxStart: 20 };
    case 2:
      return r() < 0.5 ? { jars: 1, maxIfs: 2 } : { jars: 2, maxIfs: 1 };
    case 3:
      return { jars: 2 };
    case 4:
      return { jars: r() < 0.5 ? 2 : 3 };
    default:
      return {};
  }
}

/** A program's one spelling, for "no two with the same program". */
export const programKey = (p: Program): string => JSON.stringify(p);

/**
 * A quick run with plain numbers: the turn the stop rule holds within `turns`, `'never'` when it does not hold
 * within `turns`, or `'big'` when a jar leaves the safe range of plain numbers first (the referee decides those).
 */
export function quickRun(p: Program, turns: number): number | 'never' | 'big' {
  let pos = [...p.start];
  for (let t = 0; t <= turns; t++) {
    if (holdsSmall(p.stop, pos)) return t;
    if (t === turns) break;
    pos = stepSmall(p, pos).next;
    if (pos.some((v) => v > 1e12)) return 'big';
  }
  return 'never';
}

/**
 * Two rules of taste, stricter than AC-5 (D-27): every jar is changed by some line (a jar nothing changes is only
 * clutter), and no two lines, the Otherwise line included, do the same actions (one of them would be pointless).
 */
export function tidy(p: Program): boolean {
  const all = [...p.lines.map((l) => l.do), p.otherwise];
  const changed = new Set(all.flat().flatMap(changedJars));
  if (!jarsOf(p).every((j) => changed.has(j))) return false;
  return new Set(all.map((a) => JSON.stringify(a))).size === all.length;
}

/** Whether a candidate is worth asking the referee about, for a puzzle of `tier` that should stop or not. */
export function promising(p: Program, tier: number, stops: boolean): boolean {
  const [lo, hi] = STOP_RANGE[tier];
  const q = quickRun(p, stops ? hi : 2000);
  return stops ? typeof q === 'number' && q >= lo : q !== 'never' ? q === 'big' : true;
}

/** The verdict word of a kept puzzle, or null when the candidate is not one. */
export function accept(p: Program, tier: number, stops: boolean): BankVerdict | null {
  if (!tidy(p) || !promising(p, tier, stops)) return null;
  const v = judge(p);
  if (stops ? v.kind !== 'stops' : v.kind !== 'circle' && v.kind !== 'grows') return null;
  if (bankRuleProblems(p, tier, v).length > 0) return null;
  return v.kind as BankVerdict;
}

/** Whether position `k` (0-based) of `tier` asks for a program that stops. */
export const wantsStop = (tier: number, k: number): boolean => (k + tier) % 2 === 0;

/**
 * The bank: the hand-written puzzles first, as given, then generated ones, ids continuing from the highest given
 * id, tier by tier and position by position. The same seed always gives the same bank.
 */
export function generateBank(hand: readonly Puzzle[], seed = BANK_SEED, perTier = PER_TIER, maxTries = 2_000_000): Puzzle[] {
  const r = seeded(seed);
  const out: Puzzle[] = hand.map((p) => ({ ...p }));
  const seen = new Set(hand.map((p) => programKey(p.program)));
  let nextId = Math.max(0, ...hand.map((p) => p.id)) + 1;
  for (let tier = 1; tier <= TIERS; tier++) {
    const have = hand.filter((p) => p.tier === tier).length;
    for (let k = have; k < perTier; k++) {
      const stops = wantsStop(tier, k);
      let found: Puzzle | null = null;
      for (let tries = 0; !found; tries++) {
        if (tries >= maxTries) throw new Error(`tier ${tier}, position ${k}: no puzzle in ${maxTries} tries`);
        const program = randomProgram(r, shapeFor(tier, r));
        const key = programKey(program);
        if (seen.has(key)) continue;
        const verdict = accept(program, tier, stops);
        if (verdict) found = { id: nextId, tier, verdict, program };
      }
      seen.add(programKey(found.program));
      out.push(found);
      nextId++;
    }
  }
  return out;
}

/** One value as the bank file writes it: `"key": value` and `, ` between items, on one line. */
function inline(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(inline).join(', ')}]`;
  if (v && typeof v === 'object') return `{${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${inline(x)}`).join(', ')}}`;
  return JSON.stringify(v);
}

/** The bank file: one puzzle per line, keys in the order id, tier, verdict, program. */
export function bankText(list: readonly Puzzle[]): string {
  const lines = list.map((p) => `  ${inline({ id: p.id, tier: p.tier, verdict: p.verdict, program: p.program })}`);
  return `[\n${lines.join(',\n')}\n]\n`;
}

/** What a lock entry hashes for one puzzle (AC-24): its program, tier and verdict, in the bank file's spelling. */
export const lockText = (p: Puzzle): string => inline({ program: p.program, tier: p.tier, verdict: p.verdict });

/** The lock file: one `"id": "hash"` per line, by id. */
export function lockFileText(lock: Readonly<Record<string, string>>): string {
  const ids = Object.keys(lock).map(Number).sort((a, b) => a - b);
  return `{\n${ids.map((id) => `  "${id}": ${JSON.stringify(lock[id])}`).join(',\n')}\n}\n`;
}

/**
 * What breaks the lock (AC-24): a locked id that is gone from the bank or whose program, tier or verdict changed, and
 * a bank id with no lock entry. Empty when the bank and the lock agree.
 */
export function lockProblems(lock: Readonly<Record<string, string>>, bank: readonly Puzzle[], hash: (text: string) => string): string[] {
  const byId = new Map(bank.map((p) => [String(p.id), p]));
  const out: string[] = [];
  for (const [id, h] of Object.entries(lock)) {
    const p = byId.get(id);
    if (!p) out.push(`locked id ${id} is not in the bank`);
    else if (hash(lockText(p)) !== h) out.push(`locked id ${id} changed`);
  }
  for (const id of byId.keys()) if (!(id in lock)) out.push(`id ${id} has no lock entry`);
  return out;
}

/**
 * The lock after a release that adds `bank`'s new ids (AC-24): every locked id must still be in the bank with the
 * same hash; ids not yet locked are added. Returns the problems instead when a locked id changed or went.
 */
export function extendLock(lock: Readonly<Record<string, string>>, bank: readonly Puzzle[], hash: (text: string) => string): { lock: Record<string, string> } | { problems: string[] } {
  const problems = lockProblems(lock, bank, hash).filter((m) => m.startsWith('locked'));
  if (problems.length) return { problems };
  const next: Record<string, string> = { ...lock };
  for (const p of bank) if (!(String(p.id) in next)) next[String(p.id)] = hash(lockText(p));
  return { lock: next };
}
