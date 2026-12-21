/**
 * The page's sentences, in one file, so a screen's empty, loading and error words are not scattered (AC-78 lists
 * them screen by screen in milestone 6). Milestone 1 has the words of the screens it draws.
 */
export const MESSAGES = {
  appName: 'Share-a-Deck',
  tagline: 'Kid-safe guessing-game decks: pick a deck, hold up the phone, and guess the word before the time runs out.',
  starterHeading: 'Starter decks',
  notFoundTitle: 'That page is not here',
  backToDecks: 'Back to the decks',
  playOnPhone: 'Play on a phone',
  startRound: 'Start round',
  correct: 'Correct',
  pass: 'Pass',
  paused: 'Paused',
  resume: 'Resume',
  playAgain: 'Play again',
  chooseAnother: 'Choose another deck',
  tooFewCards: 'This deck has too few cards to play',
  roundHelp: 'Hold the phone up so the others can see the word. They give clues; you guess. Press Correct or Pass.',
  timeUp: 'Time is up',
  deckDone: 'You went through the whole deck',
} as const;

/** "Correct: 2", the results' count lines (AC-5). */
export const countLine = (label: 'Correct' | 'Passed', n: number) => `${label}: ${n}`;

/** "40 cards", "1 card". */
export const cardCount = (n: number) => `${n} ${n === 1 ? 'card' : 'cards'}`;
