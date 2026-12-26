import { describe, expect, it } from 'vitest';
import { HOLES } from '../src/core/course';
import {
  bitsToMask,
  countFailing,
  failingInputs,
  isSortedMask,
  makesSwap,
  maskToBits,
  onesIn,
  runMask,
  sorts,
  trace,
} from '../src/core/network';
import { FIXTURES, bubble, pairs } from './helpers';

describe('the checker (AC-1)', () => {
  it('with no comparator, reports 2^n - n - 1 failing inputs for 2 to 8 wires', () => {
    const counts = [2, 3, 4, 5, 6, 7, 8].map((n) => countFailing([], n));
    expect(counts).toEqual([1, 4, 11, 26, 57, 120, 247]);
    for (let n = 2; n <= 8; n++) expect(countFailing([], n)).toBe(2 ** n - n - 1);
  });

  it('reports 0 for each fixture network of section 2, which has exactly par comparators', () => {
    for (const hole of HOLES) {
      const net = pairs(FIXTURES[hole.wires]);
      expect(net).toHaveLength(hole.par);
      expect(countFailing(net, hole.wires), `${hole.wires} wires`).toBe(0);
      expect(sorts(net, hole.wires)).toBe(true);
    }
  });

  it('a fixture missing its last comparator does not sort', () => {
    for (let n = 2; n <= 8; n++) {
      const net = pairs(FIXTURES[n]).slice(0, -1);
      expect(sorts(net, n)).toBe(false);
      expect(countFailing(net, n)).toBeGreaterThan(0);
    }
  });

  it('bubble sort sorts every size', () => {
    for (let n = 2; n <= 8; n++) expect(sorts(bubble(n), n)).toBe(true);
  });

  it('agrees with sorting real numbers: a network sorts every list exactly when it sorts every 0-1 list', () => {
    // 4 wires, every permutation of 1..4, through a sorting and a non-sorting network.
    const perms: number[][] = [];
    const permute = (rest: number[], acc: number[]) => {
      if (!rest.length) perms.push(acc);
      rest.forEach((x, i) => permute([...rest.slice(0, i), ...rest.slice(i + 1)], [...acc, x]));
    };
    permute([1, 2, 3, 4], []);
    for (const [text, sorted] of [[FIXTURES[4], true], ['12 34 13 24', false]] as const) {
      const net = pairs(text);
      const allSorted = perms.every((p) => trace(net, p).output.join() === '1,2,3,4');
      expect(allSorted).toBe(sorted);
      expect(sorts(net, 4)).toBe(sorted);
    }
  });
});

describe('the pieces of the checker', () => {
  it('reads an input with wire 1 as the leftmost binary digit', () => {
    expect(maskToBits(0b0010, 4)).toEqual([0, 0, 1, 0]);
    expect(bitsToMask([1, 0, 0, 0])).toBe(8);
    for (let m = 0; m < 64; m++) expect(bitsToMask(maskToBits(m, 6))).toBe(m);
  });

  it('a sorted output has no 1 above a 0', () => {
    expect([0b0000, 0b0001, 0b0011, 0b0111, 0b1111].every(isSortedMask)).toBe(true);
    expect([0b1000, 0b0100, 0b0101, 0b0110, 0b1110].some(isSortedMask)).toBe(false);
  });

  it('a comparator leaves the smaller value on its upper wire', () => {
    expect(runMask(pairs('12'), 0b10, 2)).toBe(0b01);
    expect(runMask(pairs('12'), 0b01, 2)).toBe(0b01);
    expect(runMask(pairs('13'), 0b100, 3)).toBe(0b001);
    expect(trace(pairs('12'), [9, 4]).output).toEqual([4, 9]);
  });

  it('lists failing inputs in increasing order', () => {
    expect(failingInputs([], 3)).toEqual([0b010, 0b100, 0b101, 0b110]);
  });

  it('counts 1s', () => {
    expect([0, 1, 0b1011, 255].map(onesIn)).toEqual([0, 1, 3, 8]);
  });

  it('tells whether an input makes some comparator swap', () => {
    const net = pairs('12 34');
    expect(makesSwap(net, 0b1000, 4)).toBe(true);
    expect(makesSwap(net, 0b0010, 4)).toBe(true);
    expect(makesSwap(net, 0b0101, 4)).toBe(false);
    expect(makesSwap([], 0b1000, 4)).toBe(false);
  });

  it('traces every column and marks each swap', () => {
    const t = trace(pairs('12 34 13'), [1, 0, 0, 0]);
    expect(t.columns).toEqual([
      [1, 0, 0, 0],
      [0, 1, 0, 0],
      [0, 1, 0, 0],
      [0, 1, 0, 0],
    ]);
    expect(t.swaps).toEqual([true, false, false]);
    expect(t.output).toEqual([0, 1, 0, 0]);
  });
});
