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
