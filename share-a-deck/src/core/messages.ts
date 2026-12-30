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
  forgetKeyAsk: 'Forget your key?',
  forgetKeyWhat: 'Anthropic shows a key only once. If you have no copy of it, you will need to make a new key to use this again.',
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
  // Milestone 5a: the adult confirmation, saving, My decks, the sign-in path, My data.
  myDecks: 'My decks',
  myData: 'My data',
  adultsOnly: 'Accounts are for adults who save and share decks. Children should not sign in: they play without an account.',
  adultAsk: 'Accounts are for adults. Are you 18 or older?',
  adultCheck: 'I am 18 or older',
  adultConfirm: 'Confirm and save',
  adultTick: 'Tick "I am 18 or older" to go on, or press Cancel.',
  signInToSave: 'Sign in to save your deck. It stays in this tab while you sign in, and is saved when you are back.',
  /** Observation 3 of m6's acceptance: a waiting Share asks "Share this deck?" after the sign-in, so it promises no save. */
  signInToShare: 'Sign in to share your deck. It stays in this tab while you sign in, and you are asked whether to share it when you are back.',
  saving: 'Saving...',
  saved: 'Saved to My decks.',
  savedChanges: 'Your changes are saved.',
  changesShow: 'Changes show on your link right away',
  saveToPlay: 'Save your changes to play them.',
  checkingSignIn: 'Checking your sign-in...',
  sharedNow: 'Shared. Anyone with the link can play this deck without signing in.',
  shareLinkLabel: 'Link to share',
  copyLink: 'Copy link',
  copied: 'The link is copied.',
  copyByHand: 'Copy the selected link by hand (Ctrl+C or Command+C).',
  stopSharing: 'Stop sharing',
  stopSharingAsk: 'Stop sharing this deck? The old link will stop working, and sharing again makes a new link.',
  stopped: 'Sharing stopped. The old link no longer works.',
  mineHeading: 'My decks',
  mineSignedOut: 'Sign in to see your saved decks',
  mineLoading: 'Loading your decks...',
  mineEmpty: 'No decks yet',
  mineFailed: 'We could not load your decks. Check your connection and try again.',
  edit: 'Edit',
  duplicate: 'Duplicate',
  deleteDeck: 'Delete deck',
  deleteAsk: (title: string) => `Delete "${title}"? This cannot be undone.`,
  deletedDeck: (title: string) => `Deleted ${title}.`,
  duplicated: (title: string) => `Made ${title}.`,
  sharedState: 'Shared',
  notSharedState: 'Not shared',
  hiddenState: 'Hidden',
  lastChanged: (when: string) => `Last changed ${when}`,
  untitled: 'Untitled deck',
  deckNotYours: 'This deck is not in your decks',
  loadingDeck: 'Loading your deck...',
  openingDeck: 'Opening the deck...',
  deckFailed: 'We could not open the deck',
  backToMine: 'Back to My decks',
  dataHeading: 'My data',
  dataHelp: 'Download every deck you saved as one file, or delete them all. Deleting your account deletes your decks too.',
  dataSignedOut: 'Sign in to download or delete your saved decks.',
  downloadDecks: 'Download my decks',
  downloaded: 'Your decks are downloaded as share-a-deck-decks.json.',
  deleteAll: 'Delete all my decks',
  deleteAllAsk: 'Delete every deck you saved? Shared links stop working. This cannot be undone.',
  typeDelete: 'Type DELETE to confirm',
  typeDeleteFirst: 'Type DELETE in capitals to confirm.',
  deletedCount: (n: number) => (n === 1 ? '1 deck deleted.' : `${n} decks deleted.`),
  dataFailed: 'We could not reach your data. Check your connection and try again.',
  // AC-78: My data's empty and loading states, and the editor's empty one.
  dataLoading: 'Getting your decks...',
  dataEmpty: 'You have no saved decks yet, so the file holds none.',
  editorEmpty: 'No cards yet. Type a card below and press Add card.',
  // Milestone 5b: the shared page, report, Make my own copy, plays counted, the admin panel.
  // AC-87: Share is a public action, so it asks first, and says what anyone with the link will see (AC-63).
  shareAsk: 'Share this deck?',
  shareConfirm: 'Share deck',
  /** The top-tier recheck (fix 3): Stop sharing and deleting do not reach a copy someone made. */
  shareCopies: 'A signed-in adult with the link can also keep their own copy with Make my own copy; that copy is theirs, and it stays after you stop sharing or delete your deck.',
  shareWhat: 'Sharing makes a link. Anyone with the link sees the title, the topic note, and the cards with their clues, and nothing about you.',
  sharedHidden: 'This deck is under review and cannot be played right now',
  sharedNotHere: 'This deck is not here. The link may be wrong, or the owner may have removed it',
  sharedNote: 'A shared deck. Anyone with the link can play it without signing in.',
  makeCopy: 'Make my own copy',
  copySignIn: 'Sign in to make your own copy. You come back to this deck when you are signed in.',
  copying: 'Making your copy...',
  copyNotMade: 'The copy of the shared deck you asked for was not made, because a Save was waiting too.',
  openSharedDeck: 'Open the shared deck to make your copy',
  saveWaitsHere: 'You are signed in. Your deck is not saved yet: when you have finished here, open it to save it.',
  openDeckToSave: 'Open my deck to save it',
  shareWaitsHere: 'You are signed in. Your deck is not shared yet: when you have finished here, open it to choose whether to share it.',
  openDeckToShare: 'Open my deck to share it',
  copyHidden: 'This deck is under review and cannot be copied right now.',
  copyMade: 'Your copy is in My decks. Change it as you like: the shared deck stays as it is.',
  reportDeck: 'Report this deck',
  reportHelp: 'Tell HintWise what is wrong with this deck. Your report goes to the HintWise admins, with no name and no address.',
  reportReason: 'What is wrong?',
  reportNote: 'Note (optional, at most 200 characters)',
  reportNoNames: 'Please do not write names or contact details',
  sendReport: 'Send report',
  reportChoose: 'Choose what is wrong first.',
  reportSending: 'Sending...',
  reportThanks: 'Thank you. The deck will be checked.',
  reportAlready: 'You already reported this deck.',
  reportUnderReview: 'This deck is already under review.',
  reportFailed: 'We could not send the report. Check your connection and try again.',
  playedTimes: (n: number) => (n === 1 ? 'Played 1 time' : `Played ${n} times`),
  playedNote: '(counted per round, approximate)',
  adminOnly: 'This page is for HintWise admins',
  adminHeading: 'Admin',
  adminLoading: 'Loading the admin panel...',
  adminFailed: 'We could not load the admin panel. Check your connection and try again.',
  adminSummary: 'Summary',
  adminPeople: 'People who signed in',
  adminReports: 'Reported and hidden decks',
  adminNoReports: 'No reported decks',
  adminNoPeople: 'Nobody has signed in yet',
  adminTerms: 'Blocked terms',
  adminTermsHelp: 'A term added here is checked by the database from now on: every shared deck that holds it is hidden at once, a deck with it cannot be shared, and a shared deck cannot be edited to hold it. The page’s own list does not change.',
  adminTermLabel: 'Term',
  adminCategoryLabel: 'Category',
  adminAddTerm: 'Add term',
  adminRemoveTerm: 'Remove term',
  adminTermAdded: (term: string, n: number) => `Added "${term}". ${n === 1 ? '1 shared deck was hidden.' : `${n} shared decks were hidden.`}`,
  adminTermRemoved: (term: string, removed: boolean) => (removed ? `Removed "${term}". Decks it hid stay hidden until you restore them.` : `"${term}" was not on the list of added terms.`),
  adminBadTerm: 'That term was refused: it needs at least two letters from a to z, and at most 80 characters as the check reads it.',
  adminBadCategory: 'Choose a category for the term.',
  adminTermEmpty: 'Type a term first.',
  sharingBlockedMark: 'Sharing blocked',
  showCards: 'Show the cards',
  hideDeck: 'Hide',
  restoreDeck: 'Restore',
  dismissReports: 'Dismiss reports',
  blockSharing: "Block this person's sharing",
  allowSharing: 'Allow sharing again',
  adminDone: 'Done.',
  adminActionFailed: 'That did not work. Check your connection and try again.',
  adminNotFound: 'That deck or person is no longer there. The list is read again.',
  adminStillShared: (n: number) => `Still sharing ${n === 1 ? '1 deck' : `${n} decks`}: a share was under way. Block again.`,
  noNote: 'No note',
  adminRereadFailed: 'The lists could not be read again, so they may be out of date.',
  adminBlockUnchecked: 'Sharing is blocked. Whether a share under way escaped the block could not be checked: block again to be sure.',
} as const;

/** The admin's questions before each action (AC-73), and what each does in words. */
export const ADMIN_ASK = {
  hide: (title: string) => `Hide "${title}"? Its link stops playing, and its owner sees it as hidden by an admin.`,
  restore: (title: string) => `Restore "${title}"? Its open reports are dismissed, and if it is still shared, its old link plays again.`,
  restoreTerm: (title: string) =>
    `Restore "${title}"? It was hidden because of a blocked term. Remove the term first: while the term is on the list, the next term you add hides it again, and its owner cannot save changes to it while it is shared. Its open reports are dismissed, and if it is still shared, its old link plays again.`,
  remove: (title: string) => `Delete "${title}" for good? Its link stops working and its reports go with it. This cannot be undone.`,
  dismiss: (title: string) => `Dismiss the open reports on "${title}"? Their notes are deleted. The deck stays as it is.`,
  block: (email: string) => `Block sharing for ${email}? Every deck they share stops playing from its link, and they cannot share again until you allow it.`,
  unblock: (email: string) => `Allow ${email} to share again? Nothing they shared before is shared again by this.`,
  addTerm: (term: string) => `Add "${term}" to the blocked terms? Every shared deck that holds it is hidden at once.`,
  removeTerm: (term: string) => `Remove "${term}" from the blocked terms? Decks it hid stay hidden until you restore them.`,
} as const;

/** A report's reason in words (AC-66). */
export const REASON_WORDS = { unsafe: 'Not safe for children', personal_info: 'Personal information', spam: 'Spam', other: 'Other' } as const;

/** "Copy of Planets", cut to the title's 60 characters (AC-16, AC-60). */
export const copyTitle = (title: string) => Array.from(`Copy of ${title}`).slice(0, 60).join('');

/** Where a saved deck came from, in words (AC-60). */
export const SOURCE_WORDS = { typed: 'Typed', pasted: 'Pasted', generated: 'Made from a topic', copied: 'Copied' } as const;

/** Why a deck is hidden, in the owner's words (AC-60). */
export const HIDDEN_WORDS = {
  reports: 'Hidden for review after reports from people with the link. The old link no longer plays.',
  admin: 'Hidden by a HintWise admin. The old link no longer plays.',
  term: 'Hidden because a word in it is now on the kid-safe list. The old link no longer plays.',
} as const;

/** A refusal of a save or a share, in words (AC-58, AC-59, AC-63). `not_kid_safe` and `bad_card` list the fields after. */
export const REFUSAL_WORDS = {
  not_signed_in: 'Sign in first.',
  adult_not_confirmed: 'Confirm that you are 18 or older first.',
  not_kid_safe: 'Some of this deck is not kid-safe. Change or remove these, then try again:',
  bad_card: 'Links and email addresses cannot be in a deck. Change or remove these, then try again:',
  bad_deck: 'The deck could not be saved as it is. Check its title, its topic note and its cards.',
  no_such_deck: 'This deck is not in your decks',
  sharing_blocked: 'A HintWise admin has turned off sharing for your account, so this deck cannot be shared.',
  deck_hidden: 'This deck is hidden for review, so it cannot be shared. Duplicate it to share a copy.',
  too_few_cards: 'A deck needs at least 5 cards to be shared.',
  not_found: 'This deck is not here. The link may be wrong, or the owner may have removed it',
  failed: 'We could not reach your decks. Check your connection and try again.',
} as const;

/** A title for the page: "Untitled deck" when nothing in it would be seen (spaces and invisible characters only). */
export function shownTitle(title: string): string {
  return /^[\s\p{Default_Ignorable_Code_Point}]*$/u.test(title) ? MESSAGES.untitled : title;
}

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

/**
 * The privacy page (`#/privacy`, AC-81), in plain words. Each sentence is borne out by the code named beside it in
 * HANDOFF.md ("Builder notes, milestone 6", personal data); test/m6-privacy.test.ts reads it.
 */
export const PRIVACY = {
  heading: 'Privacy',
  intro: 'Share-a-Deck is free, and nobody needs an account to play. This page says what stays on your device, what HintWise keeps, who can see it, and how to delete it.',
  sections: [
    {
      heading: 'What stays private',
      lines: [
        'What players do stays on the device: the words of a round, the scores, and team and player names are not sent anywhere.',
        'A deck you paste, type or make and do not save stays in this page until you close the tab.',
        'The topic you type into the deck maker is sent to the model provider, Anthropic, to write the cards: through HintWise’s gateway when you are signed in, or with your own key straight from your browser to Anthropic. HintWise does not keep the topic, except as far as you keep it yourself: the deck maker puts it in the deck’s title, which you can change, and you may write it in the topic note. Once a deck is shared, anyone with its link sees both.',
        'If you save your own Anthropic key, it stays in this browser, is sent only to Anthropic, and stays until you press Forget my key.',
        // L-2 release, minor 1 of the live check (standing requirement 16, D-175): the sign-in's own browser data.
        'Signing in keeps your sign-in in this browser until you press Sign out or the sign-in ends: your email address, your account’s id, the keys that keep you signed in, how you signed in, the account’s dates (such as when it was made and last signed in), your name and picture address where the account has them and, if you used Google sign-in, Google’s own id for you. Signing in with Google also keeps a one-time value that checks Google’s answer, until you sign out or clear the site’s data.',
        'Asking for a code by email keeps a random id for this browser, which the sign-in service uses against abuse; it is sent with each request for a code and each code you type, and it stays after Sign out and after Delete my account, until you clear the site’s data. The time of your last code request is kept until your next sign-in.',
      ],
    },
    {
      heading: 'What is public',
      lines: [
        'Once you share a deck, its title, topic note, cards and clues, and its play count, are public to anyone with the link. Nothing about you is shown with it. Stop sharing ends the link.',
        'A signed-in adult with the link can also keep their own copy with Make my own copy; that copy is theirs, and it stays after you stop sharing or delete your deck.',
      ],
    },
    {
      heading: 'What HintWise keeps',
      lines: [
        'Accounts are for adults who save and share decks. Children should not sign in: they play without an account.',
        'For a person who signs in (with Google or an emailed code): the dates they first and last used the app, the date they confirmed they are 18 or older, and the decks they save, until they delete them. This is kept in HintWise’s database (Supabase, US East).',
        'HintWise’s sign-in service logs each request for a code for 30 days. The log holds your email address, your network address and the browser id only as keyed hashes, never as plain text. The code itself is kept only as a keyed hash, until it is used or soon after its 10 minutes are up.',
        'Plays of a shared deck, counted per round (a number and the time of the last play, nothing about the player).',
        'A report a visitor chooses to send: its reason, its note and its time, and a code made from a random number that the browser keeps for reports (hashed with the deck, so it holds no name or address). The note is cleared when an admin dismisses the reports or restores the deck.',
        'When a signed-in person makes a deck from a topic through HintWise’s gateway, the gateway records who made it, when, and its size in tokens for the daily allowance, and the first and last time it saw that person; not the topic.',
        'Visits are counted without cookies: the page’s address without any code, how long it was shown, and a few actions such as "a round started on a phone". Nothing is counted when the browser asks not to be tracked (Global Privacy Control or Do Not Track).',
        'HintWise’s admins see the email and name of each person who signed in, when they first and last used the app, how many decks they saved and share, and a reported or hidden deck’s cards, reports and owner’s email.',
      ],
    },
    {
      heading: 'How to delete',
      lines: [
        'My decks deletes one deck. My data downloads every deck you saved as one file, or deletes them all after you type DELETE; their links stop working.',
        'Delete my account (open your name at the top right, or go to My data) deletes your account, and your data in every HintWise app but UpvoteMe, PasteMD, YPai, Chess TD and MeetMe. It does not reach those five: if you used any of them, delete what you made there, or email support@hintwise.org.',
      ],
    },
    {
      heading: 'One honest limit',
      lines: [
        'The kid-safe check is a word list (English and the most common Spanish and French terms; text in other scripts is not checked by it) and a model’s care, not a promise that every deck is perfect. Anyone can report a shared deck with Report this deck.',
      ],
    },
  ],
  link: 'Privacy',
} as const;

/**
 * AC-78: each screen that reads data, with its empty, loading and error sentence from MESSAGES (section 4's table).
 * Home reads nothing it can lose: its starter decks are bundled, so it is never empty and never loads, and its one
 * failure, a sign-in that did not finish, has its sentence (`null` marks a state the screen cannot be in).
 */
export const SCREEN_STATES: Record<string, { empty: string | null; loading: string | null; error: string }> = {
  home: { empty: null, loading: null, error: MESSAGES.signInUnfinished },
  deckPage: { empty: MESSAGES.tooFewCards, loading: MESSAGES.openingDeck, error: MESSAGES.deckFailed },
  makeDeck: { empty: MESSAGES.topicEmpty, loading: MESSAGES.making, error: MESSAGES.networkFailed },
  editor: { empty: MESSAGES.editorEmpty, loading: MESSAGES.loadingDeck, error: MESSAGES.deckFailed },
  myDecks: { empty: MESSAGES.mineEmpty, loading: MESSAGES.mineLoading, error: MESSAGES.mineFailed },
  sharedDeck: { empty: MESSAGES.tooFewCards, loading: MESSAGES.openingDeck, error: MESSAGES.deckFailed },
  myData: { empty: MESSAGES.dataEmpty, loading: MESSAGES.dataLoading, error: MESSAGES.dataFailed },
  admin: { empty: MESSAGES.adminNoReports, loading: MESSAGES.adminLoading, error: MESSAGES.adminFailed },
};
