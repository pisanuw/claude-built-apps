/**
 * Every sentence the page says (SPEC section 2, "Proof sentences on the page", and the screens of section 4). The
 * proof sentences are built from a verdict's certificate, word for word as the spec gives them.
 */
import { conditionWords } from './render';
import { JARS, jarIndex, type Jar, type Program } from './program';
import type { Clause, Invariant, Verdict } from './referee';

export const MSG = {
  title: 'Will it stop?',
  intro: 'Read the little program. Bet whether it ever stops.',
  stops: 'It stops',
  never: 'It never stops',
  stake: 'Stake',
  chips: 'Chips',
  loan: 'The house lends you 10 chips.',
  right: 'You were right',
  wrong: 'You were wrong',
  next: 'Next program',
  dayTitle: "Today's five",
  readError: "Today's programs could not be read. Reload the page.",
  menuToday: 'Today',
  backToDay: 'Back to the day card',
  newReady: 'New programs are ready',
  share: 'Share my score',
  counting: 'Counting the other bets...',
  crowdFailed: 'The crowd count could not be reached.',
  crowdFirst: 'You are among the first to bet on this one.',
  more: 'More programs',
  moreDone: 'You have played them all. A new five comes tomorrow.',
  send: 'Send this program to a friend',
  noSuch: 'No such program.',
  toToday: "Today's programs",
  nobody: 'The one nobody knows',
  why: 'Why?',
  copied: 'Copied',
  copyFailed: 'The score could not be copied. Here it is to copy yourself:',
  linkCopyFailed: 'The link could not be copied. Here it is to copy yourself:',
  make: 'Make your own',
  makeIntro: 'Build a program from the lists. Ask the referee to prove what it does, then send it to a friend as a challenge.',
  askReferee: 'Ask the referee',
  checking: 'Checking...',
  cancel: 'Cancel',
  refereeStops: 'The referee proves it stops.',
  refereeNever: 'The referee proves it never stops.',
  cannotChallenge: 'The referee cannot prove this one, so it cannot be a challenge.',
  stoppedAtStart: 'It has stopped before the first turn. Change a start number or the stop rule.',
  copyChallenge: 'Copy the challenge link',
  friendBets: 'A friend bets you cannot call this one.',
  brokenChallenge: 'This challenge link is broken.',
  cannotProve: 'The referee cannot prove this one.',
  makeOwn: 'Make your own',
  myRecord: 'My record',
  privacy: 'Privacy',
  /** The link in Today's line to `#/about` (CR-11, AC-53). */
  whatIsThis: 'What is this?',
  checkingRecord: 'Checking your record...',
  readingRecord: 'Reading your record...',
  recordFailed: 'Your record could not be read.',
  tryAgain: 'Try again',
  noBets: 'No bets yet.',
  /** Signed out, on My record, when the build has sign-in (acceptance/m5.md, a suggestion for M6). */
  signInToKeep: 'Sign in to keep this record on any device.',
  downloadData: 'Download my data',
  downloadFailed: 'Your data could not be read for the download.',
  deleteHistory: 'Delete my history',
  deleteConfirm: 'Delete every bet in your record? This cannot be undone.',
  deleteFailed: 'Your history could not be deleted.',
  adminsOnly: 'This page is for HintWise admins',
  adminLoading: 'Reading the admin panel...',
  adminFailed: 'The admin panel could not be read.',
  adminEmpty: 'No one has signed in yet.',
  adminNoTallies: 'No program has 10 bets yet.',
  admin: 'Admin',
  yes: 'Yes',
  no: 'No',
  otherTab: 'This program was already bet in another tab of this page.',
  firstTurn: 'Show the first turn',
  bonusQuestion: 'Bonus guess, for 10 more chips if you are right:',
  justRun: 'Just run it',
  openElsewhere: 'The bonus guess for this bet is open in another tab of this page.',
  skip: 'Skip to the result',
  check: 'Check it yourself',
} as const;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const n = (v: number) => v.toLocaleString('en-US');

/** "a", "a or b", "a, b or c". */
export function orList(items: (string | number)[]): string {
  const s = items.map(String);
  return s.length === 1 ? s[0] : `${s.slice(0, -1).join(', ')} or ${s[s.length - 1]}`;
}

/** "a", "a and b", "a, b and c". */
export function andList(items: string[]): string {
  return items.length === 1 ? items[0] : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

export const turnsWords = (t: number): string => (t === 1 ? '1 turn' : `${n(t)} turns`);

/** What a clause says is true, as one sentence. */
export function clauseSentence(c: Clause): string {
  if (c.kind === 'atLeast') return `${cap(c.jar)} is never less than ${c.n}.`;
  const subject = c.jars.length === 1 ? cap(c.jars[0]) : `${cap(c.jars[0])} and ${c.jars[1]} together`;
  if (c.m === 2) return `${subject} ${c.jars.length === 1 ? 'is' : 'are'} always ${c.rems[0] === 0 ? 'even' : 'odd'}.`;
  return `${subject} always ${c.jars.length === 1 ? 'leaves' : 'leave'} ${orList(c.rems)} when divided by ${c.m}.`;
}

const invariantJars = (inv: Invariant): Jar[] => {
  const used = new Set(inv.flatMap((c) => (c.kind === 'atLeast' ? [c.jar] : c.jars)));
  return JARS.filter((j) => used.has(j));
};

/** The three sentences of an invariant (SPEC section 2): what is true, why, and what follows. */
export function invariantSentences(p: Program, inv: Invariant): string[] {
  const starts = invariantJars(inv)
    .map((j) => `${j} is ${p.start[jarIndex(j)]}`)
    .join(', ');
  const why =
    inv.length === 1
      ? `It is true at the start (${starts}), and whichever line runs keeps it true: check each one. A line runs only when no line above it fits.`
      : `They are true at the start (${starts}), and whichever line runs keeps them true: check each one. A line runs only when no line above it fits.`;
  return [...inv.map(clauseSentence), why, `It stops only when ${conditionWords(p.stop)}, so it can never stop.`];
}

/** The growth sentence of a `grows` verdict. */
export function growthSentence(p: Program, weights: number[]): string {
  const end = 'so it never comes back to an old position.';
  const jars = JARS.slice(0, p.start.length);
  if (jars.length === 1) return `Every turn, ${jars[0]} gets bigger, ${end}`;
  if (weights.every((w) => w === weights[0])) return `${cap(andList([...jars]))} together get bigger every turn, ${end}`;
  return `Count ${andList(jars.map((j, i) => `each ${j} as ${weights[i]}`))}: that total gets bigger every turn, ${end}`;
}

/** The proof sentences of a verdict, word for word as SPEC section 2 gives them. */
export function proofSentences(p: Program, v: Verdict): string[] {
  switch (v.kind) {
    case 'stops':
      return [`It stopped after ${turnsWords(v.turns)}.`];
    case 'circle': {
      const then = v.first === 0 ? 'at the start' : `after turn ${n(v.first)}`;
      return [
        `After turn ${n(v.second)} the jars are exactly as they were ${then}. The same jars always lead to the same next turn, so it goes round for ever.`,
      ];
    }
    case 'grows':
      return [...invariantSentences(p, v.invariant), growthSentence(p, v.weights)];
    case 'trapped':
      return invariantSentences(p, v.invariant);
    case 'unknown':
      return [];
  }
}

/**
 * "You won 25 chips." or "You lost 25 chips."; with a right bonus, "You won 20 chips: 10 for the call and 10 for the
 * bonus.", so the bonus line beside it is not read as 10 more on top (Manager, acceptance/m1b.md, observation 1).
 */
export const chipsWords = (delta: number, bonus = 0): string =>
  delta < 0 ? `You lost ${-delta} chips.` : bonus > 0 ? `You won ${delta} chips: ${delta - bonus} for the call and ${bonus} for the bonus.` : `You won ${delta} chips.`;

/** "3 of 5 right". */
export const rightWords = (right: number, of: number): string => `${right} of ${of} right`;

/**
 * The crowd line (AC-27): under 10 bets, "You are among the first to bet on this one."; from 10, "62% of 130 bets
 * said it stops." (rounded; the counts already hold the player's own bet).
 */
export function crowdWords(stops: number, forever: number): string {
  const total = stops + forever;
  if (total < 10) return MSG.crowdFirst;
  return `${Math.round((100 * stops) / total)}% of ${total.toLocaleString('en-US')} bets said it stops.`;
}

/** The app's address, as the share text gives it (SPEC section 1). */
export const APP_URL = 'https://will-it-stop.hintwise.org';

/**
 * "Share my score" (AC-26): exactly three lines, the set, the five marks (U+25A0 right, U+25A1 wrong) with the
 * chips, and the address. No side and no verdict, so it gives nothing away to a friend who has not played.
 */
export const shareText = (day: number, right: readonly boolean[], chips: number): string =>
  `Will It Stop? #${day}\n${right.map((r) => (r ? '\u25A0' : '\u25A1')).join('')} ${chips} chips\n${APP_URL}`;

/** The day card's set number (AC-25, AC-26): "Set #2". */
export const setWords = (n: number): string => `Set #${n}`;

/** "New programs in 3 h 5 min" (AC-25): whole minutes, rounded up, until 00:00 UTC. */
export const countdownWords = (ms: number): string => {
  const minutes = Math.ceil(ms / 60_000);
  return `New programs in ${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};

/** "2 of 5". */
export const placeWords = (i: number, of: number): string => `${i} of ${of}`;

/** "You bet 25 chips that it stops." */
export const lockedWords = (side: 'stops' | 'forever', stake: number): string =>
  `You bet ${stake} chips that it ${side === 'stops' ? 'stops' : 'never stops'}.`;

/** Which line ran in a turn: "Line 2 ran." or "The Otherwise line ran." */
export const ranWords = (line: number, lines: number): string => (line < lines ? `Line ${line + 1} ran.` : 'The Otherwise line ran.');

/** The first turn, shown before the bet (AC-9): which line ran. */
export const firstTurnWords = (line: number, lines: number): string =>
  line < lines ? `Turn 1: line ${line + 1} ran.` : 'Turn 1: the Otherwise line ran.';

/** The run's turn line (AC-10). */
export const runTurnWords = (turn: number): string => `Turn ${turn.toLocaleString('en-US')}`;

/** Under the jars after the run of a program that never stops: the run was cut short, the program was not. */
export const cutShortWords = (turn: number): string => `The run stops showing at turn ${turn}. It would go on like this for ever.`;

/**
 * How a run ended, said once by the page's one polite live region when the run ends (AC-48): the turns are never
 * announced one by one. The result heading, which takes the focus (AC-15), says whether the bet was right. `shown` is
 * the last turn the run showed.
 */
export function runEndWords(v: Verdict, shown: number): string {
  switch (v.kind) {
    case 'stops':
      return `The run stopped after ${turnsWords(v.turns)}.`;
    case 'circle':
      return `At turn ${n(v.second)} the jars are as they were ${v.first === 0 ? 'at the start' : `after turn ${n(v.first)}`}: it goes round for ever.`;
    case 'grows':
    case 'trapped':
      return cutShortWords(shown);
    default:
      return '';
  }
}

/** `Your bonus guess, "X", was right.` and its other forms (AC-8); the chips line counts the 10. */
export function bonusResultWords(bonus: string | null, bonusCorrect: boolean | null, correct: boolean): string | null {
  if (bonus === null) return null;
  if (!correct) return `Your bonus guess, "${bonus}", adds nothing on a wrong call.`;
  return bonusCorrect ? `Your bonus guess, "${bonus}", was right.` : `Your bonus guess, "${bonus}", was wrong.`;
}

/** The words of "Check it yourself" (AC-12). */
export const CHECK = {
  title: 'Check it yourself',
  back: 'Back',
  forward: 'Forward',
  go: 'Go',
  turnLabel: 'Turn number',
  start: 'The start',
  turn: (t: number) => `After turn ${t.toLocaleString('en-US')}`,
  jump: (t: number) => `Go to turn ${t.toLocaleString('en-US')}`,
  range: (top: number) => `Enter a turn from 0 to ${top.toLocaleString('en-US')}.`,
  sameLater: (j: number) => `The jars are the same again after turn ${j.toLocaleString('en-US')}.`,
  sameEarlier: (i: number) => (i === 0 ? 'The jars are the same as at the start.' : `The jars are the same as after turn ${i.toLocaleString('en-US')}.`),
  stopsHere: 'The stop rule holds: it stops here.',
  next: (line: string) => `Next turn: ${line}`,
  holds: 'The invariant holds here.',
  fails: 'The invariant does not hold here.',
  total: 'Weighted total: ',
  lastTurn: 'This is the last turn you can check here.',
} as const;

/** "More programs" (AC-30): the streak, the only score there. */
export const streakWords = (n: number): string => `Right calls in a row: ${n}`;

/** A shared link to one of today's five (AC-31). */
export const inTodayWords = (k: number): string => `This one is number ${k} of today's five.`;
/** Above the result of a program bet in a past day's set (AC-31, R3.1-1). */
export const pastSetWords = (n: number): string => `You bet on this one in Set #${n}.`;

/** The run's heading for a bet with no chips ("More programs", a shared program). */
export const saidWords = (side: 'stops' | 'forever'): string => (side === 'stops' ? 'You said it stops.' : 'You said it never stops.');

/**
 * `#/about` (CR-11, AC-53): fixed text, in words taken from the README's introduction, "For a class", "How it decides"
 * and "One honest limit". Each part is a heading and its paragraphs; the page ends with the link to Privacy. Chips are said to be got only by playing, with
 * none of the words AC-51's scan refuses.
 */
export const ABOUT = {
  title: 'About Will It Stop?',
  parts: [
    [
      '',
      [
        'Read a program of a few lines, bet whether it ever stops, then see a reason you can check yourself for why you were right or wrong. No programming is needed: a program is a few plain sentences about jars of counters ("Start: red 13. Stop when red is even. Otherwise: take 4 from red.").',
      ],
    ],
    [
      'Who it is for',
      [
        'Anyone who likes a puzzle. You need no programming background to play.',
        'Teachers, too. A class needs no accounts, no setup and nothing installed, on phones or laptops. Everyone plays the same five programs on the same day, so the class can call them together and argue about the reasons before reading the referee\u2019s. "Send this program to a friend" opens exactly one program, to put on the board for a vote. In "Make your own", students build programs the referee can prove and send them to a partner as challenges. "Why?" shows why no program can always tell, and "The one nobody knows" runs a program nobody has proved always stops.',
      ],
    ],
    [
      'Five programs a day',
      [
        'Each day brings five new programs, from gentle to tricky, the same for everyone. A new set starts at 00:00 UTC, and a program comes back only after 60 days. After the five, "More programs" offers the rest, one at a time.',
      ],
    ],
    [
      'Chips',
      [
        'Chips are only for fun. Every day starts with 100, and you stake 10, 25 or 50 on each call. Playing is the only way to get chips: a right call wins its stake, and if you have fewer than 10 before a bet, the house tops you up to 10. They start again at 100 the next day.',
      ],
    ],
    [
      'How the referee decides',
      [
        'A referee written for this game runs each program and gives a verdict you can check: it stopped after so many turns; it came back to a position it had already been in, so it goes round for ever; or a fact stays true every turn and rules out the stop. The referee is plain code that runs in your browser.',
        'Its honest limit: it proves only what it can say in one of its few sentences. For some programs it cannot prove either answer, and those are never in the daily set.',
      ],
    ],
    [
      'Signing in',
      [
        'Every part of the game plays without signing in. Signing in keeps your record across devices. A teacher sees nothing of a student\u2019s.',
      ],
    ],
  ] as readonly (readonly [string, readonly string[]])[],
  /** The last paragraph: the link's words, then the rest of the sentence. */
  privacy: ['The Privacy page', ' says what is kept about you, where, for how long, and who sees it.'],
} as const;

/** `#/why` (AC-32): Contrary, the referee's trap, and what follows from it. */
export const WHY = {
  title: "Why can't a computer just tell you?",
  question: 'You are the referee. Contrary asks you: will I stop? Then it does the opposite.',
  program: ['Ask the referee: will I stop?', 'If the referee says I will stop: go round for ever.', 'If the referee says I will never stop: stop at once.'],
  programLabel: "Contrary's program",
  stop: 'You will stop',
  never: 'You will never stop',
  saidStop: 'You said Contrary will stop. So Contrary goes round for ever: your answer was wrong.',
  saidNever: 'You said Contrary will never stop. So Contrary stops at once: your answer was wrong.',
  lesson: [
    'Either answer is wrong. And it is not your fault: any program in the referee\'s place meets the same trick, because Contrary asks it about Contrary and then does the opposite of its answer.',
    'So no program can answer "will it stop?" for every program. Alan Turing proved this in 1936.',
    'This game\'s referee gets round it only by saying "I cannot prove it" sometimes. Those programs never come up in the daily set.',
  ],
} as const;

/** `#/nobody` (AC-33): F2's rule, for any start. */
export const NOBODY = {
  title: 'The one nobody knows',
  intro: 'Choose a start for red and run it. These two lines are a famous open question, the Collatz problem: nobody knows whether they stop for every start.',
  label: 'Start red at',
  run: 'Run',
  badInput: 'Enter a whole number from 1 to 1,000,000.',
  already: 'Red is already 1, so it has already stopped: 0 turns.',
  stopped: (turns: number, highest: string): string => `It stopped after ${turns.toLocaleString('en-US')} ${turns === 1 ? 'turn' : 'turns'}. The highest value was ${highest}.`,
  checkedBefore: 'Computers have checked every start below ',
  checkedAfter: ' (more than 2,000 billion billion), and every one stopped. Nobody has proved that every start stops, so nobody knows.',
  source: 'D. Barina, The Journal of Supercomputing, 2025',
  sourceUrl: 'https://doi.org/10.1007/s11227-025-07337-0',
} as const;

/** The question at a sign-in with guest bets not yet asked about (AC-40). */
export const guestOfferWords = (n: number): string => `Add the ${n} ${n === 1 ? 'bet' : 'bets'} played in this browser before you signed in to your record?`;
