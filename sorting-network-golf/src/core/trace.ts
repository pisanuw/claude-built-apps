// AC-12: which failing input the board traces.
import { failingInputs, makesSwap, onesIn, type Network } from './network';

/**
 * The traced input for a network that does not sort, or null when it sorts.
 *
 * The input traced before on this hole stays if it still fails and either
 * makes some comparator swap or no failing input does. Otherwise it is the
 * first failing input in this order: those that make some comparator swap,
 * then fewest 1s, then lowest value read as a binary number with wire 1 as
 * the leftmost digit.
 */
export function chooseTraced(network: Network, n: number, previous: number | null): number | null {
  const failing = failingInputs(network, n);
  if (failing.length === 0) return null;
  const swapping = new Set(failing.filter((m) => makesSwap(network, m, n)));
  if (previous !== null && failing.includes(previous) && (swapping.has(previous) || swapping.size === 0)) return previous;
  const rank = (m: number) => [swapping.has(m) ? 0 : 1, onesIn(m), m];
  let best = failing[0];
  for (const m of failing) {
    const [a, b] = [rank(m), rank(best)];
    if (a[0] < b[0] || (a[0] === b[0] && (a[1] < b[1] || (a[1] === b[1] && a[2] < b[2])))) best = m;
  }
  return best;
}
