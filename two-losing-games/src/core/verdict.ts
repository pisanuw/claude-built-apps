/**
 * The verdict and the drift as shown (SPEC section 3): both come from one rounding to tenths, so the word never
 * disagrees with the number beside it. A drift that shows as 0.0 has no sign.
 */

export type Verdict = 'Climbs' | 'Sinks' | 'Barely moves';

/** The drift in tenths, rounded half away from zero. */
function tenths(drift: number): number {
  const t = Math.round(Math.abs(drift) * 10);
  return drift < 0 ? -t : t;
}

/** "+57.4", "-10.0", "0.0". */
export function formatDrift(drift: number): string {
  const t = tenths(drift);
  const text = (Math.abs(t) / 10).toFixed(1);
  if (t === 0) return text;
  return t > 0 ? `+${text}` : `-${text}`;
}

export function verdictOf(drift: number): Verdict {
  const t = tenths(drift);
  if (t >= 10) return 'Climbs';
  if (t <= -10) return 'Sinks';
  return 'Barely moves';
}

/** A share 0 to 1 as a percentage with one decimal: 0.3068 gives "30.7". */
export function formatPercent(share: number): string {
  return (Math.round(share * 1000) / 10).toFixed(1);
}

/** A whole number with a thousands comma: 1000 gives "1,000". */
export function formatWhole(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

/** AC-9: the run's luck went against its exact verdict. */
export function luckHides(verdict: Verdict, averageShown: number): boolean {
  return (verdict === 'Climbs' && averageShown <= 100) || (verdict === 'Sinks' && averageShown >= 100);
}

export const LUCK_SENTENCE = "The drift is small; this run's luck hides it.";
