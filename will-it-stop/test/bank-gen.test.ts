/** The bank generator's parts (src/gen/bank-gen.ts, SPEC AC-23 and AC-24); the whole run is in test/bank.test.ts. */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Puzzle } from '../src/core/bank';
import { checkProgram } from '../src/core/program';
import { judge } from '../src/core/referee';
import { bankRuleProblems } from '../src/core/tiers';
import hand from '../src/gen/bank-hand.json';
import { accept, bankText, extendLock, generateBank, lockFileText, lockText, promising, quickRun, shapeFor, tidy, wantsStop } from '../src/gen/bank-gen';
import { seeded } from '../src/gen/random';
import { F } from './fixtures';

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const HAND = hand as Puzzle[];

describe('the generator', () => {
  it('with the same seed gives the same bank, and another seed another one; every puzzle keeps AC-5', () => {
    const a = generateBank(HAND, 7, 5);
    const b = generateBank(HAND, 7, 5);
    expect(bankText(a)).toBe(bankText(b));
    expect(bankText(generateBank(HAND, 8, 5))).not.toBe(bankText(a));
    expect(a).toHaveLength(25);
    expect(a.slice(0, 15)).toEqual(HAND);
    expect(a.slice(15).map((p) => p.id)).toEqual(Array.from({ length: 10 }, (_, i) => 16 + i));
    for (const p of a) {
      expect(checkProgram(p.program)).toBeNull();
      const v = judge(p.program);
      expect(v.kind).toBe(p.verdict);
      expect(bankRuleProblems(p.program, p.tier, v)).toEqual([]);
    }
    // Position k of tier t asks for a stop when k + t is even.
    const tier1 = a.filter((p) => p.tier === 1);
    expect(tier1.map((p) => p.verdict === 'stops')).toEqual([0, 1, 2, 3, 4].map((k) => (k < 3 ? HAND[k].verdict === 'stops' : wantsStop(1, k))));
  });

  it('gives up with a message when a position cannot be filled', () => {
    expect(() => generateBank(HAND, 7, 5, 1)).toThrow(/tier 1, position 3: no puzzle in 1 tries/);
  });

  it('starts from id 1 with no hand-written puzzles', () => {
    expect(generateBank([], 3, 1).map((p) => [p.id, p.tier])).toEqual([
      [1, 1],
      [2, 2],
      [3, 3],
      [4, 4],
      [5, 5],
    ]);
  });

  it('wants a stop where position and tier add up to an even number', () => {
    expect([wantsStop(1, 3), wantsStop(1, 4), wantsStop(2, 4), wantsStop(5, 59)]).toEqual([true, false, true, true]);
  });

  it('draws each tier\'s shape (AC-5\'s table)', () => {
    const r = seeded(1);
    expect(shapeFor(1, r)).toEqual({ jars: 1, maxIfs: 1, maxStart: 20 });
    const two = new Set(Array.from({ length: 20 }, () => JSON.stringify(shapeFor(2, r))));
    expect([...two].sort()).toEqual(['{"jars":1,"maxIfs":2}', '{"jars":2,"maxIfs":1}']);
    expect(shapeFor(3, r)).toEqual({ jars: 2 });
    expect(new Set(Array.from({ length: 20 }, () => shapeFor(4, r).jars))).toEqual(new Set([2, 3]));
    expect(shapeFor(5, r)).toEqual({});
  });
});

describe('what it keeps', () => {
  it('tidy: every jar changed by some line, and no two lines with the same actions', () => {
    expect(tidy(F.F5)).toBe(true);
    expect(tidy(F.F1)).toBe(true);
    // Blue is never changed.
    expect(tidy({ start: [3, 4], stop: { jar: 'red', op: 'eq', k: 0 }, lines: [], otherwise: [{ op: 'take', jar: 'red', k: 1 }] })).toBe(false);
    // An "if" line that does what Otherwise does.
    expect(tidy({ ...F.F1, lines: [{ if: { jar: 'red', op: 'even' }, do: [{ op: 'take', jar: 'red', k: 3 }] }] })).toBe(false);
    // Two "if" lines with the same actions.
    const same = [{ op: 'add' as const, jar: 'red' as const, k: 1 }];
    expect(tidy({ ...F.F1, lines: [{ if: { jar: 'red', op: 'even' }, do: same }, { if: { jar: 'red', op: 'eq', k: 5 }, do: same }] })).toBe(false);
  });

  it('quickRun: the stop turn, "never" within the turns given, or "big" past the safe range of plain numbers', () => {
    expect(quickRun(F.F1, 10)).toBe(4);
    expect(quickRun(F.F1, 3)).toBe('never');
    expect(quickRun(F.F4, 100)).toBe('never');
    expect(quickRun(F.F9, 1000)).toBe('big');
    expect(quickRun({ ...F.F1, start: [0] }, 5)).toBe(0);
  });

  it('promising: a stop inside the tier\'s turns, or no stop in 2,000 turns (or a value too big to run cheaply)', () => {
    expect(promising(F.F1, 1, true)).toBe(true); // 4 turns, tier 1 takes 2 to 8
    expect(promising(F.F1, 2, true)).toBe(false); // tier 2 takes 5 to 20
    expect(promising(F.F2, 1, true)).toBe(false); // 111 turns
    expect(promising(F.F4, 1, true)).toBe(false);
    expect(promising(F.F4, 1, false)).toBe(true);
    expect(promising(F.F9, 1, false)).toBe(true);
    expect(promising(F.F1, 1, false)).toBe(false);
  });

  it('accept: the verdict asked for, every rule of AC-5, and tidy', () => {
    expect(accept(F.F1, 3, true)).toBeNull(); // a countdown: no rises in tier 3, and 4 turns
    expect(accept({ ...F.F1, start: [13], stop: { jar: 'red', op: 'even' }, otherwise: [{ op: 'take', jar: 'red', k: 4 }] }, 1, true)).toBe('stops');
    expect(accept(F.F3, 1, false)).toBe('circle');
    expect(accept(F.F3, 1, true)).toBeNull();
    expect(accept(F.F4, 1, false)).toBe('grows');
    expect(accept(F.F4, 1, true)).toBeNull();
    expect(accept(F.F7, 5, false)).toBeNull(); // unknown
    expect(accept(F.F8, 4, false)).toBeNull(); // trapped
    expect(accept({ start: [3, 4], stop: { jar: 'red', op: 'eq', k: 0 }, lines: [], otherwise: [{ op: 'take', jar: 'red', k: 1 }] }, 3, true)).toBeNull(); // untidy
  });
});

describe('the file and the lock', () => {
  it('bankText writes one puzzle per line, as milestone 1\'s file did', () => {
    const text = bankText(HAND.slice(0, 2));
    expect(text).toBe(
      '[\n' +
        '  {"id": 1, "tier": 1, "verdict": "stops", "program": {"start": [13], "stop": {"jar": "red", "op": "even"}, "lines": [], "otherwise": [{"op": "take", "jar": "red", "k": 4}]}},\n' +
        '  {"id": 2, "tier": 1, "verdict": "circle", "program": {"start": [10], "stop": {"jar": "red", "op": "eq", "k": 7}, "lines": [], "otherwise": [{"op": "halve", "jar": "red"}]}}\n' +
        ']\n',
    );
    expect(JSON.parse(text)).toEqual(HAND.slice(0, 2));
  });

  it('lockText hashes the program, tier and verdict, not the id', () => {
    expect(lockText(HAND[0])).toBe('{"program": {"start": [13], "stop": {"jar": "red", "op": "even"}, "lines": [], "otherwise": [{"op": "take", "jar": "red", "k": 4}]}, "tier": 1, "verdict": "stops"}');
    expect(lockText({ ...HAND[0], id: 99 })).toBe(lockText(HAND[0]));
  });

  it('extendLock adds new ids and keeps the old ones; it refuses, changing nothing, when a locked id changed or went', () => {
    const first = extendLock({}, HAND.slice(0, 3), sha256);
    expect('lock' in first && Object.keys(first.lock)).toEqual(['1', '2', '3']);
    if (!('lock' in first)) return;
    const more = extendLock(first.lock, HAND.slice(0, 5), sha256);
    expect('lock' in more && Object.keys(more.lock)).toEqual(['1', '2', '3', '4', '5']);
    expect('lock' in more && more.lock['1']).toBe(first.lock['1']);
    expect(extendLock(first.lock, [{ ...HAND[0], tier: 2 }, HAND[1], HAND[2]], sha256)).toEqual({ problems: ['locked id 1 changed'] });
    expect(extendLock(first.lock, HAND.slice(1, 3), sha256)).toEqual({ problems: ['locked id 1 is not in the bank'] });
  });

  it('lockFileText writes one id per line, by id', () => {
    expect(lockFileText({ 10: 'b', 2: 'a' })).toBe('{\n  "2": "a",\n  "10": "b"\n}\n');
  });
});
