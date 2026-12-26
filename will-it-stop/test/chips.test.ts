/** AC-7: the chips, as a table of cases. */
import { describe, expect, it } from 'vitest';
import { allowedStakes, chipsDelta, replay, START_CHIPS } from '../src/core/chips';

describe('AC-7 chips', () => {
  it('the day starts with 100', () => {
    expect(START_CHIPS).toBe(100);
    expect(replay([])).toEqual({ before: [100], loaned: [false], after: 100 });
  });

  it.each([
    // bets (stake, right?), the balances shown before each bet and the next, the loans, the end
    ['a right call adds the stake', [[10, true]], [100, 110], [false, false], 110],
    ['a wrong call takes it', [[25, false]], [100, 75], [false, false], 75],
    ['50 right, 50 wrong, 25 right', [[50, true], [50, false], [25, true]], [100, 150, 100, 125], [false, false, false, false], 125],
    ['two losses of 50 empty the day; the house lends 10 before the next bet', [[50, false], [50, false]], [100, 50, 10], [false, false, true], 0],
    ['after the loan, a right 10 makes 20', [[50, false], [50, false], [10, true]], [100, 50, 10, 20], [false, false, true, false], 20],
    ['a loan, then a loss of 10: lent again', [[50, false], [50, false], [10, false]], [100, 50, 10, 10], [false, false, true, true], 0],
    ['under 10 but not 0: 5 becomes 10', [[25, false], [25, false], [25, false], [10, false], [10, false]], [100, 75, 50, 25, 15, 10], [false, false, false, false, false, true], 5],
  ] as [string, [number, boolean][], number[], boolean[], number][])('%s', (_, bets, before, loaned, after) => {
    const r = replay(bets.map(([stake, correct]) => ({ stake, correct })));
    expect(r.before).toEqual(before);
    expect(r.loaned).toEqual(loaned);
    expect(r.after).toBe(after);
  });

  it('AC-41 example: lose 50, lose 50, the loan, win 10 with the bonus: 30', () => {
    const r = replay([
      { stake: 50, correct: false },
      { stake: 50, correct: false },
      { stake: 10, correct: true, bonusCorrect: true },
    ]);
    expect(r.after).toBe(30);
    expect(chipsDelta({ stake: 25, correct: false, bonusCorrect: true })).toBe(-25);
    expect(chipsDelta({ stake: 50, correct: true, bonusCorrect: true })).toBe(60);
  });

  it('a stake above the balance is not allowed', () => {
    expect(allowedStakes(100)).toEqual([10, 25, 50]);
    expect(allowedStakes(49)).toEqual([10, 25]);
    expect(allowedStakes(25)).toEqual([10, 25]);
    expect(allowedStakes(10)).toEqual([10]);
  });
});
