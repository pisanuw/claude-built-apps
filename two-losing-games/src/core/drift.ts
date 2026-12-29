/**
 * The exact drift (SPEC section 3): computed from the Markov chain on (chips mod 3, place in the pattern), never
 * estimated from a run. A strategy is any rule that picks a game from the place in its period and the chips' remainder,
 * so a fixed pattern and the player who sees the dial (A on a multiple of 3, B otherwise) are worked out the same way.
 */
import { START_CHIPS, TURNS, winProbability, type Game } from './rules';

export interface Strategy {
  /** The number of turns after which the rule repeats. */
  period: number;
  /** The game played at place `place` (0-based, below `period`) with remainder `r` of the chips divided by 3. */
  choose(place: number, r: 0 | 1 | 2): Game;
}

/** A fixed pattern, repeated from its first letter. */
export function patternStrategy(pattern: string): Strategy {
  if (!/^[AB]+$/.test(pattern)) throw new Error(`not a pattern: ${pattern}`);
  return { period: pattern.length, choose: (place) => pattern[place] as Game };
}

/** The player who sees the dial and chooses each turn: A on a multiple of 3, B otherwise. */
export const SEEING_PLAYER: Strategy = { period: 1, choose: (_place, r) => (r === 0 ? 'A' : 'B') };

type Dist = [number, number, number];

interface Step {
  next: Dist;
  /** Expected change in chips over this step. */
  gain: number;
  /** Probability that this step plays B. */
  b: number;
  /** Probability that this step plays B on its bad coin. */
  bad: number;
}

/** One turn at place `place` from the distribution `d` over the remainder. */
function step(s: Strategy, place: number, d: Dist): Step {
  const next: Dist = [0, 0, 0];
  let gain = 0;
  let b = 0;
  let bad = 0;
  for (const r of [0, 1, 2] as const) {
    if (d[r] === 0) continue;
    const game = s.choose(place, r);
    const p = winProbability(game, r);
    gain += d[r] * (2 * p - 1);
    if (game === 'B') {
      b += d[r];
      if (r === 0) bad += d[r];
    }
    next[(r + 1) % 3] += d[r] * p;
    next[(r + 2) % 3] += d[r] * (1 - p);
  }
  return { next, gain, b, bad };
}

/** The distribution after one whole period from `d`, and what the period added up. */
function period(s: Strategy, d: Dist): Step {
  let cur = d;
  let gain = 0;
  let b = 0;
  let bad = 0;
  for (let place = 0; place < s.period; place++) {
    const st = step(s, place, cur);
    cur = st.next;
    gain += st.gain;
    b += st.b;
    bad += st.bad;
  }
  return { next: cur, gain, b, bad };
}

/**
 * The stationary distribution of the remainder at the start of a period: pi M = pi with the entries summing to 1,
 * solved by Gaussian elimination with partial pivoting on (M^T - I) with its last row replaced by the sum.
 */
export function stationary(s: Strategy): Dist {
  const rows = ([0, 1, 2] as const).map((r) => period(s, [r === 0 ? 1 : 0, r === 1 ? 1 : 0, r === 2 ? 1 : 0]).next);
  // a[i][j] = M[j][i] - (i == j), the last row all ones; right side [0, 0, 1].
  const a = [0, 1, 2].map((i) => [0, 1, 2].map((j) => (i === 2 ? 1 : rows[j][i] - (i === j ? 1 : 0))));
  const rhs = [0, 0, 1];
  for (let col = 0; col < 3; col++) {
    let pivot = col;
    for (let i = col + 1; i < 3; i++) if (Math.abs(a[i][col]) > Math.abs(a[pivot][col])) pivot = i;
    [a[col], a[pivot]] = [a[pivot], a[col]];
    [rhs[col], rhs[pivot]] = [rhs[pivot], rhs[col]];
    for (let i = 0; i < 3; i++) {
      if (i === col) continue;
      const f = a[i][col] / a[col][col];
      for (let j = col; j < 3; j++) a[i][j] -= f * a[col][j];
      rhs[i] -= f * rhs[col];
    }
  }
  return [rhs[0] / a[0][0], rhs[1] / a[1][1], rhs[2] / a[2][2]];
}

export interface Exact {
  /** The long-run expected change in chips per 1,000 turns. */
  drift: number;
  /** The share of B's turns played on the bad coin in the long run, 0 to 1; null when the strategy never plays B. */
  badShare: number | null;
}

/** The exact drift and bad-coin share of a strategy. */
export function exact(s: Strategy): Exact {
  const pi = stationary(s);
  const p = period(s, pi);
  return { drift: (1000 * p.gain) / s.period, badShare: p.b > 0 ? p.bad / p.b : null };
}

/** The exact drift and bad-coin share of a pattern. */
export function exactForPattern(pattern: string): Exact {
  return exact(patternStrategy(pattern));
}

/** The expected chips after `turns` turns from `start` (section 3's reference table: 1,000 turns from 100). */
export function expectedChips(s: Strategy, turns = TURNS, start = START_CHIPS): number {
  const r0 = (((start % 3) + 3) % 3) as 0 | 1 | 2;
  let d: Dist = [r0 === 0 ? 1 : 0, r0 === 1 ? 1 : 0, r0 === 2 ? 1 : 0];
  let total = start;
  for (let t = 0; t < turns; t++) {
    const st = step(s, t % s.period, d);
    total += st.gain;
    d = st.next;
  }
  return total;
}

/** Game B played alone: its bad-coin share is the share sentence's "against 38.4%". */
export const B_ALONE_BAD_SHARE = exactForPattern('B').badShare as number;
