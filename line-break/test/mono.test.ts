/**
 * AC-10 and AC-11: the scorer and its dynamic program against an exhaustive search written here, which shares no code
 * with src/core/mono.ts (it joins the words with spaces and counts code points itself).
 */
import { describe, expect, it } from 'vitest';
import { greedy, isWellFormed, lineOf, linesOf, markOf, monoLevel, optimum, score, MARK_TEXT, type MonoLevel } from '../src/core/mono';
import { intBetween, seeded } from './helpers/random';

/** Every answer of the paragraph, tried one by one: the least total, or null when no answer is allowed. */
function exhaustive(words: string[], width: number): number | null {
  const gaps = words.length - 1;
  let best: number | null = null;
  for (let mask = 0; mask < 2 ** gaps; mask++) {
    let total = 0;
    let ok = true;
    let start = 0;
    for (let k = 1; k <= words.length && ok; k++) {
      const ends = k === words.length || (mask & (1 << (k - 1))) !== 0;
      if (!ends) continue;
      const text = words.slice(start, k).join(' ');
      const len = Array.from(text).length;
      if (len > width) ok = false;
      else if (k < words.length) total += (width - len) * (width - len);
      start = k;
    }
    if (ok && (best === null || total < best)) best = total;
  }
  return best;
}

const FIXTURES: [string, number][] = [
  ['Happy families are all alike; every unhappy family is unhappy in its own way.', 20],
  ['It is a truth universally acknowledged, that a single man in possession of a good fortune', 22],
  ['Call me a reader of small things, of commas and of quiet margins in old books.', 18],
  ['The quick brown fox jumps over the lazy dog and then runs far away into the hills.', 16],
  ['a bb ccc dddd eeeee ffffff ggggggg hhhhhhhh iiiiiiiii jjjjjjjjjj', 12],
  ['one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen', 20],
  ['I I I I I I I I I I I I I I I I I I I', 5],
  ['word', 10],
  ['two words', 9],
  ['two words', 8],
  ['exactly fits here and there', 13],
  ['Rumpelmayer’s men were coming; the doors would be taken off their hinges', 24],
  ['“and what is the use of a book,” thought Alice “without pictures or conversations?”', 21],
  ['His soul swooned slowly as he heard the snow falling faintly through the universe', 26],
  ['so we beat on, boats against the current, borne back ceaselessly into the past', 19],
  ['a b c d e f g h i j k l m n o p q r s', 7],
  ['supercalifragilistic is longer than the column allows here', 12],
  ['short lines only, with many many small words in a row of them', 10],
  ['It was the best of times, it was the worst of times, it was the age', 25],
  ['The flood had made, the wind was nearly calm, and being bound down the river', 23],
];

describe('AC-10: the optimum equals an exhaustive search', () => {
  it('has 20 fixtures of at most 18 break positions, one of them with no allowed answer', () => {
    expect(FIXTURES).toHaveLength(20);
    for (const [text] of FIXTURES) expect(text.split(' ').length - 1).toBeLessThanOrEqual(18);
    expect(FIXTURES.some(([t, w]) => exhaustive(t.split(' '), w) === null)).toBe(true);
  });

  it.each(FIXTURES)('fixture %#: %s at width %i', (text, width) => {
    const words = text.split(' ');
    const level = monoLevel(words, width);
    const want = exhaustive(words, width);
    const got = optimum(level);
    if (want === null) {
      expect(got).toBeNull();
      return;
    }
    expect(got?.total).toBe(want);
    const s = score(level, got?.answer);
    expect(s.ok && s.total).toBe(want);
  });

  it('agrees on 500 seeded random paragraphs of at most 14 break positions', () => {
    const rnd = seeded(20261226);
    let none = 0;
    for (let t = 0; t < 500; t++) {
      const n = intBetween(rnd, 1, 15);
      const words = Array.from({ length: n }, () => 'x'.repeat(intBetween(rnd, 1, 9)));
      const width = intBetween(rnd, 4, 24);
      const level = monoLevel(words, width);
      const want = exhaustive(words, width);
      const got = optimum(level);
      if (want === null) {
        none++;
        expect(got).toBeNull();
      } else {
        expect(got?.total).toBe(want);
        const s = score(level, got?.answer);
        expect(s.ok && s.total).toBe(want);
      }
    }
    expect(none).toBeGreaterThan(0); // the "no allowed answer" path is exercised by the random set too
  });
});

describe('AC-11: score', () => {
  const level = monoLevel('It was the best of times, it was the worst of times'.split(' '), 14);

  it('returns each line with its words, natural width, slack, cost and state, and the total', () => {
    const s = score(level, [3, 6, 9]);
    expect(s.ok).toBe(true);
    if (!s.ok) return;
    expect(s.lines.map((l) => [l.words.join(' '), l.natural, l.slack, l.cost, l.state])).toEqual([
      ['It was the', 10, 4, 16, 'short'],
      ['best of times,', 14, 0, 0, 'exact'],
      ['it was the', 10, 4, 16, 'short'],
      ['worst of times', 14, 0, 0, 'last'],
    ]);
    expect(s.total).toBe(32);
  });

  it('says "not allowed" with the first failing line', () => {
    const s = score(level, [5, 9]);
    expect(s).toMatchObject({ ok: false, reason: 'not_allowed', line: 0 });
    const t = score(level, [3]);
    expect(t).toMatchObject({ ok: false, reason: 'not_allowed', line: 1 });
  });

  it('counts an overfull last line as not allowed, and an exact last line as free', () => {
    expect(score(level, [3, 6])).toMatchObject({ ok: false, reason: 'not_allowed', line: 2 });
    expect(lineOf(level, 9, 12, 3)).toMatchObject({ state: 'last', cost: 0, slack: 0 });
  });

  it.each([
    ['a string', 'x'],
    ['null', null],
    ['an object', { 0: 3 }],
    ['a fraction', [3.5]],
    ['a numeric string', ['3']],
    ['position 0', [0, 3]],
    ['the end position', [3, 12]],
    ['a negative position', [-1]],
    ['positions out of order', [6, 3]],
    ['a repeated position', [3, 3]],
    ['NaN', [Number.NaN]],
    ['Infinity', [Infinity]],
  ])('refuses %s', (_name, answer) => {
    expect(isWellFormed(level, answer)).toBe(false);
    expect(score(level, answer)).toEqual({ ok: false, reason: 'bad_answer' });
  });

  it('accepts the empty answer (the whole paragraph as one last line) and judges it', () => {
    expect(score(level, [])).toMatchObject({ ok: false, reason: 'not_allowed', line: 0 });
    expect(score(monoLevel(['a', 'b'], 3), [])).toMatchObject({ ok: true, total: 0 });
  });

  it('sums the line costs to the total on 1,000 seeded random answers', () => {
    const rnd = seeded(11);
    let allowed = 0;
    for (let t = 0; t < 1000; t++) {
      const n = intBetween(rnd, 2, 40);
      const words = Array.from({ length: n }, () => 'y'.repeat(intBetween(rnd, 1, 8)));
      const lv: MonoLevel = monoLevel(words, intBetween(rnd, 8, 30));
      const answer = Array.from({ length: n - 1 }, (_, i) => i + 1).filter(() => rnd() < 0.3);
      const s = score(lv, answer);
      const lines = linesOf(lv, answer);
      if (s.ok) {
        allowed++;
        expect(s.lines.reduce((a, l) => a + l.cost, 0)).toBe(s.total);
        expect(s.total).toBe(lines.reduce((a, l) => a + l.cost, 0));
      } else {
        expect(s.reason).toBe('not_allowed');
        if (s.reason === 'not_allowed') expect(s.line).toBe(lines.findIndex((l) => l.state === 'over'));
      }
    }
    expect(allowed).toBeGreaterThan(100);
  });
});

describe('greedy and the mark', () => {
  it('takes the furthest break that fits, line by line, and stops when the rest fits', () => {
    const lv = monoLevel('aaa bb cc dddd e'.split(' '), 6);
    expect(greedy(lv)).toEqual([2, 3]); // "aaa bb", "cc", then "dddd e" fits
    expect(greedy(monoLevel(['abc', 'de'], 6))).toEqual([]);
    expect(greedy(monoLevel(['toolongword', 'a'], 6))).toBeNull();
    expect(greedy(monoLevel(['a', 'toolongword'], 6))).toBeNull();
  });

  it('marks optimal, better than greedy, and set', () => {
    expect(markOf(10, 10, 20)).toBe('optimal');
    expect(markOf(15, 10, 20)).toBe('better');
    expect(markOf(20, 10, 20)).toBe('set');
    expect(markOf(25, 10, 20)).toBe('set');
    expect(MARK_TEXT).toEqual({ optimal: 'Optimal', better: 'Better than greedy', set: 'Set' });
  });
});
