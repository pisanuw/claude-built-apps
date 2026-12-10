import { describe, expect, it } from 'vitest';
import { agree, count } from '../src/core/words';

describe('count and agree', () => {
  it('uses the singular for exactly one and the plural otherwise', () => {
    expect([0, 1, 2].map((n) => count(n, 'line'))).toEqual(['0 lines', '1 line', '2 lines']);
    expect([1, 2].map((n) => count(n, 'bonus', 'bonuses'))).toEqual(['1 bonus', '2 bonuses']);
    expect([0, 1, 2].map((n) => agree(n, 'was', 'were'))).toEqual(['were', 'was', 'were']);
  });
});
