/**
 * Chips (SPEC AC-7): the day starts with 100; the stake is 10, 25 or 50 and never above the balance; a right call
 * adds the stake and a wrong one takes it; a balance under 10 before a bet becomes 10 ("The house lends you 10
 * chips."). A day's chips are always a replay of its bets in order, so nothing else is stored (AC-41's replay).
 * The bonus (milestone 1b) adds 10 on a right call with a right bonus guess.
 */
export const START_CHIPS = 100;
export const STAKES = [10, 25, 50] as const;
export type Stake = (typeof STAKES)[number];
export const LOAN_TO = 10;
export const BONUS_CHIPS = 10;

export interface Settled {
  stake: number;
  correct: boolean;
  bonusCorrect?: boolean | null;
}

/** The chips a settled bet wins (positive) or loses (negative). */
export const chipsDelta = (b: Settled): number => (b.correct ? b.stake : -b.stake) + (b.correct && b.bonusCorrect ? BONUS_CHIPS : 0);

/** The stakes a balance allows. */
export const allowedStakes = (balance: number): Stake[] => STAKES.filter((s) => s <= balance);

export interface Replay {
  /** The balance shown before each bet (after any loan), and once more for the next bet. */
  before: number[];
  /** Whether the house lent chips before each bet (and before the next one). */
  loaned: boolean[];
  /** The balance right after each bet, before any loan for the next one: what a result shows. */
  afterEach: number[];
  /** The balance after the last bet. */
  after: number;
}

/** Replays a day's bets from 100, raising the balance to 10 before any bet that starts under 10. */
export function replay(bets: readonly Settled[]): Replay {
  const before: number[] = [];
  const loaned: boolean[] = [];
  const afterEach: number[] = [];
  let balance = START_CHIPS;
  for (let i = 0; i <= bets.length; i++) {
    const lend = balance < LOAN_TO;
    loaned.push(lend);
    before.push(lend ? LOAN_TO : balance);
    if (i === bets.length) break;
    balance = Math.max(0, before[i] + chipsDelta(bets[i]));
    afterEach.push(balance);
  }
  return { before, loaned, afterEach, after: balance };
}
