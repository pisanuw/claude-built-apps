import { describe, expect, it } from 'vitest';
import { bitsToMask, failingInputs, makesSwap, maskToBits, onesIn, trace, type Network } from '../src/core/network';
import { chooseTraced } from '../src/core/trace';
import { FIXTURES, pairs } from './helpers';

const bits = (text: string) => bitsToMask(text.split(' ').map(Number));

describe('the traced input (AC-12)', () => {
  it('with no previous input: the first failing input that makes a swap, then fewest 1s, then lowest value', () => {
    // No comparator: nothing swaps, so fewest 1s, then lowest value: 0 0 1 0.
    expect(chooseTraced([], 4, null)).toBe(bits('0 0 1 0'));
    // After 1-2: the swapping inputs come first; of those, 1 0 0 0 has fewest 1s.
    expect(chooseTraced(pairs('12'), 4, null)).toBe(bits('1 0 0 0'));
  });

  it('keeps the previous input while it still fails and makes a swap', () => {
    const prev = bits('1 0 0 0');
    expect(chooseTraced(pairs('12 34'), 4, prev)).toBe(prev);
    expect(chooseTraced(pairs('12 34 13'), 4, prev)).toBe(prev);
  });

  it('drops the previous input when it no longer fails', () => {
    // 12 34 13 24 sorts 1 0 0 0; the next is 0 1 1 0 (two 1s, makes 3-4 swap; 0 1 0 1 swaps nothing).
    expect(chooseTraced(pairs('12 34 13 24'), 4, bits('1 0 0 0'))).toBe(bits('0 1 1 0'));
  });

  it('drops the previous input when it makes no swap but another failing input does', () => {
    expect(chooseTraced(pairs('12'), 4, bits('0 0 1 0'))).toBe(bits('1 0 0 0'));
  });

  it('keeps a previous input that makes no swap when no failing input does', () => {
    // No comparator at all: no input swaps; 0 1 0 0 still fails, so it stays.
    expect(chooseTraced([], 4, bits('0 1 0 0'))).toBe(bits('0 1 0 0'));
    // 1-2 on 3 wires: of the failing inputs, 0 1 0 swaps nothing, but 1 0 0 does.
    expect(chooseTraced(pairs('12'), 3, bits('0 1 0'))).toBe(bits('1 0 0'));
  });

  it('is null for a network that sorts', () => {
    expect(chooseTraced(pairs(FIXTURES[4]), 4, bits('1 0 0 0'))).toBeNull();
  });

  it('matches the rule on random networks, by brute force', () => {
    let seed = 7;
    const rand = (k: number) => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed % k;
    };
    for (let round = 0; round < 300; round++) {
      const n = 3 + rand(4);
      const net: [number, number][] = [];
      for (let j = rand(10); j > 0; j--) {
        const a = rand(n - 1);
        net.push([a, a + 1 + rand(n - 1 - a)]);
      }
      const failing = failingInputs(net, n);
      const previous = rand(3) === 0 ? null : rand(1 << n);
      const got = chooseTraced(net, n, previous);
      if (!failing.length) {
        expect(got).toBeNull();
        continue;
      }
      const swaps = (m: number) => makesSwap(net, m, n);
      const anySwaps = failing.some(swaps);
      if (previous !== null && failing.includes(previous) && (swaps(previous) || !anySwaps)) {
        expect(got).toBe(previous);
        continue;
      }
      const sorted = [...failing].sort((x, y) => Number(swaps(y)) - Number(swaps(x)) || onesIn(x) - onesIn(y) || x - y);
      expect(got).toBe(sorted[0]);
    }
  });
});

describe('AC-11: hole 3, the fixture added one comparator at a time', () => {
  it('traces 0 0 1 0, then 1 0 0 0 out as 0 1 0 0 with 1-2 swapped, then 0 1 1 0 out as 0 1 0 1', () => {
    const steps = pairs(FIXTURES[4]);
    let traced: number | null = null;
    const seen: { input: number[]; output: readonly number[]; swaps: readonly boolean[] }[] = [];
    for (let k = 0; k <= steps.length; k++) {
      const net: Network = steps.slice(0, k);
      traced = chooseTraced(net, 4, traced);
      if (traced === null) break;
      const input = maskToBits(traced, 4);
      const t = trace(net, input);
      seen.push({ input, output: t.output, swaps: t.swaps });
    }
    expect(traced).toBeNull();
    expect(seen[0].input).toEqual([0, 0, 1, 0]);
    expect(seen[1]).toEqual({ input: [1, 0, 0, 0], output: [0, 1, 0, 0], swaps: [true] });
    expect(seen[4].input).toEqual([0, 1, 1, 0]);
    expect(seen[4].output).toEqual([0, 1, 0, 1]);
  });
});
