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
  // Milestone 3: the deck page's other modes, the print sheet, the classroom screen and the imposter game.
  playOnScreen: 'Play on the classroom screen',
  playImposter: 'Play the imposter game',
  printCards: 'Print cards',
  backToDeck: 'Back to the deck',
  print: 'Print',
  printHelp: 'Twelve cards to a page. Print, cut along the dotted lines, and play on paper.',
  printPreview: 'Print preview',
  screenHelp: 'One big word for the whole class on a projector or a large screen. Use the buttons, or the keys written on them, or a presentation remote.',
  imposterTitle: 'The imposter game',
  imposterHelp:
    'Everyone gets the same secret word except the imposters, who do not. Pass the phone round so each player sees their word alone. Then take turns to say something about the word without saying it, and vote on who the imposter is.',
  showMyWord: 'Show my word',
  hideAndPass: 'Hide and pass on',
  passOn: 'Pass on',
  yourWord: 'Your word',
  youAreImposter: 'You are the imposter',
  autoHidden: 'Your word was hidden after 15 seconds with no action.',
  wordHidden: 'Your word was hidden while the screen was off.',
  talkTitle: 'Talk about the word',
  timeToVote: 'Time to vote',
  noTimer: 'No timer: talk, then vote.',
  reveal: 'Reveal',
  revealAsk: 'Show who the imposters were?',
  revealYes: 'Yes, show them',
  revealNo: 'Not yet',
  deckUsedUp: 'That was the last new word in this deck. "Play again" shuffles the words again.',
  noClue: 'No clue for this card',
  clueFallback: "On a card with no clue, the imposter sees the deck's title.",
  stageHeading: (title: string) => `${title}: classroom screen`,
  // Milestone 4: make a deck (the maker, the own key, the paste box) and the editor.
  makeDeck: 'Make a deck',
  makeHelp: 'Type a topic and the deck maker writes the cards, or type or paste your own list. You can change every card before you play.',
  fromTopic: 'From a topic',
  topicLabel: 'Topic',
  topicHint: 'For example: farm animals, the solar system, or this week’s spelling words.',
  languageLabel: 'Language of the cards',
  ageLabel: 'Players’ age',
  kindLabel: 'Cards',
  countLabel: 'How many cards',
  making: 'Making your deck...',
  cancel: 'Cancel',
  cancelled: 'Stopped. No deck was made.',
  tryAgain: 'Try again',
  tooLongWait: 'That took too long. Try again, or type a list.',
  topicEmpty: 'Type a topic first.',
  topicNotKidSafe: 'That topic is not kid-safe. Try another.',
  topicLink: 'Leave links and email addresses out of the topic.',
  modelRefused: 'The deck maker would not make that deck. Try another topic.',
  tooFewBack: 'Not enough good cards came back. Try a different topic.',
  notSwitchedOn: "Making decks from a topic with HintWise's allowance is not switched on yet",
  signInOrKey: 'Sign in, or use your own key, to make a deck from a topic',
  signIn: 'Sign in',
  useOwnKey: 'Use my own key',
  typeInstead: 'Type or paste a list instead',
  networkFailed: 'We could not reach the deck maker. Check your connection and try again.',
  serverError: 'The deck maker had a problem on its side (error 500). Try again.',
  upstreamError: 'The model behind the deck maker did not answer (error 502). Try again.',
  otherError: (status: number) => `The deck maker answered with an error (${status}). Try again.`,
  badReply: 'The deck maker’s answer could not be read. Try again.',
  sessionEnded: 'Your sign-in has ended. Sign in again, or use your own key.',
  keyRefused: 'Anthropic did not accept your key. Check it, or forget it and paste it again.',
  keyLimited: 'Your key’s rate limit or credit is used up for now. Try again later.',
  keyRequestRefused: 'Anthropic refused this key’s request. Check the key’s credit and its access to models, or forget it and paste another.',
  modelBusy: 'The model is busy right now. Try again in a minute.',
  ownKeyTitle: 'Your own key',
  ownKeyHelp: 'Paste an Anthropic API key to make decks with it. Decks are made straight from this browser to Anthropic, and the cost is on your key.',
  keyLabel: 'Anthropic API key',
  saveKey: 'Save key',
  forgetKey: 'Forget my key',
  keyEmpty: 'Paste a key first.',
  keySaved: (last4: string) => `Your key ending in ${last4} is saved.`,
  keyBelongs: 'This key belongs to this device: it is kept in this browser only, is sent only to Anthropic, and stays here after you sign out.',
  keyForgotten: 'Your key is forgotten on this device.',
  makingWithKey: 'Decks from a topic are made with your own key.',
  pasteTitle: 'Type or paste a list',
  pasteLabel: 'Your list: one card a line, or cards separated by commas. With two or more rows copied from a spreadsheet, the second column becomes each card’s clue.',
  useList: 'Use this list',
  pasteEmpty: 'Paste or type at least one card first.',
  startEmpty: 'Start with an empty deck',
  continueDraft: 'Open your unsaved deck',
  replacesDraft: 'Making or pasting a new deck replaces your unsaved deck.',
  editTitle: 'Edit your deck',
  backToEditor: 'Back to the editor',
  deckTitleLabel: 'Title',
  topicNoteLabel: 'Topic note (optional)',
  cardsHeading: 'Cards',
  cardLabel: (n: number) => `Card ${n}`,
  clueLabel: (n: number) => `Card ${n}'s clue`,
  removeCard: 'Remove',
  removeCardName: (n: number) => `Remove card ${n}`,
  removeMarked: 'Remove not kid-safe cards',
  undo: 'Undo',
  undoHelp: 'Undo brings back up to the last 10 removals.',
  newCardLabel: 'New card',
  newClueLabel: 'Clue for the new card (optional)',
  addCard: 'Add card',
  play: 'Play',
  moreWays: 'More ways to play',
  save: 'Save',
  share: 'Share',
  onlyInPage: 'This deck is only in this page until you save it',
  leftOut: (notes: string) => `Left out: ${notes}.`,
  removed: (n: number) => (n === 1 ? '1 card removed.' : `${n} cards removed.`),
  restored: (n: number) => (n === 1 ? '1 card back.' : `${n} cards back.`),
  madeFrom: (n: number) => `The deck maker wrote ${n} cards. Change any of them before you play.`,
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

/** The imposter game's lines (AC-36, AC-37). */
export const passToLine = (name: string) => `Pass to ${name}`;
export const startsLine = (name: string) => `${name} starts.`;
export const wordWasLine = (word: string) => `The word was ${word}`;
export const impostersLine = (names: readonly string[]) => (names.length === 1 ? `The imposter was ${names[0]}` : `The imposters were ${nameList(names)}`);

/** "4:05", a discussion timer's time left. */
export const clockLine = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** "40 cards", "1 card". */
export const cardCount = (n: number) => `${n} ${n === 1 ? 'card' : 'cards'}`;
