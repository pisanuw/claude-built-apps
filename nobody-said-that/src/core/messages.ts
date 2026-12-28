/**
 * Every sentence the page shows, in one place (SPEC sections 3 and 4). Words in quotation marks in a criterion are
 * written here exactly.
 */

export const APP_NAME = 'Nobody Said That';

/** The app's own address, which links and shared texts name (SPEC: every app lives at <slug>.hintwise.org). */
export const APP_URL = 'https://nobody-said-that.hintwise.org';

export const CASE_TEXT = {
  heading: 'Nobody said that.',
  intro: 'This tiny AI has read only the lines below. Every line is true. What it just said is not.',
  task: 'Cross out the lines that made it say that, then press Retrain. Cross out as few as you can.',
  startWords: 'Asked to finish',
  itSaid: 'it said:',
  linesLabel: 'The notebook',
  crossedOut: 'crossed out',
  retrain: 'Retrain',
  startOver: 'Start over',
  nextCase: 'Next case',
  whyLabel: 'Why it was false:',
} as const;

/** AC-7's five messages after "Retrain", the first that applies. */
export const RETRAIN_MESSAGES = {
  solved: (line: number) => `Fixed. Now it says only what line ${line} says.`,
  unknown: 'It still has to answer. Put a line back.',
  same: 'It still says that.',
  crossedLine: (line: number) => `That is what line ${line} says, and you crossed it out.`,
  other: 'A new one. Nobody said that either.',
} as const;

/** The tries a player has made, as shown: above 999, "999+" (AC-15, AC-23). */
export const triesShown = (tries: number) => (tries > 999 ? '999+' : String(tries));

/** The tries kept for a record: the count stops at 999 (AC-15; `solves.tries` is at most 999). */
export const triesKept = (tries: number) => Math.min(tries, 999);

/** "Tries: N" (AC-15). */
export const triesLine = (tries: number) => `Tries: ${triesShown(tries)}`;

/** AC-15's result: "You crossed out K. Best possible: P. Tries: N.", and "Perfect." when K equals P. */
export const resultLine = (crossed: number, best: number, tries: number) =>
  `You crossed out ${crossed}. Best possible: ${best}. Tries: ${triesShown(tries)}.${crossed === best ? ' Perfect.' : ''}`;

/** The words of the sentence and the word panel (AC-14). */
export const WORD_TEXT = {
  hint: 'Press a word to see why the AI chose it.',
  why: (word: string) => `Why "${word}"?`,
  whyStop: 'Why does it stop here?',
  after: (context: string) => `After "${context}", it counted:`,
  endOfSentence: 'end of sentence',
  times: (n: number) => (n === 1 ? '1 time' : `${n} times`),
  chosen: 'chosen',
  tie: 'A tie: the line higher up wins.',
  stopped: 'It stopped after 20 words.',
  panelLabel: 'Why the AI chose it',
  close: 'Close',
  /**
   * Read by the polite region after "Start over" (R2.1-3, D-44). It tells what was done and what the AI says, both
   * still true while lines are crossed out again before the next "Retrain"; a second "Start over" in a row says "again",
   * so the region's text always changes and is read.
   */
  startedOver: (sentence: string, again: boolean) => `Started over${again ? ' again' : ''}. It says: ${sentence}`,
} as const;

/** The receipt of a solved case (AC-16). */
export const RECEIPT_TEXT = {
  heading: 'Every piece of it came from a true line',
  intro: 'What it said at first:',
  item: (word: string, context: string, lines: number[]) =>
    `"${word}" after "${context}": ${lines.length === 1 ? 'line' : 'lines'} ${lines.join(', ')}`,
} as const;

/** The memory control of a solved case (AC-17). */
export const MEMORY_TEXT = {
  summary: 'What if it remembered more?',
  label: 'How many words it remembers',
  option: (m: number) => (m === 1 ? '1 word' : `${m} words`),
  said: (m: number) => `From the whole notebook, remembering ${m === 1 ? '1 word' : `${m} words`}, it says:`,
} as const;

/** The case's label above the heading ("Case 1": no leading zero). */
export const caseLabel = (id: string) => `Case ${Number(id)}`;

/** The home page when every case is solved (AC-22): case 01 again, with this line. */
export const allSolved = (total: number) => `You have solved all ${total}.`;

/** The case list, `#/cases` (AC-21). */
export const LIST_TEXT = {
  /** Also the top bar's link to the list, written in index.html (SPEC section 4). */
  heading: 'Cases',
  solvedCount: (solved: number, total: number) => `Solved ${solved} of ${total}`,
  chapter: (n: number, title: string) => `Chapter ${n}: ${title}`,
  unsolved: 'Not solved yet',
  solved: 'Solved',
  perfect: 'Perfect',
  /** A solved case's record: its fewest lines and tries (AC-22), written as the shared text writes them (AC-23). */
  record: (lines: number, best: number, tries: number) => `Crossed out ${lines} (best ${best}), tries: ${triesShown(tries)}.`,
} as const;

/** `#/case/<id>` for a case that does not exist (AC-21). */
export const NO_CASE = {
  heading: 'There is no case with that number.',
  toList: 'See all cases',
} as const;

/** "Send to a friend" (AC-23). */
export const SHARE_TEXT = {
  button: 'Send to a friend',
  copied: 'Copied',
  copyLabel: 'Copying did not work. Copy this text:',
} as const;

/**
 * AC-23's text: "Nobody Said That, case N: crossed out K (best P), tries: T. <address>/#/case/NN". It is made from the
 * case's id and three numbers only, so it holds no line, word or line number of the answer.
 */
export const shareText = (id: string, crossed: number, best: number, tries: number) =>
  `${APP_NAME}, case ${Number(id)}: crossed out ${crossed} (best ${best}), tries: ${triesShown(tries)}. ${APP_URL}/#/case/${id}`;

/** `#/make` (AC-24 to AC-27). */
export const MAKE_TEXT = {
  /** Also the top bar's link, written in index.html (SPEC section 4). */
  heading: 'Make your own',
  instruction: 'Write true sentences that share some words.',
  boxLabel: 'Your notebook, one sentence a line',
  example: 'Show me an example',
  lineProblem: (n: number, reason: string) => `Line ${n}: ${reason}`,
  tooLong: 'it is longer than 80 characters.',
  badCharacters: 'use only letters, digits, apostrophes, hyphens and spaces, with at most one period at the end.',
  wordCount: (n: number) => `it has ${n} ${n === 1 ? 'word' : 'words'}; a line needs 2 to 12.`,
  lineCount: (n: number) => `Write 3 to 16 sentences, one a line. This has ${n}.`,
  untoldHeading: 'Things nobody said',
  untoldNote: 'Nobody said these. Some may still be true: send one that is false.',
  none: 'It only repeats your lines. Try two sentences that share two words in a row.',
  fewest: (n: number) => `Fewest lines to cross out: ${n}.`,
  tangled: 'Too tangled to share: it takes more than 4 lines.',
  makeLink: 'Make a link',
  /** Read by the make page's polite region at each choice (AC-53): the sentence, then its fewest line. */
  chosen: (sentence: string, fewestLine: string) => `Chosen: ${sentence} ${fewestLine}`,
  /** "Show me an example" with lines in the box (AC-54). */
  replaceAsk: 'Replace your lines with the example?',
  keepLines: 'Keep my lines',
  replaceLines: 'Replace them',
} as const;

/** A friend's link, `#/p/<code>` (AC-28, AC-29). */
export const FRIEND_TEXT = {
  banner: 'Someone wrote these lines and sent them to you. HintWise did not write or check them.',
  intro: 'This tiny AI has read only the lines below. What it just said is in none of them.',
  receiptHeading: 'Every piece of it came from one of the lines',
  label: "A friend's case",
  makeYourOwn: 'Make your own',
  broken: 'This link is broken. Ask for a new one.',
} as const;

/** Any other route (SPEC section 4). */
export const NOT_FOUND = {
  heading: 'Nothing here.',
  playCaseOne: 'Play case 1',
} as const;

/** Signed in (AC-32, AC-33): the account's records, and the question before guest records join an account (S3-2). */
export const ACCOUNT_TEXT = {
  loading: 'Loading your cases...',
  loadFailed: 'Could not load your progress.',
  tryAgain: 'Try again',
  notSaved: 'Not saved to your account.',
  /** After "Try again" (or a solve) loaded the sign-in module again and it still did not arrive (R5.2-3, D-76). */
  reload: 'If this keeps happening, reload the page.',
  /** S3-2's question, asked once at a sign-in or a load with a session when this browser holds guest records. */
  ask: (n: number) => `Add the ${n} ${n === 1 ? 'case' : 'cases'} solved in this browser before you signed in to your account?`,
  yes: 'Yes',
  no: 'No',
  regionLabel: 'Your cases',
} as const;

/** `#/data` (AC-36). */
export const DATA_TEXT = {
  heading: 'My data',
  /** The link to the page, in the app's footer area (SPEC section 4). */
  link: 'My data',
  accountSolved: (n: number) => `Solved in your account: ${n}`,
  download: 'Download my progress',
  downloadFailed: 'Could not download your progress. Try again.',
  file: 'nobody-said-that-progress.json',
  deleteProgress: 'Delete my progress',
  deleteAsk: 'Delete every case you solved from your account? This cannot be undone.',
  deleteYes: 'Yes, delete my progress',
  cancel: 'Cancel',
  deleted: 'Your progress is deleted.',
  deleteFailed: 'Could not delete your progress. Try again.',
  deviceSolved: (n: number) => `Solved on this device: ${n}`,
  clearDevice: 'Clear progress on this device',
  clearAsk: 'Clear the cases solved in this browser? This cannot be undone.',
  clearYes: 'Yes, clear them',
  cleared: 'The progress on this device is cleared.',
  signInToKeep: 'Sign in to keep your progress on any device.',
  keptHeading: 'What is kept',
} as const;

/** SPEC section 5, "What is kept": P-1 to P-7, word for word (AC-36; AC-38 shows them again on `#/how`). */
export const PRIVACY = [
  'In this browser: the number of each case you solved, how many lines you crossed out and how many tries it took, until you clear them or add them to your account (some browsers, such as Safari, also clear them after some days without a visit); and the notebook you are writing, until you close the tab or press Sign out (a tab your browser reopens or duplicates still has it). If you sign in, this browser also keeps your sign-in, with your email address and name, until you press Sign out, so press it on a shared computer. The sign-in also holds your account\'s id, the keys that keep you signed in and, if you used Google, your picture\'s address and other details Google sends. If you ask for a sign-in code, it also keeps a random id for this browser, which the sign-in service uses against abuse and which stays after Sign out until you clear this site\'s data, and when you last asked, until you sign in. While cases you agreed to add wait to be saved, it keeps them with your account\'s id. Your solved cases are sent to your account only if you sign in. Your notebook is not sent to HintWise.',
  'If you sign in, HintWise keeps your email address and name, when you first and last used this app, and each case you solved, with how many lines you crossed out, how many tries it took and when. These are kept until you delete your progress (the solved cases) or your account (all of them). Nothing expires.',
  'You see your own records. HintWise admins see your email address, your name, when you first and last used the app and how many cases you solved. Nobody else sees them.',
  'Download my progress gives you a file, nobody-said-that-progress.json, with when you first and last used the app and your solved cases.',
  'Your account and progress are stored by Supabase in the eastern United States. Google is involved only if you sign in with Google. Resend sends the sign-in email, and a request for one is logged with scrambled identifiers for 30 days. Cloudflare Turnstile checks that you are not a bot when email sign-in asks for it. Netlify serves this page and does not receive the part of the address after the #.',
  'A notebook you send travels inside its link. Anyone who has the link can read it.',
  'Visits are counted without cookies, including which case was opened or solved, never your lines. You can delete your progress or your account from My data, or clear the cases this browser holds there.',
] as const;

/** `#/admin` (AC-37). */
export const ADMIN_TEXT = {
  heading: 'Admin',
  notAdmin: 'This page is for HintWise admins',
  loading: 'Loading the people who signed in...',
  failed: 'Could not load the list.',
  empty: 'Nobody has signed in yet',
  caption: 'People who signed in to Nobody Said That, newest first',
  count: (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`,
  columns: ['Email', 'Name', 'First seen', 'Last seen', 'Cases solved'] as readonly string[],
} as const;

/**
 * "Delete my account" while the platform's `delete-account` function has not been deployed again for this app (AC-55,
 * SPEC question 6): shown on `#/data` and in the person's panel in place of the control.
 */
export const DELETE_NOTICE = {
  title: 'Delete my account',
  text: 'Deleting your account does not work in this app yet. You can delete it from another HintWise app, which also removes what this app keeps, or email support@hintwise.org.',
  email: 'support@hintwise.org',
} as const;

/** Guest records the person said "Yes" to that are not saved yet (AC-57), where the question was. */
export const UNSAVED_TEXT = {
  count: (n: number) => (n === 1 ? '1 case from this browser is not in your account yet.' : `${n} cases from this browser are not in your account yet.`),
  warning: 'If you press Sign out before they are saved, they are deleted.',
} as const;

/** The top bar when the sign-in module did not load (AC-43): said where the sign-in buttons go, with "Try again". */
export const SIGNIN_FAILED = 'Sign-in did not load.';

/** `#/how`, How it works and privacy (AC-38). */
export const HOW_TEXT = {
  /** Also the top bar's link, written in index.html (SPEC section 4). */
  heading: 'How it works',
  rule: 'This AI looks at its last two words and picks the word that came after them most often in its notebook.',
  tie: 'When two words came after them equally often, it takes the one from the line higher up. When the end of a line came most often, it stops.',
  exampleIntro: 'Here is case 1. Its notebook has four lines, and every one of them is true:',
  exampleAsk: (start: string) => `Asked to finish "${start}", it goes one word at a time:`,
  step: (context: string, counted: string, picked: string) => `After "${context}" it counted ${counted}, so it wrote ${picked}.`,
  stop: (context: string, counted: string) => `After "${context}" it counted ${counted}, so it stopped.`,
  /** One candidate of a step: "fly" 2 times, or the end of the line. */
  candidate: (word: string | null, times: string) => (word === null ? `the end of a line ${times}` : `"${word}" ${times}`),
  exampleSaid: (sentence: string) => `So it said "${sentence}" Every step came from a true line, and the sentence is false.`,
  exampleFix: 'Cross out line 2 or line 3 and retrain, and "fly" is no longer the most common word after "birds that". Then it says only what line 1 says.',
  bigHeading: 'And large chatbots?',
  bigger: 'Large chatbots are far bigger and built differently.',
  likely: 'They too are built to produce likely words, and likely is not the same as checked.',
  bigNote: 'This game does not show how any particular product works. It shows, in a model small enough to read, how a sentence can be likely and still false.',
  play: 'Play case 1',
  privacyHeading: 'What is kept',
  /** After the link to My data. */
  privacyMore: 'lets you download or delete what is kept, or clear the cases this browser holds.',
} as const;

/**
 * The empty, loading and error states of every screen that reads account data (AC-43), as each screen says them. Home's
 * "empty" is case 1, which a person with nothing solved gets first; its words are the case's own.
 */
export const ACCOUNT_STATES = {
  home: { empty: CASE_TEXT.intro, loading: ACCOUNT_TEXT.loading, error: ACCOUNT_TEXT.loadFailed },
  cases: { empty: LIST_TEXT.solvedCount(0, 24), loading: ACCOUNT_TEXT.loading, error: ACCOUNT_TEXT.loadFailed },
  data: { empty: DATA_TEXT.accountSolved(0), loading: ACCOUNT_TEXT.loading, error: ACCOUNT_TEXT.loadFailed },
  admin: { empty: ADMIN_TEXT.empty, loading: ADMIN_TEXT.loading, error: ADMIN_TEXT.failed },
} as const;
