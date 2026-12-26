/**
 * The words on the screen, in one file (SPEC section 4; AC-35 gathers the states here in milestone 6). Numbers that
 * the engine computes are passed in; numbers the spec fixes (par 118, the average of about 80) are written here.
 */

export const APP_NAME = 'Worst Case Workshop';

export const LEDE = 'Make quicksort work hard: swap two cards to raise the count. Beat 118.';
export const TARGETS = 'Average shuffle: about 80 · Par, the adversary: 118';

/** Every count of 20 cards is far above 1, so the unit is always plural. */
export const COUNT_UNIT = 'comparisons';
export const countText = (n: number): string => `${n} ${COUNT_UNIT}`;
export const bestText = (n: number): string => `Your best: ${n}`;

/** The change line under the count, against the count before. */
export function changeText(before: number, after: number): string {
  if (after > before) return `Up ${after - before}`;
  if (after < before) return `Down ${before - after}`;
  return 'No change';
}

/** The tail of a live-region sentence: "up M", "down M" or "no change". */
export function deltaWords(before: number, after: number): string {
  if (after > before) return `up ${after - before}`;
  if (after < before) return `down ${before - after}`;
  return 'no change';
}

/** AC-7: said after a swap. */
export const swappedSaid = (a: number, b: number, before: number, after: number): string =>
  `Swapped ${a} and ${b}. ${countText(after)}, ${deltaWords(before, after)}.`;

/** Said after a button or a load (D-9). */
export const changedSaid = (what: string, before: number, after: number): string => `${what} ${countText(after)}, ${deltaWords(before, after)}.`;

export const SAID = {
  sorted: 'Cards sorted.',
  reversed: 'Cards reversed.',
  shuffled: 'Cards shuffled.',
  undone: 'Last change undone.',
  best: 'Your best arrangement is on the cards.',
} as const;

export const BUTTONS = {
  sorted: 'Sorted',
  reversed: 'Reversed',
  shuffle: 'Shuffle',
  undo: 'Undo',
  showBest: 'Show it',
} as const;

export const CARDS_GROUP = 'Cards';
export const CARDS_KEYS =
  'Left and Right move one card, Up and Down one row, Home and End to the first and last card. Enter or Space picks a card; pick a second card to swap the two. Escape clears the pick.';
export const cardName = (value: number, place: number, of: number): string => `Card ${value}, place ${place} of ${of}`;

export const HOW_IT_WORKS = 'How it works';

export const ABOUT_TITLE = 'About';
export const WHAT_IS_STORED = 'What is stored';
export const BACK_TO_WORKSHOP = 'Back to the workshop';
