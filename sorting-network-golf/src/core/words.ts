// The words the play screen shows (SPEC.md, AC-3, AC-7, AC-13).

export const INSTRUCTION = 'Click one wire, then another, to join them with a comparator.';

/** "11 of 16 inputs of 0s and 1s come out wrong"; "1 of 4 ... comes out wrong". */
export function failingLine(count: number, total: number): string {
  return `${count} of ${total} inputs of 0s and 1s ${count === 1 ? 'comes' : 'come'} out wrong`;
}

/** The same line once the hole sorts. */
export function sortedLine(total: number): string {
  return `All ${total} inputs of 0s and 1s come out sorted`;
}

/** The golf name of strokes over par (AC-7). */
export function golfWord(over: number): string {
  if (over === 0) return 'Par';
  if (over === 1) return 'Bogey (+1)';
  if (over === 2) return 'Double bogey (+2)';
  // Par is a proven minimum, so this cannot be reached on the course; said plainly if it ever were.
  if (over < 0) return `${-over} under par`;
  return `+${over}`;
}

/** "Sorted in 5 strokes. Par." */
export function solvedMessage(strokes: number, par: number): string {
  return `Sorted in ${strokes} ${strokes === 1 ? 'stroke' : 'strokes'}. ${golfWord(strokes - par)}.`;
}

/** "One of them: 1 0 0 0 comes out 0 1 0 0." */
export function traceMessage(input: readonly number[], output: readonly number[]): string {
  return `One of them: ${input.join(' ')} comes out ${output.join(' ')}.`;
}

/** The hint while a wire is chosen. */
export function chosenHint(wire: number): string {
  return `Wire ${wire + 1} chosen. Now choose another wire, or press wire ${wire + 1} again or Escape to cancel.`;
}

/** "9 of 16 inputs still come out wrong" (the live region, AC-22). */
export function stillWrong(count: number, total: number): string {
  return `${count} of ${total} inputs still ${count === 1 ? 'comes' : 'come'} out wrong`;
}

/** What the live region says after the network changes (AC-22; S3-3 (d)). */
export type NetworkChange =
  | { readonly kind: 'added'; readonly a: number; readonly b: number }
  | { readonly kind: 'removed' }
  | { readonly kind: 'cleared' }
  | { readonly kind: 'restored' };

export interface HoleResult {
  readonly failing: number;
  readonly total: number;
  readonly strokes: number;
  readonly par: number;
}

export function announcement(change: NetworkChange, r: HoleResult): string {
  const sorted = r.failing === 0;
  const tail = sorted ? solvedMessage(r.strokes, r.par) : `${stillWrong(r.failing, r.total)}.`;
  switch (change.kind) {
    case 'added':
      // A comparator that sorts the hole: only the result, as AC-22 words it.
      return sorted ? tail : `Comparator ${change.a + 1}-${change.b + 1} added. ${tail}`;
    case 'removed':
      return `Comparator removed. ${tail}`;
    case 'cleared':
      return `All comparators cleared. ${r.failing} of ${r.total} inputs ${r.failing === 1 ? 'comes' : 'come'} out wrong.`;
    case 'restored':
      return `Network put back. ${tail}`;
  }
}

/** AC-19: "Real numbers, same network: 42 7 88 15 comes out 7 15 42 88." */
export function numbersMessage(input: readonly number[], output: readonly number[]): string {
  return `Real numbers, same network: ${input.join(' ')} comes out ${output.join(' ')}.`;
}

/** AC-20, the first sentence: why a solved hole is proven. */
export function proofMessage(n: number): string {
  return `${2 ** n} inputs of 0s and 1s are enough to prove this network sorts every list of ${n} numbers.`;
}

/** AC-20, the second sentence. */
export function parMessage(par: number): string {
  return `Par ${par} cannot be beaten: it is a proven minimum.`;
}
