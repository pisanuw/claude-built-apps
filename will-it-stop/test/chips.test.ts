/** AC-7: the chips, as a table of cases. */
import { describe, expect, it } from 'vitest';
import { allowedStakes, chipsDelta, replay, START_CHIPS } from '../src/core/chips';
import { CHIP_CASES } from './chip-cases';

describe('AC-7 chips', () => {
  it('the day starts with 100', () => {
    expect(START_CHIPS).toBe(100);
    expect(replay([])).toEqual({ before: [100], loaned: [false], afterEach: [], after: 100 });
  });

  it.each(CHIP_CASES.map((c) => [c.name, c] as const))('%s', (_, c) => {
    const r = replay(c.bets.map(([stake, correct]) => ({ stake, correct })));
    expect(r.before).toEqual(c.before);
    expect(r.loaned).toEqual(c.loaned);
    expect(r.afterEach).toEqual(c.afterEach);
    expect(r.after).toBe(c.after);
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
