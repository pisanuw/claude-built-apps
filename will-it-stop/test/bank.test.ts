/** AC-5: the bank's rules on src/data/bank.json (15 hand-written puzzles at milestone 1a), and today's five. */
import { describe, expect, it } from 'vitest';
import raw from '../src/data/bank.json';
import { bankProblem, loadBank, type Puzzle } from '../src/core/bank';
import { dayDate, dayNumber, todaysFive, DAY_ONE } from '../src/core/day';
import { judge, neverStops } from '../src/core/referee';
import { bankRuleProblems, towardStop, trace } from '../src/core/tiers';
import { F } from './fixtures';

const bank = loadBank();

describe('AC-5 the bank', () => {
  it('is 15 puzzles, ids 1 to 15, three in each tier', () => {
    expect(bank.map((p) => p.id)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
    for (let tier = 1; tier <= 5; tier++) expect(bank.filter((p) => p.tier === tier), `tier ${tier}`).toHaveLength(3);
  });

  it.each(bank.map((p) => [p.id, p] as [number, Puzzle]))('puzzle %i: its verdict is the referee\'s and it keeps every rule of its tier', (_, p) => {
    const v = judge(p.program);
    expect(['stops', 'circle', 'grows']).toContain(p.verdict);
    expect(v.kind).toBe(p.verdict);
    expect(bankRuleProblems(p.program, p.tier, v)).toEqual([]);
  });

  it('for every day of the first cycle, the five hold a program that stops and one that never stops', () => {
    for (let n = 1; n <= 3; n++) {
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

  it('tier 1 first, position (N - 1) mod the tier size in id order', () => {
    expect(todaysFive(bank, 1).map((p) => p.id)).toEqual([1, 4, 7, 10, 13]);
    expect(todaysFive(bank, 2).map((p) => p.id)).toEqual([2, 5, 8, 11, 14]);
    expect(todaysFive(bank, 3).map((p) => p.id)).toEqual([3, 6, 9, 12, 15]);
    expect(todaysFive(bank, 4).map((p) => p.id)).toEqual([1, 4, 7, 10, 13]);
    // Ids out of order in the file are sorted.
    expect(todaysFive([...bank].reverse(), 1).map((p) => p.id)).toEqual([1, 4, 7, 10, 13]);
    expect(() => todaysFive(bank.filter((p) => p.tier !== 3), 1)).toThrow(/tier 3/);
  });
});
