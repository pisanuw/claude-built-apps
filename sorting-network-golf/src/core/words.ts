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
  | { readonly kind: 'restored' }
  /** Undo of a "Remove": the comparator returns to its place (S3-3 (d)). */
  | { readonly kind: 'put-back'; readonly a: number; readonly b: number };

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
    case 'put-back':
      return `Comparator ${change.a + 1}-${change.b + 1} put back. ${tail}`;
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

// ---- Milestone 3: the comparator list, the scorecard and saved progress ----

/** The heading of the list under the board (AC-23). */
export const LIST_HEADING = 'Comparators';
/** The list with no comparator: its heading stays (S3-3 (b)). */
export const LIST_EMPTY = 'No comparator on this hole yet.';

/** "1. wires 1 and 3" (AC-23); index and wires 0-based. */
export function comparatorRow(index: number, a: number, b: number): string {
  return `${index + 1}. wires ${a + 1} and ${b + 1}`;
}

/** The accessible name of a row's "Remove" button: it starts with the visible word. */
export function removeLabel(index: number, a: number, b: number): string {
  return `Remove comparator ${index + 1}, wires ${a + 1} and ${b + 1}`;
}

/** AC-24: the row of a comparator that swaps on no input. */
export const IDLE_NOTE = 'Does nothing: remove it';

/** AC-25. */
export const NO_HOLE_SOLVED = 'No hole solved yet.';

/** AC-25's totals: "2 of 7 holes, 3 over par", or "..., at par" (as AC-30's card text says it). */
export function totalsLine(solved: number, holes: number, over: number): string {
  return `${solved} of ${holes} holes, ${over === 0 ? 'at par' : `${over} over par`}`;
}

/** AC-27. */
export const STORAGE_BLOCKED = 'Progress is not being saved in this browser.';
export const STORAGE_UNREADABLE = 'Saved progress could not be read, so you start fresh.';

/** AC-28: the in-page question. */
export const RESET_BUTTON = 'Reset all progress';
export const RESET_QUESTION = 'Reset all progress? Every hole is emptied and your scorecard starts again. This cannot be undone.';

// ---- Milestone 4: the card link and their card ----

/** AC-30. */
export const COPY_LINK = 'Copy link';
export const SHARE_NEEDS_SOLVE = 'Solve a hole to share your card.';
export const LINK_COPIED = 'Link copied.';
/** The label of the read-only field shown when the clipboard refuses (AC-30). */
export const COPY_BY_HAND = 'The browser would not copy it. Copy this text and link:';

/** AC-30: "Sorting Network Golf: 2 of 7 holes, at par" (or "3 over par"); the link follows it. */
export function shareText(solved: number, holes: number, over: number): string {
  return `Sorting Network Golf: ${totalsLine(solved, holes, over)}`;
}

/** AC-31. */
export const THEIR_CARD = 'Their card';
export const THEIR_CARD_NOTE = 'A friend\'s scores on the course. This page checked every network in the link again: each one sorts every input, and the strokes are counted from it.';
export const PLAY_THE_COURSE = 'Play the course';
export const THEIR_NETWORKS = 'Their networks';

/** AC-31: the button that shows one of their networks. */
export function showNetworkLabel(hole: number): string {
  return `Show their network (spoils hole ${hole})`;
}

/** AC-31: one of their networks, shown after the button: "Hole 3, 5 strokes: 1-2, 3-4, 1-3, 2-4, 2-3." */
export function theirNetwork(hole: number, network: readonly (readonly [number, number])[]): string {
  const strokes = `${network.length} ${network.length === 1 ? 'stroke' : 'strokes'}`;
  return `Hole ${hole}, ${strokes}: ${network.map(([a, b]) => `${a + 1}-${b + 1}`).join(', ')}.`;
}

/** AC-32. */
export const INVALID_CARD = 'This link is not a valid scorecard.';
export const INVALID_CARD_NOTE = 'It may have been cut short or changed. The course is open to play.';

/** AC-38: an error while the screen is drawn. */
export const SOMETHING_WRONG = 'Something went wrong. Reload the page.';

/** CR-5: the names of the boxes that scroll outside the board, said when the keyboard reaches them. */
export const SCORECARD_TABLE = 'Scorecard table';
export const THEIR_SCORES_TABLE = 'Their scores table';
export function theirNetworkBox(hole: number): string {
  return `Their network for hole ${hole}`;
}
