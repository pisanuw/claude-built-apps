/**
 * AC-1 (the renderer), AC-2 (the interpreter), AC-3 (the referee on F1 to F9), the program check, and the proof
 * sentences of SPEC section 2.
 */
import { describe, expect, it } from 'vitest';
import { run, step, stepSmall, startOf, holdsBig, holdsSmall } from '../src/core/interpret';
import { checkProgram, jarsOf, jarCount, type Action, type Condition, type Program } from '../src/core/program';
import { actionWords, conditionWords, programSentences, CARD_NOTE, WORD_RULES } from '../src/core/render';
import { judge, verify, weightOrder, modulusOf, invariantProblem, candidateClauses, candidateInvariants, neverStops, type Verdict } from '../src/core/referee';
import { proofSentences, clauseSentence, growthSentence, invariantSentences, orList, andList, turnsWords, chipsWords, rightWords, placeWords } from '../src/core/messages';
import { F } from './fixtures';
import { randomProgram, seeded } from './gen';

const one = (otherwise: Action[], lines: Program['lines'] = [], start = [5], stop: Condition = { jar: 'red', op: 'eq', k: 0 }): Program => ({ start, stop, lines, otherwise });

describe('AC-1 the renderer', () => {
  it('F1', () => expect(programSentences(F.F1)).toMatchInlineSnapshot(`
    [
      "Start: red 12.",
      "Stop when red is 0.",
      "Otherwise: take 3 from red.",
    ]
  `));
  it('F2', () => expect(programSentences(F.F2)).toMatchInlineSnapshot(`
    [
      "Start: red 27.",
      "Stop when red is 1.",
      "1. If red is even: halve red.",
      "Otherwise: triple red and add 1.",
    ]
  `));
  it('F3', () => expect(programSentences(F.F3)).toMatchInlineSnapshot(`
    [
      "Start: red 5.",
      "Stop when red is 0.",
      "1. If red is 4 or more: take 3 from red.",
      "Otherwise: add 2 to red.",
    ]
  `));
  it('F4', () => expect(programSentences(F.F4)).toMatchInlineSnapshot(`
    [
      "Start: red 1.",
      "Stop when red is 8.",
      "Otherwise: add 2 to red.",
    ]
  `));
  it('F5', () => expect(programSentences(F.F5)).toMatchInlineSnapshot(`
    [
      "Start: red 3, blue 0.",
      "Stop when red is 0.",
      "1. If blue is 3 or more: take 3 from blue, add 1 to red.",
      "Otherwise: add 2 to blue.",
    ]
  `));
  it('F6', () => expect(programSentences(F.F6)).toMatchInlineSnapshot(`
    [
      "Start: red 5, blue 0.",
      "Stop when red is 0.",
      "1. If blue is 3 or more: take 3 from blue, add 1 to red.",
      "Otherwise: take 1 from red, add 2 to blue.",
    ]
  `));
  it('F7', () => expect(programSentences(F.F7)).toMatchInlineSnapshot(`
    [
      "Start: red 3.",
      "Stop when red is 7.",
      "1. If red is odd: add 1 to red.",
      "Otherwise: triple red and add 1.",
    ]
  `));
  it('F8', () => expect(programSentences(F.F8)).toMatchInlineSnapshot(`
    [
      "Start: red 2, blue 1.",
      "Stop when red is 0.",
      "1. If blue is even: halve blue, add 2 to red.",
      "Otherwise: add 3 to blue.",
    ]
  `));
  it('F9', () => expect(programSentences(F.F9)).toMatchInlineSnapshot(`
    [
      "Start: red 1.",
      "Stop when red is 0.",
      "Otherwise: double red.",
    ]
  `));

  it('says every condition and action of the two tables in the page words', () => {
    expect(conditionWords({ jar: 'red', op: 'eq', k: 0 })).toBe('red is 0');
    expect(conditionWords({ jar: 'red', op: 'ge', k: 3 })).toBe('red is 3 or more');
    expect(conditionWords({ jar: 'red', op: 'lt', k: 3 })).toBe('red is less than 3');
    expect(conditionWords({ jar: 'red', op: 'even' })).toBe('red is even');
    expect(conditionWords({ jar: 'gold', op: 'odd' })).toBe('gold is odd');
    expect(actionWords({ op: 'add', jar: 'red', k: 3 })).toBe('add 3 to red');
    expect(actionWords({ op: 'take', jar: 'red', k: 3 })).toBe('take 3 from red');
    expect(actionWords({ op: 'double', jar: 'red' })).toBe('double red');
    expect(actionWords({ op: 'triple', jar: 'red' })).toBe('triple red and add 1');
    expect(actionWords({ op: 'halve', jar: 'red' })).toBe('halve red');
    expect(actionWords({ op: 'pour', from: 'blue', to: 'red' })).toBe('pour all of blue into red');
  });

  it('writes three jars, three numbered lines and the note of the card', () => {
    const p: Program = {
      start: [5, 0, 2],
      stop: { jar: 'gold', op: 'lt', k: 1 },
      lines: [
        { if: { jar: 'blue', op: 'ge', k: 3 }, do: [{ op: 'take', jar: 'blue', k: 3 }, { op: 'add', jar: 'red', k: 1 }] },
        { if: { jar: 'red', op: 'even' }, do: [{ op: 'pour', from: 'gold', to: 'blue' }] },
        { if: { jar: 'red', op: 'odd' }, do: [{ op: 'double', jar: 'gold' }] },
      ],
      otherwise: [{ op: 'halve', jar: 'red' }],
    };
    expect(programSentences(p)).toEqual([
      'Start: red 5, blue 0, gold 2.',
      'Stop when gold is less than 1.',
      '1. If blue is 3 or more: take 3 from blue, add 1 to red.',
      '2. If red is even: pour all of gold into blue.',
      '3. If red is odd: double gold.',
      'Otherwise: halve red.',
    ]);
    expect(CARD_NOTE).toBe('Before each turn, check the stop rule. Each turn, do the first line that fits.');
    expect(WORD_RULES.map(([, r]) => r)).toEqual(['Taking more than there is empties the jar.', 'Any half is dropped.', 'Blue is added to red, then blue is 0.']);
  });
});

describe('the program check', () => {
  it('accepts F1 to F9 and the generator\'s programs', () => {
    for (const p of Object.values(F)) expect(checkProgram(p)).toBeNull();
    const r = seeded(9);
    for (let i = 0; i < 300; i++) expect(checkProgram(randomProgram(r))).toBeNull();
    expect(jarCount(F.F5)).toBe(2);
    expect(jarsOf(F.F5)).toEqual(['red', 'blue']);
  });

  it.each([
    ['not an object', null],
    ['no jars', { ...F.F1, start: [] }],
    ['four jars', { ...F.F1, start: [1, 2, 3, 4] }],
    ['a start of 100', { ...F.F1, start: [100] }],
    ['a start of 1.5', { ...F.F1, start: [1.5] }],
    ['a jar it does not have', { ...F.F1, stop: { jar: 'blue', op: 'eq', k: 0 } }],
    ['"is" 10', { ...F.F1, stop: { jar: 'red', op: 'eq', k: 10 } }],
    ['"or more" 0', { ...F.F1, stop: { jar: 'red', op: 'ge', k: 0 } }],
    ['"less than" 10', { ...F.F1, stop: { jar: 'red', op: 'lt', k: 10 } }],
    ['even with a number', { ...F.F1, stop: { jar: 'red', op: 'even', k: 2 } }],
    ['an unknown condition', { ...F.F1, stop: { jar: 'red', op: 'gt', k: 2 } }],
    ['four "if" lines', { ...F.F3, lines: [...F.F3.lines, ...F.F3.lines, ...F.F3.lines, ...F.F3.lines] }],
    ['no actions', { ...F.F1, otherwise: [] }],
    ['three actions', { ...F.F6, otherwise: [...F.F6.otherwise, { op: 'add', jar: 'red', k: 1 }] }],
    ['two actions on one jar', { ...F.F1, otherwise: [{ op: 'add', jar: 'red', k: 1 }, { op: 'double', jar: 'red' }] }],
    ['a pour and an action on its jar', { ...F.F5, otherwise: [{ op: 'pour', from: 'blue', to: 'red' }, { op: 'add', jar: 'blue', k: 1 }] }],
    ['a pour into itself', { ...F.F5, otherwise: [{ op: 'pour', from: 'red', to: 'red' }] }],
    ['add 0', { ...F.F1, otherwise: [{ op: 'add', jar: 'red', k: 0 }] }],
    ['take 10', { ...F.F1, otherwise: [{ op: 'take', jar: 'red', k: 10 }] }],
    ['double with a number', { ...F.F1, otherwise: [{ op: 'double', jar: 'red', k: 2 }] }],
    ['an unknown action', { ...F.F1, otherwise: [{ op: 'square', jar: 'red' }] }],
    ['a missing action', { ...F.F1, otherwise: [null] }],
    ['an extra key', { ...F.F1, verdict: 'stops' }],
    ['a line without do', { ...F.F3, lines: [{ if: { jar: 'red', op: 'even' } }] }],
    ['a line with a bad condition', { ...F.F3, lines: [{ if: { jar: 'red', op: 'eq', k: 12 }, do: [{ op: 'halve', jar: 'red' }] }] }],
    ['a line with a bad action', { ...F.F3, lines: [{ if: { jar: 'red', op: 'even' }, do: [{ op: 'halve', jar: 'gold' }] }] }],
    ['a missing condition', { ...F.F1, stop: undefined }],
  ])('refuses %s', (_, p) => {
    expect(checkProgram(p)).not.toBeNull();
  });
});

describe('AC-2 the interpreter', () => {
  it('F1, F2 and F6 stop after 4, 111 and 17 turns; F2 reaches 9,232', () => {
    expect(run(F.F1).stoppedAt).toBe(4);
    const f2 = run(F.F2);
    expect(f2.stoppedAt).toBe(111);
    expect(f2.positions.reduce((m, p) => (p[0] > m ? p[0] : m), 0n)).toBe(9232n);
    expect(run(F.F6).stoppedAt).toBe(17);
  });

  it('checks the stop rule before the turn: a program that meets it at the start stops at turn 0', () => {
    const r = run(one([{ op: 'add', jar: 'red', k: 1 }], [], [0]));
    expect(r.stoppedAt).toBe(0);
    expect(r.positions).toHaveLength(1);
  });

  it('runs only the first line that fits', () => {
    const p = one([{ op: 'add', jar: 'red', k: 9 }], [
      { if: { jar: 'red', op: 'ge', k: 3 }, do: [{ op: 'add', jar: 'red', k: 1 }] },
      { if: { jar: 'red', op: 'odd' }, do: [{ op: 'add', jar: 'red', k: 2 }] },
    ]);
    expect(step(p, [5n])).toEqual({ next: [6n], line: 0 });
    expect(step(p, [1n])).toEqual({ next: [3n], line: 1 });
    expect(step(p, [2n])).toEqual({ next: [11n], line: 2 });
  });

  it('taking 9 from 4 gives 0, halving 7 gives 3, pour moves the whole jar, double and triple', () => {
    expect(step(one([{ op: 'take', jar: 'red', k: 9 }]), [4n]).next).toEqual([0n]);
    expect(step(one([{ op: 'halve', jar: 'red' }]), [7n]).next).toEqual([3n]);
    expect(step(one([{ op: 'pour', from: 'blue', to: 'red' }], [], [1, 1]), [3n, 8n]).next).toEqual([11n, 0n]);
    expect(step(one([{ op: 'pour', from: 'red', to: 'gold' }], [], [1, 1, 1]), [3n, 8n, 1n]).next).toEqual([0n, 8n, 4n]);
    expect(step(one([{ op: 'double', jar: 'red' }]), [7n]).next).toEqual([14n]);
    expect(step(one([{ op: 'triple', jar: 'red' }]), [7n]).next).toEqual([22n]);
    expect(step(one([{ op: 'add', jar: 'red', k: 3 }]), [7n]).next).toEqual([10n]);
  });

  it('the two actions of a line both read the jars before the turn', () => {
    const p = one([{ op: 'pour', from: 'red', to: 'blue' }, { op: 'double', jar: 'gold' }], [], [1, 1, 1]);
    expect(step(p, [2n, 3n, 4n]).next).toEqual([0n, 5n, 8n]);
  });

  it('stops running when a jar passes 10^30 (F9 at turn 100) or after the turn limit', () => {
    const f9 = run(F.F9);
    expect(f9.passedAt).toBe(100);
    expect(f9.positions[100][0]).toBe(2n ** 100n);
    expect(run(F.F4, 50).positions).toHaveLength(51);
  });

  it('the small-number turn agrees with the BigInt turn on random positions', () => {
    const r = seeded(4);
    for (let i = 0; i < 2000; i++) {
      const p = randomProgram(r);
      const pos = p.start.map(() => Math.floor(r() * 40));
      const small = stepSmall(p, pos);
      const big = step(p, pos.map(BigInt));
      expect(small.line).toBe(big.line);
      expect(small.next.map(BigInt)).toEqual(big.next);
      expect(holdsSmall(p.stop, pos)).toBe(holdsBig(p.stop, pos.map(BigInt)));
    }
    expect(startOf(F.F5)).toEqual([3n, 0n]);
  });
});

const plain = (v: Verdict) => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? Number(x) : x)));

describe('AC-3 the referee on F1 to F9', () => {
  it('F1 stops after 4 turns', () => expect(judge(F.F1)).toMatchObject({ kind: 'stops', turns: 4 }));
  it('F2 stops after 111 turns, highest 9,232', () => expect(plain(judge(F.F2))).toEqual({ kind: 'stops', turns: 111, highest: 9232 }));
  it('F3 goes round: turns 0 and 5', () => expect(judge(F.F3)).toEqual({ kind: 'circle', first: 0, second: 5 }));
  it('F4 grows: red is always odd, weight 1', () =>
    expect(judge(F.F4)).toMatchObject({ kind: 'grows', invariant: [{ kind: 'mod', jars: ['red'], m: 2, rems: [1] }], weights: [1] }));
  it('F5 grows: red is never less than 3, weights 4 and 1', () =>
    expect(judge(F.F5)).toMatchObject({ kind: 'grows', invariant: [{ kind: 'atLeast', jar: 'red', n: 3 }], weights: [4, 1] }));
  it('F6 stops after 17 turns', () => expect(judge(F.F6)).toMatchObject({ kind: 'stops', turns: 17 }));
  it('F7 is unknown', () => expect(judge(F.F7).kind).toBe('unknown'));
  it('F8 is trapped: red is never less than 2', () =>
    expect(judge(F.F8)).toMatchObject({ kind: 'trapped', invariant: [{ kind: 'atLeast', jar: 'red', n: 2 }] }));
  it('F9 grows: red is never less than 1, weight 1, passing 10^30 at turn 100', () =>
    expect(judge(F.F9)).toMatchObject({ kind: 'grows', invariant: [{ kind: 'atLeast', jar: 'red', n: 1 }], weights: [1], passedAt: 100 }));

  it('decides each fixture within 2 seconds (SPEC section 6; DECISIONS records it otherwise)', () => {
    for (const p of Object.values(F)) {
      const t = performance.now();
      judge(p);
      expect(performance.now() - t).toBeLessThan(2000);
    }
  });

  it('neverStops', () => {
    expect([F.F1, F.F3, F.F4, F.F7, F.F8].map((p) => neverStops(judge(p)))).toEqual([false, true, true, false, true]);
  });
});

describe('the referee\'s parts', () => {
  it('weights by smallest sum, then with red first: (1, 4) before (2, 3)', () => {
    expect(weightOrder(1)).toEqual([[1], [2], [3], [4]]);
    const two = weightOrder(2).map((w) => w.join(''));
    expect(two.slice(0, 7)).toEqual(['11', '12', '21', '13', '22', '31', '14']);
    expect(two.indexOf('14')).toBeLessThan(two.indexOf('23'));
    expect(weightOrder(3)).toHaveLength(64);
  });

  it('M is the least common multiple of the moduli, 2 with none', () => {
    expect(modulusOf([{ kind: 'atLeast', jar: 'red', n: 1 }])).toBe(2);
    expect(modulusOf([{ kind: 'mod', jars: ['red'], m: 4, rems: [1] }, { kind: 'mod', jars: ['blue'], m: 6, rems: [1] }])).toBe(12);
  });

  it('candidates: "at least" from the smallest value seen (at most 10) down to 1, then remainders seen, single jars then pairs', () => {
    const clauses = candidateClauses(F.F5, run(F.F5, 20).positions);
    expect(clauses.slice(0, 3)).toEqual([
      { kind: 'atLeast', jar: 'red', n: 3 },
      { kind: 'atLeast', jar: 'red', n: 2 },
      { kind: 'atLeast', jar: 'red', n: 1 },
    ]);
    expect(clauses.filter((c) => c.kind === 'atLeast' && c.jar === 'blue')).toEqual([]);
    expect(clauses.find((c) => c.kind === 'mod' && c.jars.length === 2)).toBeTruthy();
    const big = candidateClauses(one([{ op: 'add', jar: 'red', k: 1 }], [], [50]), [[50n], [51n]]);
    expect(big[0]).toEqual({ kind: 'atLeast', jar: 'red', n: 10 });
    const invs = candidateInvariants([
      { kind: 'mod', jars: ['red'], m: 5, rems: [1] },
      { kind: 'mod', jars: ['red'], m: 3, rems: [1] },
      { kind: 'mod', jars: ['red'], m: 4, rems: [1] },
    ]);
    // 5 and 3 (15) is left out; 5 and 4 (20) too; 3 and 4 (12) stays.
    expect(invs.map((i) => i.map((c) => (c.kind === 'mod' ? c.m : 0)).join('&'))).toEqual(['5', '3', '4', '3&4']);
  });

  it('says what is wrong with an invariant of another form', () => {
    expect(invariantProblem([], 1)).toMatch(/one or two/);
    expect(invariantProblem([{ kind: 'atLeast', jar: 'red', n: 11 }], 1)).toMatch(/1 to 10/);
    expect(invariantProblem([{ kind: 'mod', jars: ['red'], m: 7, rems: [1] }], 1)).toMatch(/2 to 6/);
    expect(invariantProblem([{ kind: 'mod', jars: ['red', 'red'], m: 3, rems: [1] }], 2)).toMatch(/different jars/);
    expect(invariantProblem([{ kind: 'mod', jars: ['red'], m: 3, rems: [0, 1, 2] }], 1)).toMatch(/not all/);
    expect(invariantProblem([{ kind: 'mod', jars: ['red'], m: 3, rems: [3] }], 1)).toMatch(/not all/);
    expect(invariantProblem([{ kind: 'nope' } as never], 1)).toMatch(/no such/);
    expect(invariantProblem([{ kind: 'mod', jars: ['red'], m: 5, rems: [1] }, { kind: 'mod', jars: ['red'], m: 3, rems: [1] }], 1)).toMatch(/12/);
    expect(verify(F.F4, [{ kind: 'atLeast', jar: 'blue', n: 1 }])).toBe(false);
  });
});

describe('the proof sentences of SPEC section 2', () => {
  it('stops: "It stopped after N turns." and "1 turn"', () => {
    expect(proofSentences(F.F1, judge(F.F1))).toEqual(['It stopped after 4 turns.']);
    expect(turnsWords(1)).toBe('1 turn');
    expect(turnsWords(2000)).toBe('2,000 turns');
  });

  it('circle: from the start, and between two later turns', () => {
    expect(proofSentences(F.F3, judge(F.F3))).toEqual([
      'After turn 5 the jars are exactly as they were at the start. The same jars always lead to the same next turn, so it goes round for ever.',
    ]);
    expect(proofSentences(F.F3, { kind: 'circle', first: 4, second: 5 })).toEqual([
      'After turn 5 the jars are exactly as they were after turn 4. The same jars always lead to the same next turn, so it goes round for ever.',
    ]);
  });

  it('the clause forms', () => {
    expect(clauseSentence({ kind: 'atLeast', jar: 'red', n: 3 })).toBe('Red is never less than 3.');
    expect(clauseSentence({ kind: 'mod', jars: ['red'], m: 2, rems: [1] })).toBe('Red is always odd.');
    expect(clauseSentence({ kind: 'mod', jars: ['blue'], m: 2, rems: [0] })).toBe('Blue is always even.');
    expect(clauseSentence({ kind: 'mod', jars: ['red'], m: 3, rems: [1, 2] })).toBe('Red always leaves 1 or 2 when divided by 3.');
    expect(clauseSentence({ kind: 'mod', jars: ['red', 'blue'], m: 2, rems: [0] })).toBe('Red and blue together are always even.');
    expect(clauseSentence({ kind: 'mod', jars: ['blue', 'gold'], m: 5, rems: [0, 2, 4] })).toBe('Blue and gold together always leave 0, 2 or 4 when divided by 5.');
    expect(orList([1])).toBe('1');
    expect(andList(['red'])).toBe('red');
  });

  it('an invariant of two clauses names the start of each jar it uses', () => {
    const p = F.F8;
    expect(invariantSentences(p, [{ kind: 'atLeast', jar: 'red', n: 2 }, { kind: 'mod', jars: ['blue'], m: 3, rems: [1, 2] }])).toEqual([
      'Red is never less than 2.',
      'Blue always leaves 1 or 2 when divided by 3.',
      'They are true at the start (red is 2, blue is 1), and whichever line runs keeps them true: check each one. A line runs only when no line above it fits.',
      'It stops only when red is 0, so it can never stop.',
    ]);
  });

  it('F4 and F5: the invariant and the growth line, word for word', () => {
    expect(proofSentences(F.F4, judge(F.F4))).toEqual([
      'Red is always odd.',
      'It is true at the start (red is 1), and whichever line runs keeps it true: check each one. A line runs only when no line above it fits.',
      'It stops only when red is 8, so it can never stop.',
      'Every turn, red gets bigger, so it never comes back to an old position.',
    ]);
    expect(proofSentences(F.F5, judge(F.F5))).toEqual([
      'Red is never less than 3.',
      'It is true at the start (red is 3), and whichever line runs keeps it true: check each one. A line runs only when no line above it fits.',
      'It stops only when red is 0, so it can never stop.',
      'Count each red as 4 and each blue as 1: that total gets bigger every turn, so it never comes back to an old position.',
    ]);
  });

  it('the growth line with equal weights, three jars, and F8 (trapped) without one; unknown has none', () => {
    const three = { ...F.F5, start: [1, 2, 3] };
    expect(growthSentence(F.F5, [1, 1])).toBe('Red and blue together get bigger every turn, so it never comes back to an old position.');
    expect(growthSentence(three, [2, 2, 2])).toBe('Red, blue and gold together get bigger every turn, so it never comes back to an old position.');
    expect(growthSentence(three, [1, 4, 2])).toBe(
      'Count each red as 1, each blue as 4 and each gold as 2: that total gets bigger every turn, so it never comes back to an old position.',
    );
    expect(proofSentences(F.F8, judge(F.F8))).toHaveLength(3);
    expect(proofSentences(F.F7, judge(F.F7))).toEqual([]);
  });

  it('chips, right calls and the place in the set', () => {
    expect(chipsWords(25)).toBe('You won 25 chips.');
    expect(chipsWords(-50)).toBe('You lost 50 chips.');
    expect(rightWords(3, 5)).toBe('3 of 5 right');
    expect(placeWords(2, 5)).toBe('2 of 5');
  });
});
