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
  // Milestone 2: the setup, tilt, the announcements and teams.
  startGame: 'Start game',
  turnOnTilt: 'Turn on tilt',
  turnOffTilt: 'Turn off tilt',
  buttonsOnly: 'Buttons only',
  tiltAndButtons: 'Tilt and buttons',
  tiltAskLater: 'Tilt was on last time. Press "Turn on tilt" to use it again.',
  noPassesLeft: 'No passes left',
  passCostNote: 'Passes cost 1 point each',
  go: 'Go',
  playAgainTeams: 'Play again with the same teams',
  newGame: 'New game',
  oneMoreRound: 'Play one more round',
  scoreboard: 'Scoreboard',
  playoff: 'Play-off',
  signInUnfinished: 'The sign-in did not finish. Try again.',
} as const;

const points = (n: number) => `${n} ${n === 1 || n === -1 ? 'point' : 'points'}`;

/** What the live region says (AC-30): never the word, and nothing for the other seconds. */
export const SAY = {
  correct: (score: number) => `Correct, ${points(score)}`,
  pass: 'Pass',
  paused: 'Paused',
  secondsLeft: (n: number) => `${n} seconds left`,
  end: (reason: 'time' | 'deck', correct: number, passed: number) =>
    `${reason === 'deck' ? MESSAGES.deckDone : MESSAGES.timeUp}. ${correct} correct, ${passed} passed`,
} as const;

/** "Red is up next", the between-rounds line (AC-33). */
export const upNextLine = (name: string) => `${name} is up next`;
/** "Red is playing", above the word in a team round. */
export const playingLine = (name: string) => `${name} is playing`;

/** "Red", "Red and Blue", "Red, Blue and Team 3". */
export function nameList(names: readonly string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** The final screen's line (AC-32, AC-33). */
export const winnerLine = (names: readonly string[], playoff = false) =>
  names.length === 1 ? `${names[0]} wins${playoff ? ' the play-off' : ''}` : `A tie between ${nameList(names)}`;

/** "Score: 3", the results' score with the pass cost taken off. */
export const scoreLine = (n: number) => `Score: ${n}`;

/** "Correct: 2", the results' count lines (AC-5). */
export const countLine = (label: 'Correct' | 'Passed', n: number) => `${label}: ${n}`;

/** "40 cards", "1 card". */
export const cardCount = (n: number) => `${n} ${n === 1 ? 'card' : 'cards'}`;
