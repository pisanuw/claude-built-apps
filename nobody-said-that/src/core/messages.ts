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
