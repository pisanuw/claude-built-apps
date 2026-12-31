/**
 * The words on the screen, in one file (SPEC section 4; AC-35 gathers the states here in milestone 6). Numbers that
 * the engine computes are passed in; numbers the spec fixes (par 118, the average of about 80) are written here.
 */

export const APP_NAME = 'Worst Case Workshop';

export const LEDE = 'Make quicksort work hard: swap two cards to raise the count. Beat 118.';
export const TARGETS = 'Average shuffle: about 80 · Par, the adversary: 118';
/** The words of the target line that link to the adversary's page, in the phone's first screen. */
export const TARGETS_LINK = 'the adversary';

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

/** Said when a button leaves the cards as they were (acceptance/m1.md: "Show it" was silent then; D-4, D-61). */
export const ALREADY = {
  sorted: 'The cards are already sorted.',
  reversed: 'The cards are already reversed.',
  best: 'Your best is already on the cards.',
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
/** The name of each screen's row of links at the bottom. */
export const NAV_MORE = 'More';

export const ABOUT_TITLE = 'About';
/** AC-43 (launch, CR-3): who the app is for, directly under About's heading, before "How it counts". */
export const ABOUT_FOR_WHOM =
  'Worst Case Workshop is for anyone who likes a puzzle; you need no programming background. In a class on sorting, students can try to beat an average shuffle and then par, and a teacher can use "Watch the adversary" to show an input that is decided only when the sort forces it.';
export const WHAT_IS_STORED = 'What is stored';
export const BACK_TO_WORKSHOP = 'Back to the workshop';

// ---- Milestone 2 ------------------------------------------------------------------------------------------------

/** AC-19: the target line, which adds the most possible once the best reaches par. */
export const MOST_POSSIBLE = 'The most possible: 127';
export const targetsText = (best: number): string => (best >= 118 ? `${TARGETS} · ${MOST_POSSIBLE}` : TARGETS);

/** AC-19: the sentence for the highest rung the best has reached; none below 81. */
export function rungText(best: number): string {
  if (best >= 127) return '127: the most this sort can do with 20 cards. Nobody can beat it.';
  if (best >= 119) return 'You beat the adversary.';
  if (best === 118) return 'Par. You matched the adversary.';
  if (best >= 95) return 'Only about 1 shuffle in 100 does this well.';
  if (best >= 81) return 'Better than an average shuffle.';
  return '';
}

/** AC-18: the workings panel. */
export const WORKINGS = {
  title: 'Where the comparisons go',
  lede: 'A call costs most later on when one side gets nearly everything.',
  listName: 'Calls of the sort, in order',
} as const;
export const costText = (choosing: number, splitting: number): string =>
  `choosing the pivot ${choosing} + splitting ${splitting} = ${choosing + splitting}`;
export const sidesText = (smaller: number, larger: number): string => `${smaller} smaller, ${larger} larger`;
/** The pivot in words, so it is not told by colour alone. */
export const pivotWords = (pivot: number, candidates: number[]): string =>
  candidates.length === 3
    ? `pivot ${pivot}, the median of ${candidates[0]}, ${candidates[1]} and ${candidates[2]}`
    : `pivot ${pivot}, the second card`;

/** AC-21: Copy link. */
export const COPY = {
  button: 'Copy link',
  copied: 'Link copied',
  fieldLabel: 'Link to these cards',
  refused: 'Copying was not allowed here. The link is selected below: copy it from there.',
} as const;

/** AC-22: a link opened. */
export const linkOpened = (count: number): string => `Opened from a link: ${count} comparisons. Can you beat it?`;
export const BAD_LINK = 'That link does not hold an arrangement of the 20 cards.';

/** AC-23: About's "How it counts" and the spoiler. */
export const HOW_IT_COUNTS = {
  title: 'How it counts',
  intro: 'The page sorts the cards with quicksort, written this way:',
  steps: [
    'A list of fewer than two cards is already sorted, with no comparisons.',
    'Choose a pivot. With two cards it is the second card. With three or more it is the median of the first, the middle and the last card, which takes two or three comparisons.',
    'Go through the other cards in order. Each card smaller than the pivot goes to the left side and every other card to the right side, and each side keeps the order its cards had. That is one comparison for each card.',
    'Sort the left side, then the right side, in the same way. The pivot goes between them.',
  ],
  comparison:
    'A comparison is one question: is this card smaller than that one? The count is every comparison of one sort, the ones that choose the pivots included.',
  textbooks:
    'Textbooks also print versions of quicksort that rearrange the cards in place. They choose and split differently, so they count differently: the numbers here are for this version only.',
  citation:
    'The adversary comes from M. Douglas McIlroy, "A Killer Adversary for Quicksort", Software: Practice and Experience 29(4), 1999.',
} as const;

export const SPOILER = {
  title: 'Spoiler: the most possible',
  argument: [
    'With three or more cards the pivot is the median of three cards, so it is never the smallest or the largest: each side gets at most all the cards but two.',
    'Choosing the pivot costs at most 3 comparisons and splitting costs one less than the number of cards, so a call on n cards costs at most n + 2.',
    'The most for n cards is therefore n + 2 plus the most for the n - 2 cards on the big side, when the other side holds just one card. For 20 cards, with the last call on two cards costing 1:',
  ],
  sum: '22 + 20 + 18 + 16 + 14 + 12 + 10 + 8 + 6 + 1 = 127',
  check: 'A test tries every split for every size up to 1,000.',
  button: 'Show an arrangement that does it',
} as const;

// ---- Milestone 3 ------------------------------------------------------------------------------------------------

/** AC-24 to AC-27: the adversary's page, and the line its cards leave in the workshop. */
export const ADVERSARY = {
  link: 'Watch the adversary',
  title: 'The adversary',
  intro: 'The sort below runs on 20 blank cards. Each time it compares two cards, the adversary answers, and it picks numbers only when it has to.',
  start: 'The adversary has not picked any numbers yet. It gives a card a number only when the sort compares two blank cards.',
  cardsName: 'Places',
  next: 'Next comparison',
  play: 'Play',
  pause: 'Pause',
  skip: 'Skip to the end',
  again: 'Start again',
  use: 'Use these cards',
  wrote: 'That is the input it wrote. Sort it again and you get the same 118.',
  note: "This is the adversary's arrangement. One swap can beat it.",
} as const;

/** The adversary's page counts from 0, so it also shows 1: "1 comparison". */
export const unitFor = (n: number): string => (n === 1 ? 'comparison' : COUNT_UNIT);

/** One comparison of the adversary's run (AC-25), from the two places, what they held before and the answer. */
export function stepSaid(step: { a: number; b: number; before: [number, number]; given: { place: number; number: number } | null; smaller: number }): string {
  const asked = `Place ${step.a} or place ${step.b}?`;
  if (step.given) return `${asked} Both blank: place ${step.given.place} gets ${step.given.number}, so place ${step.given.place} is smaller.`;
  const [x, y] = step.before;
  if (x === 0 || y === 0) return `${asked} Place ${x === 0 ? step.a : step.b} is blank, so it counts as larger: place ${step.smaller} is smaller.`;
  return `${asked} ${x} and ${y}: place ${step.smaller} is smaller.`;
}

/** AC-26: a place still blank when the sort ends; `last` is the number of cards. */
export const neverGiven = (number: number, last: number): string =>
  number === last
    ? `Never given a number during the sort: it gets the last number, ${number}.`
    : `Never given a number during the sort: it gets the next number, ${number}.`;

/** A line under the places at the end, for a place still blank when the sort ended (AC-26). */
export const lateLine = (place: number, number: number, last: number): string => `Place ${place}. ${neverGiven(number, last)}`;

/** What a card of the adversary's page says to a screen reader (its "?" and number are drawn, not read). */
export const placeName = (place: number, value: number, compared: boolean, late = ''): string =>
  `Place ${place}: ${value === 0 ? 'blank' : value}${compared ? ', just compared' : ''}${late ? `. ${late}` : ''}`;

/** Said when Play is paused, and at the end (AC-26: during Play the live region speaks only then). */
export const pausedSaid = (count: number, last: string): string => `Paused after ${count} ${unitFor(count)}. ${last}`;
export const endSaid = (count: number, never: string[]): string => [`The sort is done: ${count} comparisons.`, ...never, ADVERSARY.wrote].join(' ');

// ---- Milestone 4 ------------------------------------------------------------------------------------------------

/** Counts and sizes on the size page, with thousands grouped: "250,998", "1,000 cards". */
export const formatCount = (n: number): string => n.toLocaleString('en-US');
export const cardsText = (n: number): string => `${formatCount(n)} cards`;

/** AC-28, AC-29: the size page. */
export const SCALE = {
  link: 'What happens with 1,000 cards?',
  title: 'What happens with 1,000 cards?',
  slider: 'Size',
  sizeColumn: 'Cards',
  columns: ['Sorted', 'Average of 200 shuffles', 'Adversary', 'Most possible'],
  tableName: 'Comparisons at this size',
  allTableName: 'Comparisons at every size',
  chartName: 'Comparisons at each size, on a logarithmic scale. The numbers are in the table "Comparisons at every size".',
  yTitle: 'Comparisons (log scale)',
  xTitle: 'Cards',
  caption: 'At this scale the adversary and the most possible nearly coincide.',
  dotTitle: "The adversary's arrangement",
  place: 'Place',
  number: 'Number',
} as const;

export const ratioText = (x: string): string => `The adversary costs ${x} times as much as sorted order.`;
export const dotName = (n: number): string => `Dot plot of the adversary's arrangement for ${cardsText(n)}: place across, number up.`;

/** AC-29: the dot plot's description, its brackets filled from n. */
export const dotDescription = (n: number): string =>
  `Place 1 holds 1, places 2 to ${formatCount(n / 2 - 1)} hold the even numbers 4 to ${formatCount(n - 2)}, place ${formatCount(n / 2)} holds 2, places ${formatCount(n / 2 + 1)} to ${formatCount(n - 2)} hold 3 and the odd numbers to ${formatCount(n - 3)}, and the last two places hold ${formatCount(n)} and ${formatCount(n - 1)}.`;

// ---- Milestone 5 ------------------------------------------------------------------------------------------------

/** AC-30 to AC-33: "Saved arrangements" and the account's own buttons; section 4's states table. */
export const SAVED = {
  title: 'Saved arrangements',
  save: 'Save',
  load: 'Load',
  delete: 'Delete',
  inBrowser: 'Kept in this browser.',
  inAccount: 'Kept in your account.',
  empty: 'Nothing saved yet. Press Save to keep the cards as they are now.',
  saved: 'Saved.',
  duplicate: 'Already saved.',
  limit: 'You have 50 saved arrangements. Delete one first.',
  deleted: 'Deleted.',
  loading: 'Loading your saved arrangements...',
  loadError: 'Could not load your saved arrangements. Try again.',
  tryAgain: 'Try again',
  writeError: 'That did not save. Try again.',
  confirmDelete: 'Delete this saved arrangement?',
  copy: "Copy this browser's saved arrangements to my account",
  download: 'Download my data',
  downloadError: 'Could not download your data. Try again.',
  downloaded: 'Your data is downloaded.',
  deleteAll: 'Delete all my data',
  confirmDeleteAll:
    'Delete all your data? This removes the arrangements saved to your account and your visit record, then the arrangements saved in this browser. Your cards on screen and your best stay.',
  deleteAllError: 'Could not delete your saved data. Nothing in this browser was removed. Try again.',
  deletedAll: 'Your saved arrangements and your visit record are deleted, and so are the arrangements saved in this browser.',
  /** R5.1-2: the account's data went, but the write that empties this browser's list failed. */
  deletedAllBrowserKept: 'Your saved arrangements and your visit record are deleted. The arrangements saved in this browser could not be removed. Try again.',
  working: 'Working...',
  fileName: 'worst-case-workshop-my-data.json',
} as const;

/** AC-32: what "Copy this browser's saved arrangements to my account" did. */
export const copiedText = (added: number, leftOut: number): string =>
  `Copied to your account: ${added} added, ${leftOut} left out${leftOut > 0 ? ' (an account keeps at most 50)' : ''}. The copies in this browser stay.`;

/** A date on the page: "27 December 2026". */
export const dateText = (iso: string): string => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));
/** A time on the admin page: "27 Dec 2026, 10:05". */
export const dateTimeText = (iso: string): string =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));

/** Said when "Load" puts a saved arrangement on the cards. */
export const LOADED_SAVED = 'Saved arrangement loaded.';

/** AC-34: the admin page. */
export const ADMIN = {
  link: 'Admin',
  title: 'People who signed in',
  notFound: 'Not found',
  notFoundText: 'There is no page at this address.',
  loading: 'Loading people...',
  empty: 'Nobody has signed in yet.',
  error: 'Could not load the list.',
  tryAgain: 'Try again',
  columns: ['Email', 'Name', 'First seen', 'Last seen', 'Saved', 'Highest count'],
  tableName: 'People who signed in, newest first',
} as const;
