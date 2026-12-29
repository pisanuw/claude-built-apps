/**
 * AC-5, AC-23 and AC-24 on src/data/bank.json: since milestone 2 the 15 hand-written puzzles of milestone 1 and 285
 * generated ones, 60 per tier (scripts/gen-bank.mjs); its lock, src/data/bank.lock.json; and today's five.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import raw from '../src/data/bank.json';
import lock from '../src/data/bank.lock.json';
import hand from '../src/gen/bank-hand.json';
import { lockProblems, lockText, programKey } from '../src/gen/bank-gen';
import { bankProblem, loadBank, type Puzzle } from '../src/core/bank';
import { dayDate, dayNumber, todaysFive, DAY_ONE } from '../src/core/day';
import { invariantHoldsBig, judge, neverStops } from '../src/core/referee';
import { bankRuleProblems, towardStop, trace } from '../src/core/tiers';
import { F } from './fixtures';
import { holdsOnLargeBox, simulate } from './sim2';

const bank = loadBank();
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

describe('AC-5 the bank', () => {
  it('is 300 puzzles, ids 1 to 300, 60 in each tier; ids 1 to 15 are milestone 1\'s, as released', () => {
    expect(bank.map((p) => p.id)).toEqual(Array.from({ length: 300 }, (_, i) => i + 1));
    for (let tier = 1; tier <= 5; tier++) expect(bank.filter((p) => p.tier === tier), `tier ${tier}`).toHaveLength(60);
    expect(bank.slice(0, 15)).toEqual(hand);
  });

  it.each(bank.map((p) => [p.id, p] as [number, Puzzle]))('puzzle %i: its verdict is the referee\'s and it keeps every rule of its tier', (_, p) => {
    const v = judge(p.program);
    expect(['stops', 'circle', 'grows']).toContain(p.verdict);
    expect(v.kind).toBe(p.verdict);
    expect(bankRuleProblems(p.program, p.tier, v)).toEqual([]);
  });

  it('for every day of the first cycle (60 days), the five hold a program that stops and one that never stops', () => {
    for (let n = 1; n <= 60; n++) {
      const five = todaysFive(bank, n).map((p) => judge(p.program));
      expect(five.some((v) => v.kind === 'stops'), `day ${n}`).toBe(true);
      expect(five.some(neverStops), `day ${n}`).toBe(true);
    }
  });

  it('the bank check refuses a malformed bank', () => {
    const good = raw as unknown as Puzzle[];
    expect(bankProblem(good)).toBeNull();
    expect(bankProblem([])).toMatch(/empty/);
    expect(bankProblem([null])).toMatch(/not an object/);
    expect(bankProblem([good[0], good[0]])).toMatch(/repeated id/);
    expect(bankProblem([{ ...good[0], id: 0 }])).toMatch(/id/);
    expect(bankProblem([{ ...good[0], tier: 6 }])).toMatch(/tier/);
    expect(bankProblem([{ ...good[0], verdict: 'trapped' }])).toMatch(/verdict/);
    expect(bankProblem([{ ...good[0], program: { ...good[0].program, start: [] } }])).toMatch(/jars/);
    expect(() => loadBank([])).toThrow(/empty/);
  });
});

describe('AC-23 the generated bank', () => {
  it('no two puzzles have the same program', () => {
    expect(new Set(bank.map((p) => programKey(p.program))).size).toBe(300);
  });

  it('24 to 36 of each tier\'s 60 stop', () => {
    for (let tier = 1; tier <= 5; tier++) {
      const stops = bank.filter((p) => p.tier === tier && p.verdict === 'stops').length;
      expect(stops, `tier ${tier}`).toBeGreaterThanOrEqual(24);
      expect(stops, `tier ${tier}`).toBeLessThanOrEqual(36);
    }
  });

  it('no day repeats a puzzle of the 59 days before it (checked over two cycles)', () => {
    const sets = Array.from({ length: 121 }, (_, n) => (n === 0 ? [] : todaysFive(bank, n).map((p) => p.id)));
    for (let n = 2; n <= 120; n++) {
      const earlier = new Set(sets.slice(Math.max(1, n - 59), n).flat());
      expect(sets[n].filter((id) => earlier.has(id)), `day ${n}`).toEqual([]);
    }
    // Day 61 is day 1 again: 60 days after.
    expect(sets[61]).toEqual(sets[1]);
  });

  it('scripts/gen-bank.mjs with its fixed seed writes the committed bank.json byte for byte', () => {
    const r = spawnSync(process.execPath, ['scripts/gen-bank.mjs', '--check'], { encoding: 'utf8' });
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/matches the generator/);
  }, 180_000);
});

describe('AC-24 every verdict by the second simulator, and the lock', () => {
  it.each(bank.map((p) => [p.id, p] as [number, Puzzle]))('puzzle %i: its stored verdict holds when the second simulator runs it', (_, p) => {
    const v = judge(p.program);
    const sim = simulate(p.program);
    if (p.verdict === 'stops') {
      expect(v.kind === 'stops' && sim.stoppedAt === v.turns).toBe(true);
    } else if (p.verdict === 'circle') {
      expect(v.kind).toBe('circle');
      if (v.kind !== 'circle') return;
      expect(sim.positions[v.first].join()).toBe(sim.positions[v.second].join());
      expect(sim.stoppedAt === null || sim.stoppedAt > v.second).toBe(true);
    } else {
      expect(v.kind).toBe('grows');
      if (v.kind !== 'grows') return;
      expect(sim.stoppedAt).toBeNull();
      expect(sim.positions.every((pos) => invariantHoldsBig(v.invariant, pos))).toBe(true);
      const total = (pos: bigint[]) => pos.reduce((s, x, i) => s + x * BigInt(v.weights[i]), 0n);
      expect(sim.positions.every((pos, t) => t === 0 || total(pos) > total(sim.positions[t - 1]))).toBe(true);
      expect(holdsOnLargeBox(p.program, v.invariant)).toBe(true);
    }
  });

  it('bank.lock.json holds a hash of every id\'s program, tier and verdict; ids 1 to 15 as released in milestone 1', () => {
    expect(lockProblems(lock, bank, sha256)).toEqual([]);
    expect(Object.keys(lock)).toHaveLength(300);
    for (const p of hand as Puzzle[]) expect((lock as Record<string, string>)[String(p.id)]).toBe(sha256(lockText(p)));
  });

  it('the lock test fails when a locked id changes or disappears, or a bank id has no lock entry', () => {
    const changed = bank.map((p) => (p.id === 7 ? { ...p, tier: 2 } : p));
    expect(lockProblems(lock, changed, sha256)).toEqual(['locked id 7 changed']);
    const reprogrammed = bank.map((p) => (p.id === 200 ? { ...p, program: { ...p.program, start: p.program.start.map((x) => x + 1) } } : p));
    expect(lockProblems(lock, reprogrammed, sha256)).toEqual(['locked id 200 changed']);
    expect(lockProblems(lock, bank.filter((p) => p.id !== 3), sha256)).toEqual(['locked id 3 is not in the bank']);
    const added = [...bank, { ...bank[0], id: 301, program: { ...bank[0].program, start: [99] } }];
    expect(lockProblems(lock, added, sha256)).toEqual(['id 301 has no lock entry']);
  });
});

describe('the tier rules catch what they are for', () => {
  it('a turn-0 stop, a stop jar no line changes, a line that never runs, the wrong shape and length', () => {
    const zero = { ...F.F1, start: [0] };
    expect(bankRuleProblems(zero, 1, judge(zero))).toEqual(expect.arrayContaining(['stops at turn 0']));
    const untouched = { ...F.F5, stop: { jar: 'red' as const, op: 'eq' as const, k: 0 }, lines: [], otherwise: [{ op: 'add' as const, jar: 'blue' as const, k: 1 }] };
    expect(bankRuleProblems(untouched, 3, judge(untouched))).toEqual(expect.arrayContaining(["no line changes the stop rule's jar"]));
    const dead = { ...F.F1, lines: [{ if: { jar: 'red' as const, op: 'eq' as const, k: 7 }, do: [{ op: 'halve' as const, jar: 'red' as const }] }] };
    expect(bankRuleProblems(dead, 1, judge(dead))).toEqual(expect.arrayContaining(['line 1 never runs']));
    expect(bankRuleProblems(F.F5, 1, judge(F.F5))).toEqual(expect.arrayContaining(['tier 1: jars and lines']));
    expect(bankRuleProblems(F.F2, 1, judge(F.F2))).toEqual(expect.arrayContaining(['tier 1: start above 20', 'tier 1: stops after 111 turns']));
    expect(bankRuleProblems(F.F7, 5, judge(F.F7))).toEqual(expect.arrayContaining(['verdict unknown']));
  });

  it('keeps a plain countdown out of tiers 3 to 5', () => {
    // F1 is a countdown: never up.
    const long = { ...F.F1, start: [99], otherwise: [{ op: 'take' as const, jar: 'red' as const, k: 1 }] };
    expect(bankRuleProblems(long, 5, judge(long))).toEqual(expect.arrayContaining(['tier 5: up 0, down 99', 'tier 5: no "if" line']));
    const plain = { ...F.F6, start: [20, 0] };
    expect(bankRuleProblems(plain, 3, judge(plain))).toEqual(expect.arrayContaining(['tier 3: stops after 92 turns']));
    // F4 (stop when red is 8) starts at 1 and moves toward 8 three times.
    expect(trace(F.F4, 30).toward).toBe(3);
    const away = { ...F.F4, stop: { jar: 'red' as const, op: 'lt' as const, k: 1 } };
    expect(bankRuleProblems(away, 3, judge(away))).toEqual(expect.arrayContaining(['tier 3: toward the stop 0 times in 30 turns']));
    expect(bankRuleProblems(F.F4, 5, judge(F.F4))).toEqual([]);
    const once = { ...F.F4, start: [5] };
    expect(bankRuleProblems(once, 4, judge(once))).toEqual(['tier 4: jars and lines']);
    expect(bankRuleProblems(once, 5, judge(once))).toEqual(['tier 5: toward the stop 1 times in 30 turns']);
  });

  it('"moves toward the stop rule": nearer to k for "is k" and "k or more", smaller for the others', () => {
    expect(towardStop({ jar: 'red', op: 'eq', k: 5 }, 9n, 7n)).toBe(true);
    expect(towardStop({ jar: 'red', op: 'eq', k: 5 }, 3n, 7n)).toBe(false);
    expect(towardStop({ jar: 'red', op: 'ge', k: 5 }, 1n, 3n)).toBe(true);
    expect(towardStop({ jar: 'red', op: 'lt', k: 5 }, 9n, 7n)).toBe(true);
    expect(towardStop({ jar: 'red', op: 'even' }, 9n, 10n)).toBe(false);
  });
});

describe("today's five (SPEC section 4)", () => {
  it('day 1 is 2026-12-26 UTC, never under 1', () => {
    expect(dayNumber(DAY_ONE)).toBe(1);
    expect(dayNumber(DAY_ONE - 1)).toBe(1);
    expect(dayNumber(Date.UTC(2026, 11, 26, 23, 59, 59))).toBe(1);
    expect(dayNumber(Date.UTC(2026, 11, 27))).toBe(2);
    expect(dayNumber(Date.UTC(2027, 1, 24))).toBe(61);
    expect(dayDate(1)).toBe('2026-12-26');
    expect(dayDate(61)).toBe('2027-02-24');
  });

  it('tier 1 first, position (N - 1) mod the tier size in id order; days 1 to 3 keep milestone 1\'s sets', () => {
    expect(todaysFive(bank, 1).map((p) => p.id)).toEqual([1, 4, 7, 10, 13]);
    expect(todaysFive(bank, 2).map((p) => p.id)).toEqual([2, 5, 8, 11, 14]);
    expect(todaysFive(bank, 3).map((p) => p.id)).toEqual([3, 6, 9, 12, 15]);
    // Day 4 starts the generated puzzles: ids 16 to 72 are tier 1, 73 to 129 tier 2, and so on.
    expect(todaysFive(bank, 4).map((p) => p.id)).toEqual([16, 73, 130, 187, 244]);
    expect(todaysFive(bank, 61).map((p) => p.id)).toEqual([1, 4, 7, 10, 13]);
    const small = loadBank(hand);
    expect(todaysFive(small, 4).map((p) => p.id)).toEqual([1, 4, 7, 10, 13]);
    // Ids out of order in the file are sorted.
    expect(todaysFive([...small].reverse(), 1).map((p) => p.id)).toEqual([1, 4, 7, 10, 13]);
    expect(() => todaysFive(small.filter((p) => p.tier !== 3), 1)).toThrow(/tier 3/);
  });
});
