/**
 * US-1, the mathematics (AC-1 to AC-4), and the small rules the page shows: the verdict and the drift as shown
 * (section 3), the pattern box's checks (AC-8's order), and the chart's arithmetic (AC-10).
 */
import { describe, expect, it } from 'vitest';
import { chartLines, TABLE_TURNS, tableValue, ticks, verticalRange } from '../src/core/chart';
import { B_ALONE_BAD_SHARE, exact, exactForPattern, expectedChips, patternStrategy, SEEING_PLAYER, stationary } from '../src/core/drift';
import { checkPattern, isMixed, MESSAGES, normalize, onlyGame } from '../src/core/pattern';
import { seeded } from '../src/core/random';
import { coinFor, mod3, P_A, P_B_BAD, P_B_GOOD, toss, winProbability } from '../src/core/rules';
import { finalAverage, SEEING, simulate, simulateSeeing, SINGLES } from '../src/core/run';
import { formatDrift, formatPercent, formatWhole, luckHides, verdictOf } from '../src/core/verdict';

/** Section 3's reference table: drift per 1,000, expected chips after 1,000 turns, B's bad-coin share in per cent. */
const TABLE: [string, number, number, number | null][] = [
  ['A', -10.0, 90.0, null],
  ['B', -8.7, 91.9, 38.4],
  ['AB', -6.7, 93.3, 38.0],
  ['AAB', 9.2, 109.3, 34.0],
  ['AABB', 14.7, 114.8, 34.7],
  ['ABB', 57.4, 157.0, 30.7],
  ['ABABB', 65.2, 164.9, 28.8],
];

const rotations = (p: string) => [...p].map((_, i) => p.slice(i) + p.slice(0, i));

describe('AC-1 the exact drift', () => {
  it.each(TABLE)('%s: drift %f, expected chips %f, bad-coin share %s%%', (pattern, drift, chips, share) => {
    const e = exactForPattern(pattern);
    expect(Math.abs(e.drift - drift)).toBeLessThanOrEqual(0.05);
    expect(Math.abs(expectedChips(patternStrategy(pattern)) - chips)).toBeLessThanOrEqual(0.05);
    if (share === null) expect(e.badShare).toBeNull();
    else expect(Math.abs((e.badShare as number) * 100 - share)).toBeLessThanOrEqual(0.1);
    for (const r of [...rotations(pattern), pattern + pattern, ...rotations(pattern + pattern)]) {
      expect(Math.abs(exactForPattern(r).drift - e.drift), r).toBeLessThanOrEqual(0.001);
    }
  });

  it('the shown drifts are those of the table, and B alone gives the share sentence its 38.4%', () => {
    for (const [p, d] of TABLE) expect(formatDrift(exactForPattern(p).drift)).toBe(d > 0 ? `+${d.toFixed(1)}` : d.toFixed(1));
    expect(formatPercent(B_ALONE_BAD_SHARE)).toBe('38.4');
  });

  it('the player who sees the dial has +314.5 (section 3)', () => {
    expect(formatDrift(exact(SEEING_PLAYER).drift)).toBe('+314.5');
    expect(exact(SEEING_PLAYER).badShare).toBe(0);
    expect(expectedChips(SEEING_PLAYER)).toBeGreaterThan(400);
  });

  it('the stationary distribution sums to 1 and is a fixed point of one period', () => {
    for (const p of ['A', 'B', 'ABB', 'ABABB', 'ABBABBBAAB']) {
      const pi = stationary(patternStrategy(p));
      expect(pi.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
      for (const v of pi) expect(v).toBeGreaterThan(0);
    }
  });

  it('refuses something that is not a pattern', () => {
    expect(() => patternStrategy('ABC')).toThrow(/not a pattern/);
    expect(() => simulate('', 1)).toThrow(/not a pattern/);
    expect(() => simulate('A'.repeat(21), 1)).toThrow(/not a pattern/);
  });
});

describe('AC-2 a run is the same every time for a pattern and a seed', () => {
  it('computed twice, every value of both results is identical', () => {
    const a = simulate('ABB', 1);
    const b = simulate('ABB', 1);
    expect(b).toEqual(a);
    expect(a.average).toHaveLength(1001);
    expect(a.average[0]).toBe(100);
    expect(a.players).toBe(1000);
    expect(a.turns).toBe(1000);
  });

  it('two different seeds give different averages for ABB', () => {
    expect(finalAverage(simulate('ABB', 2))).not.toBe(finalAverage(simulate('ABB', 1)));
    expect(simulate('ABB', 2).average).not.toEqual(simulate('ABB', 1).average);
  });

  it('the generator is fixed: the first numbers of seed 1 do not change between versions', () => {
    const r = seeded(1);
    const first = Array.from({ length: 4 }, () => r());
    for (const v of first) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
    const again = seeded(1);
    expect(Array.from({ length: 4 }, () => again())).toEqual(first);
    // A stream's mean is close to a half over 100,000 draws.
    const s = seeded(7);
    let sum = 0;
    for (let i = 0; i < 100_000; i++) sum += s();
    expect(Math.abs(sum / 100_000 - 0.5)).toBeLessThan(0.01);
  });
});

describe('AC-3 runs agree with the expected chips', () => {
  it('each pattern of the table, seeds 1 to 20: the average after 1,000 turns is within 5 chips', () => {
    for (const [pattern, , chips] of TABLE) {
      for (let seed = 1; seed <= 20; seed++) {
        const avg = finalAverage(simulate(pattern, seed));
        expect(Math.abs(avg - chips), `${pattern} seed ${seed}: ${avg}`).toBeLessThanOrEqual(5);
      }
    }
  });
});

describe('AC-4 game B reads the chips, with no floor', () => {
  it('a fake random source: B at 99, 100, 101, 0, -1 and -3 uses 0.095, 0.745, 0.745, 0.095, 0.745 and 0.095', () => {
    const used: number[] = [];
    for (const chips of [99, 100, 101, 0, -1, -3]) {
      const t = toss('B', chips, () => 0.5);
      used.push(t.probability);
      expect(t.win).toBe(t.probability > 0.5);
    }
    expect(used).toEqual([0.095, 0.745, 0.745, 0.095, 0.745, 0.095]);
    expect(winProbability('A', 99)).toBe(P_A);
    expect([coinFor('B', 99), coinFor('B', 100), coinFor('A', 99)]).toEqual(['B-bad', 'B-good', 'A']);
    expect([P_B_BAD, P_B_GOOD]).toEqual([0.095, 0.745]);
  });

  it('a player at 0 chips who loses goes to -1 and plays on', () => {
    const lose = toss('B', 0, () => 0.99);
    expect(lose).toMatchObject({ win: false, chips: -1, coin: 'B-bad', probability: 0.095 });
    const next = toss('B', lose.chips, () => 0.5);
    expect(next).toMatchObject({ probability: 0.745, win: true, chips: 0 });
    expect([mod3(-1), mod3(-3), mod3(-2), mod3(5)]).toEqual([2, 0, 1, 2]);
  });

  it('a run uses the same rules: with every number 0.5, B climbs from 100 to 102 and stays between 101 and 102', () => {
    const run = simulate('B', 1, { players: 1, turns: 10, random: () => 0.5 });
    expect(run.average).toEqual([100, 101, 102, 101, 102, 101, 102, 101, 102, 101, 102]);
  });

  it('a run goes below 0 and plays on: always losing A from 100 ends at -900, and B at -1 uses the good coin', () => {
    const run = simulate('A', 1, { players: 1, turns: 1000, random: () => 0.999 });
    expect(finalAverage(run)).toBe(-900);
    // B always losing for 101 turns takes 100 to -1; then with 0.5, B at -1 (remainder 2) wins on its good coin to 0,
    // and at 0 (a multiple of 3) loses on its bad coin to -1.
    let n = 0;
    const b = simulate('B', 1, { players: 1, turns: 104, random: () => (n++ < 101 ? 0.999 : 0.5) });
    expect(b.average.slice(100)).toEqual([0, -1, 0, -1, 0]);
  });
});

describe('the verdict and the drift as shown (section 3)', () => {
  it('judges on the drift rounded to one decimal; 0.0 has no sign', () => {
    expect([verdictOf(57.4), verdictOf(-10), verdictOf(0.979), verdictOf(0.949), verdictOf(-0.95), verdictOf(-0.949), verdictOf(0.359)]).toEqual([
      'Climbs',
      'Sinks',
      'Climbs',
      'Barely moves',
      'Sinks',
      'Barely moves',
      'Barely moves',
    ]);
    expect([formatDrift(0.979), formatDrift(-0.04), formatDrift(0.04), formatDrift(0), formatDrift(-8.695), formatDrift(65.247)]).toEqual([
      '+1.0',
      '0.0',
      '0.0',
      '0.0',
      '-8.7',
      '+65.2',
    ]);
    // AABBB (+0.979) shows +1.0 and climbs; AAABBB (+0.359) shows +0.4 and barely moves.
    expect(formatDrift(exactForPattern('AABBB').drift)).toBe('+1.0');
    expect(verdictOf(exactForPattern('AABBB').drift)).toBe('Climbs');
    expect(formatDrift(exactForPattern('AAABBB').drift)).toBe('+0.4');
  });

  it('says the luck sentence only when the average shown goes against the verdict', () => {
    expect([luckHides('Climbs', 100), luckHides('Climbs', 101), luckHides('Sinks', 100), luckHides('Sinks', 99), luckHides('Barely moves', 50)]).toEqual([
      true,
      false,
      true,
      false,
      false,
    ]);
    expect(formatWhole(1000)).toBe('1,000');
    expect(formatPercent(0.30681)).toBe('30.7');
  });
});

describe('the pattern box (AC-7, AC-8)', () => {
  it('accepts letters in either case with spaces, in capitals', () => {
    expect(normalize(' a b b ')).toBe('ABB');
    expect(checkPattern('a b b')).toEqual({ ok: true, pattern: 'ABB' });
    expect(checkPattern('B'.repeat(20))).toEqual({ ok: true, pattern: 'B'.repeat(20) });
  });

  it('refuses in the order empty, another letter, more than 20 letters', () => {
    expect(checkPattern('')).toEqual({ ok: false, message: MESSAGES.empty });
    expect(checkPattern('   ')).toEqual({ ok: false, message: 'Type a pattern, such as AB.' });
    expect(checkPattern('ABC')).toEqual({ ok: false, message: 'Use only the letters A and B.' });
    expect(checkPattern('a-b')).toEqual({ ok: false, message: 'Use only the letters A and B.' });
    expect(checkPattern('A'.repeat(21))).toEqual({ ok: false, message: 'Use at most 20 letters.' });
    expect(checkPattern(`${'A'.repeat(21)}C`)).toEqual({ ok: false, message: 'Use only the letters A and B.' });
    expect(checkPattern(`${'ab '.repeat(10)}a`)).toEqual({ ok: false, message: 'Use at most 20 letters.' });
  });

  it('tells a mixed pattern from one game alone', () => {
    expect([isMixed('AB'), isMixed('AAA'), isMixed('B')]).toEqual([true, false, false]);
    expect([onlyGame('AAA'), onlyGame('B'), onlyGame('BA')]).toEqual(['A', 'B', null]);
  });
});

describe('the chart arithmetic (AC-10)', () => {
  const line = (pattern: string, end: number) => ({ pattern, average: [100, (100 + end) / 2, end] });

  it('draws A, B, the current pattern and the one before, each pattern once', () => {
    const roles = (r: Parameters<typeof chartLines>[0]) => chartLines(r).map((l) => `${l.role}:${l.pattern}`);
    expect(roles({ A: line('A', 90), B: line('B', 92), current: line('ABB', 157), previous: line('AAB', 109) })).toEqual([
      'A:A',
      'B:B',
      'previous:AAB',
      'current:ABB',
    ]);
    expect(roles({ A: line('A', 90), current: line('A', 90) })).toEqual(['A:A']);
    expect(roles({ A: line('A', 90), B: line('B', 92), current: line('ABB', 157), previous: line('B', 92) })).toEqual(['A:A', 'B:B', 'current:ABB']);
    expect(roles({ current: line('ABB', 157), previous: line('ABB', 157) })).toEqual(['current:ABB']);
  });

  it('draws the player who sees the dial last, while it is on, and alone with no run (AC-14, S2-5)', () => {
    const roles = (r: Parameters<typeof chartLines>[0]) => chartLines(r).map((l) => `${l.role}:${l.pattern}`);
    expect(roles({ A: line('A', 90), current: line('ABB', 157), seeing: line('seeing', 414) })).toEqual(['A:A', 'current:ABB', 'seeing:seeing']);
    expect(roles({ seeing: line('seeing', 414) })).toEqual(['seeing:seeing']);
  });

  it('the range runs from 10 below the lowest point (or 100) to 10 above the highest (or 100)', () => {
    expect(verticalRange([[100, 95, 90]])).toEqual({ low: 80, high: 110 });
    expect(verticalRange([[100, 130, 157], [100, 92]])).toEqual({ low: 82, high: 167 });
    expect(verticalRange([])).toEqual({ low: 90, high: 110 });
  });

  it('ticks are round and few, and the table gives turns 0 to 1,000 by 250', () => {
    expect(ticks(80, 110)).toEqual([80, 90, 100, 110]);
    expect(ticks(82, 167)).toEqual([100, 120, 140, 160]);
    expect(ticks(-1000, 3000)).toEqual([-1000, 0, 1000, 2000, 3000]);
    expect(ticks(99, 101)).toEqual([99, 100, 101]);
    expect([...TABLE_TURNS]).toEqual([0, 250, 500, 750, 1000]);
    expect(tableValue([100, 99.25], 1)).toBe('99.3');
  });
});

describe('milestone 3: the single players and the player who sees the dial (AC-14, AC-18)', () => {
  it('a run keeps its first five players whole, from the same draws as the average', () => {
    const five = simulate('ABB', 3, { players: SINGLES, turns: 200 });
    expect(five.singles).toHaveLength(5);
    for (const one of five.singles) {
      expect(one).toHaveLength(201);
      expect(one[0]).toBe(100);
      // Each turn moves one chip.
      for (let t = 1; t <= 200; t++) expect(Math.abs(one[t] - one[t - 1])).toBe(1);
    }
    // With five players the average is exactly their mean, turn by turn.
    for (let t = 0; t <= 200; t++) expect(five.average[t]).toBeCloseTo(five.singles.reduce((s, one) => s + one[t], 0) / 5, 10);
    // A bigger run starts with the same five players: the draws are taken player by player.
    expect(simulate('ABB', 3, { players: 50, turns: 200 }).singles).toEqual(five.singles);
    // Fewer than five players keep them all.
    expect(simulate('ABB', 3, { players: 2, turns: 10 }).singles).toHaveLength(2);
  });

  it('the full run of ABB with seed 1 keeps five players of 1,001 points, spread wider than the average', () => {
    const r = simulate('ABB', 1);
    expect(r.singles.map((one) => one.length)).toEqual([1001, 1001, 1001, 1001, 1001]);
    const spread = Math.max(...r.singles.map((one) => one[1000])) - Math.min(...r.singles.map((one) => one[1000]));
    expect(spread).toBeGreaterThan(20);
    expect(simulate('ABB', 1)).toEqual(r);
  });

  it('the player who sees the dial: A on a multiple of 3, B otherwise; its average after 1,000 turns is above 350 and near the exact 414.7', () => {
    const r = simulateSeeing(1);
    expect(r.pattern).toBe(SEEING);
    expect(r.seed).toBe(1);
    expect(finalAverage(r)).toBeGreaterThan(350);
    expect(Math.abs(finalAverage(r) - expectedChips(SEEING_PLAYER))).toBeLessThan(5);
    expect(simulateSeeing(1)).toEqual(r);
    // The rule: B's good coin on 1 and 2, A's coin on a multiple of 3, never B's bad coin.
    expect([0, 1, 2].map((rem) => SEEING_PLAYER.choose(0, rem as 0 | 1 | 2))).toEqual(['A', 'B', 'B']);
    // A fake coin that always wins: one chip a turn.
    expect(finalAverage(simulateSeeing(1, { players: 3, turns: 30, random: () => 0 }))).toBe(130);
  });
});
