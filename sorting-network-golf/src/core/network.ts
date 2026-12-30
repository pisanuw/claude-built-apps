// The checker: runs inputs of 0s and 1s through a network of comparators.
//
// Wires are 0-based here (wire 1 on the page is 0). An input of 0s and 1s is
// kept as a number whose bits are the wires, wire 1 the most significant bit,
// so "lowest value read as a binary number with wire 1 as the leftmost digit"
// (AC-12) is plain numeric order.

/** A comparator joins wires a < b and leaves the smaller value on wire a. */
export type Comparator = readonly [number, number];
export type Network = readonly Comparator[];

const bit = (n: number, wire: number) => 1 << (n - 1 - wire);

/** The output of one 0-1 input. */
export function runMask(network: Network, mask: number, n: number): number {
  let m = mask;
  for (const [a, b] of network) {
    const ba = bit(n, a);
    const bb = bit(n, b);
    // A 1 above a 0: swap them.
    if (m & ba && !(m & bb)) m ^= ba | bb;
  }
  return m;
}

/** No 1 above a 0: the bits read top to bottom are 0...01...1. */
export function isSortedMask(mask: number): boolean {
  return (mask & (mask + 1)) === 0;
}

/** Every 0-1 input the network does not sort, in increasing order. */
export function failingInputs(network: Network, n: number): number[] {
  const out: number[] = [];
  for (let m = 0; m < 1 << n; m++) if (!isSortedMask(runMask(network, m, n))) out.push(m);
  return out;
}

export function countFailing(network: Network, n: number): number {
  return failingInputs(network, n).length;
}

export function sorts(network: Network, n: number): boolean {
  for (let m = 0; m < 1 << n; m++) if (!isSortedMask(runMask(network, m, n))) return false;
  return true;
}

/** Whether some comparator swaps two values on this input. */
export function makesSwap(network: Network, mask: number, n: number): boolean {
  // Until the first swap the values are the input's, so each comparator reads the input itself.
  return network.some(([a, b]) => (mask & bit(n, a)) !== 0 && (mask & bit(n, b)) === 0);
}

export function maskToBits(mask: number, n: number): number[] {
  const v: number[] = [];
  for (let i = 0; i < n; i++) v.push((mask >> (n - 1 - i)) & 1);
  return v;
}

export function bitsToMask(bits: readonly number[]): number {
  return bits.reduce((m, b) => (m << 1) | (b ? 1 : 0), 0);
}

export function onesIn(mask: number): number {
  let c = 0;
  for (let m = mask; m; m &= m - 1) c++;
  return c;
}

export interface Trace {
  /** The values on every wire before the first comparator, then after each one. */
  readonly columns: readonly (readonly number[])[];
  /** For each comparator, whether it swapped. */
  readonly swaps: readonly boolean[];
  readonly output: readonly number[];
}

/** Follows one input (0s and 1s, or any numbers) through the network. */
export function trace(network: Network, input: readonly number[]): Trace {
  const v = input.slice();
  const columns: number[][] = [v.slice()];
  const swaps: boolean[] = [];
  for (const [a, b] of network) {
    const swap = v[a] > v[b];
    if (swap) [v[a], v[b]] = [v[b], v[a]];
    swaps.push(swap);
    columns.push(v.slice());
  }
  return { columns, swaps, output: v };
}

/**
 * AC-24: for each comparator, whether it does nothing: it swaps on none of the
 * 2^n inputs of 0s and 1s, run through the comparators before it. Such a
 * comparator can be removed and the network sorts exactly the same inputs.
 */
export function idleComparators(network: Network, n: number): boolean[] {
  const swapped = network.map(() => false);
  for (let mask = 0; mask < 1 << n; mask++) {
    let m = mask;
    network.forEach(([a, b], j) => {
      const ba = bit(n, a);
      const bb = bit(n, b);
      if (m & ba && !(m & bb)) {
        m ^= ba | bb;
        swapped[j] = true;
      }
    });
  }
  return swapped.map((s) => !s);
}
