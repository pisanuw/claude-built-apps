/**
 * Every sentence the page shows for a state or a refusal (SPEC AC-16, section 5 "Codes"): one plain sentence per code,
 * never the code itself. The screens' words are here too, so a later milestone's check of every screen (AC-53) reads
 * one file.
 */

/** One sentence for each refusal code of SPEC section 5, and the few this build adds (D-8). */
export const CODE_MESSAGES = {
  bad_name: 'The group name must be 1 to 60 characters.',
  bad_zone: 'Choose a time zone from the list.',
  age_not_confirmed: 'Tick the box to confirm that you are 13 or older.',
  too_many_groups: 'You are already in as many groups as allowed: 10 that you run and 20 that you joined.',
  no_such_group: 'No group has that code. Check it and try again.',
  bad_nickname: 'A nickname is 2 to 20 characters: letters, digits, spaces, and _ - or .',
  nickname_taken: 'Someone in this group already has that nickname. Pick another one.',
  group_full: 'This group is full. Ask your organiser to allow more players.',
  wait: 'Too many tries in a short time. Try again after {time}.',
  not_member: 'You are not in this group. Join it with its code first.',
  not_allowed: "Only the group's organiser can do that.",
  not_open: 'This puzzle has not opened yet.',
  closed: 'This puzzle has closed.',
  no_input: 'You have no input for this puzzle yet. Open the puzzle again to get one.',
  no_input_left: 'There are no inputs left for this puzzle. Ask your organiser to add more.',
  bad_stage: 'That stage does not exist for this puzzle.',
  stage1_first: 'Solve stage 1 first.',
  already_solved: 'You have already solved this stage.',
  already_claimed: 'Players already have inputs for this puzzle, so it cannot be replaced.',
  owner_cannot_leave: 'You run this group, so you cannot leave it.',
  no_such_share: 'This link does not work.',
  not_admin: 'Not found',
  too_many_seasons: 'A group can have 5 seasons.',
  too_many_puzzles: 'A season can have 30 puzzles.',
  puzzle_taken: 'That puzzle is already in this season.',
  bad_times: 'A puzzle must close after it opens.',
  puzzle_in_use: 'Players already have inputs for this puzzle, so its kind and stages cannot change.',
  too_many_inputs: 'A puzzle can have 500 inputs.',
  too_many_uploads: 'You can have inputs of your own in 60 puzzles at a time.',
  too_much_upload: 'The inputs of one puzzle can be 2 MB in all.',
  pool_kind_mismatch: 'Input text belongs to a puzzle of your own.',
  input_taken: 'One of these inputs is already in this puzzle. Add only new pairs.',
  position_taken: 'The season changed since this page was drawn (perhaps in another tab), so the puzzle could not take its place.',
  bad_season_name: 'The season name must be 1 to 60 characters.',
  bad_title: 'A puzzle title must be 1 to 80 characters.',
  bad_statement: 'The statement can be at most 4,000 characters.',
  bad_note: 'The note for players can be at most 300 characters.',
  bad_retention: 'The group\'s player data can be kept for 7 to 365 days after its last puzzle closes.',
  bad_max_players: 'A group can allow 1 to 200 players.',
  no_policy: 'Choose an AI-use policy before you save the season.',
  bad_first_open: 'Choose the date and time of the first opening.',
  bad_window: 'A puzzle stays open for 1 to 720 hours.',
  bad_count: 'A season can have 1 to 30 puzzles.',
  bad_cadence: 'Choose daily or weekly.',
  network: 'Something went wrong on the way to the server. Try again.',
} as const;

export type Code = keyof typeof CODE_MESSAGES;

/**
 * The sentence for `wait` from "Leave this group" and "Delete my data" (review R3.1-2, D-69): a wrong answer less than
 * 10 minutes old holds the membership until then.
 */
export function leaveWaitSentence(action: 'leave' | 'delete', retryAt?: string, formatTime: (iso: string) => string = defaultTime): string {
  const when = retryAt ? formatTime(retryAt) : 'a few minutes';
  return action === 'leave'
    ? `You gave a wrong answer in the last 10 minutes, so you can leave after ${when}.`
    : `You gave a wrong answer in the last 10 minutes, so your data can be deleted after ${when}.`;
}

/** The sentence for a refusal; an unknown code gets the general sentence, never the code. */
export function messageFor(code: string | null | undefined, retryAt?: string, formatTime: (iso: string) => string = defaultTime): string {
  const known = code && Object.prototype.hasOwnProperty.call(CODE_MESSAGES, code) ? CODE_MESSAGES[code as Code] : CODE_MESSAGES.network;
  return known.replace('{time}', retryAt ? formatTime(retryAt) : 'a few minutes');
}

function defaultTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'a few minutes' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/** The screens' words (AC-16; section 4, Screens). */
export const TEXT = {
  promise: 'Run a short coding-puzzle season for your group on your own calendar. Every player gets their own puzzle input, and the board counts the days you solve, not your speed.',
  signedOut: 'Sign in to make a group or join one.',
  codeKept: 'Have a join code? Type it here; it is kept while you sign in.',
  noGroups: 'You have no groups yet. Make one, or join with a code.',
  loadingGroups: 'Loading your groups...',
  groupsFailed: 'Your groups could not be loaded. Try again.',
  loadingGroup: 'Loading the group...',
  groupFailed: 'The group could not be loaded. Try again.',
  loading: 'Loading...',
  checking: 'Checking...',
  noPlayers: 'No players yet. Share the code.',
  noPlayersShared: 'No players yet.',
  preparing: 'Getting inputs ready...',
  notReady: 'Inputs are not ready. Try again.',
  correct1: 'Correct. Stage 1 is done.',
  correct2: 'Correct. Stage 2 is done.',
  wrong: 'Not this one. Try again.',
  bothDone: 'You solved both stages of this puzzle.',
  puzzleFailed: 'The puzzle could not be loaded. Try again.',
  copied: 'Copied.',
  copyFailed: 'Could not copy. Select the text and copy it yourself.',
  noSignIn: 'Sign-in is not set up in this copy of the page.',
  organiserNotPlayer: 'You run this group. To get your own input, join it as a player with its code.',
  // Milestone 2 (AC-21 to AC-27).
  retryFailed: 'Some inputs could not be made. Try again.',
  stage2Open: 'Correct. Stage 1 is done. Stage 2 is now open.',
  puzzleDone: 'Puzzle done.',
  oneStageDone: 'Correct. Stage 1 is done. Puzzle done.',
  closedPuzzle: 'This puzzle has closed.',
  notSolved: 'You did not solve this one.',
  loadingSeason: 'Loading the season...',
  seasonFailed: 'The season could not be loaded. Try again.',
  loadingSetup: 'Loading the season setup...',
  setupFailed: 'The season setup could not be loaded. Try again.',
  saving: 'Saving the season...',
  saved: 'Season saved.',
  timesSaved: 'Times saved.',
  noPuzzlesYet: 'This season has no puzzles yet.',
  makingMore: 'Making more inputs...',
  starting: 'Starting another season...',
  unfinishedSave: 'Your last save of this season did not finish. What you typed is back: press "Save season" to finish it.',
  readAgain: 'The season was read again. Press "Save season" to save what you typed.',
  readAgainLater: 'Done. The page could not be read again; it will be when you next save.',
  readAgainRows: 'The season was read again, so its puzzles are as stored. Press the button again.',
  // Milestone 3 (AC-29 to AC-39).
  loadingBoard: 'Loading the board...',
  boardFailed: 'The board could not be loaded. Try again.',
  noSolvesYet: 'No one has solved a puzzle yet.',
  rankingRule: 'Ranked by days solved, then longest streak, then stages solved. Speed does not count.',
  badLink: 'This link does not work.',
  shareHint: 'Anyone with the link sees this board without signing in: nicknames and counts, never emails.',
  newLinkHint: 'The old link stops working.',
  newCodeHint: 'The old code and invite link stop working.',
  csvKeep: 'To keep a copy of a board, download it as CSV from the season page before then.',
  deleteDataConfirm: "This deletes the groups you run, with every player's progress in them, and your own progress in other groups. Your account stays.",
  deleteAccountNote: "If you run a group, deleting your account also deletes the group and every player's progress in it.",
  dataDeleted: 'Your data in this app is deleted. Your account stays.',
  noSlotsLeft: 'The new puzzles could not be given opening times. Start another season for them.',
  shareChecking: 'Checking whether this board is shared...',
  shareUnknown: 'Whether this board is shared could not be read. Try again.',
  exporting: 'Getting your data...',
  exported: 'Your data is downloaded.',
  dataFailed: 'That did not work. Try again.',
  loadingAdmin: 'Loading the admin panel...',
  adminFailed: 'The admin panel could not be loaded. Try again.',
  notFound: 'Not found',
  noPeople: 'No one has signed in yet.',
  noGroupsAdmin: 'No groups yet.',
  // Milestone 4 (AC-43, AC-44; review R3.3-1).
  noPicks: 'No puzzles picked yet. Add one from the library below.',
  tryIntro: 'An example input, made just now for you to try. Each player gets their own.',
  showAnswers: 'Show the answers',
  hideAnswers: 'Hide the answers',
  openedFirst: 'Puzzles that have opened keep their place at the start, in the order they opened.',
  // Milestone 5 (AC-45 to AC-49).
  ownHeading: 'Your own puzzles',
  ownIntro: 'Add a puzzle of your own: a title, the statement players read, and a CSV file of inputs with their answers. Each player gets a different input, and the answers are turned into hashes in this page before anything is sent.',
  csvFormat: 'Save the file as CSV UTF-8, with commas between the fields. It starts with the line input,answer1 (one stage) or input,answer1,answer2 (two stages), then one input and its answers a line. Put a field in double quotes when it holds a comma, a quote or a line break, and write a quote inside it twice. At most 500 pairs, an input at most 20 KB, an answer at most 200 characters, the file at most 2 MB.',
  // Manager's observation 2 at m5: a two-stage own puzzle has one statement, read from the start.
  statementHint: "Players see it as plain text, with your line breaks, from the moment the puzzle opens: for two stages, write both stages' questions in it.",
  noOwn: 'No puzzles of your own in this season yet.',
  chooseFile: 'Choose a CSV file of inputs and answers.',
  fileTooBig: 'A file can be at most 2 MB.',
  fileUnreadable: 'The file could not be read. Choose it again.',
  savingOwn: 'Saving your puzzle...',
  addingPairs: 'Adding the pairs...',
  needFileAgain: 'Previews of the pairs need the file again.',
  showAnswer: 'Show the answer',
  hideAnswer: 'Hide the answer',
  loadingStatement: 'Loading the statement...',
  statementFailed: 'The statement could not be loaded. Try again.',
  previewIntro: 'What a player sees. Nothing you do here is sent or stored.',
  ownInLibrary: 'Your own puzzle',
  // Round 2 (reviews R5.1-3, R5.1-6).
  chooseFileAgain: 'Choose the file again: the page was read again, and a chosen file does not stay.',
  ownNothingAdded: 'Nothing was added: no pair could be saved.',
  // Milestone 6 (Manager's notes at m5; review R5.2-2).
  ownEmptyKept: 'It is listed below with 0 inputs: add its pairs there with "Add more pairs", or remove it.',
  ownAdoptedKept: 'The puzzle stored at that place is kept, as it is listed below: if it has 0 inputs, add its pairs there with "Add more pairs".',
  claimedNoRemove: 'Players already have inputs for this puzzle, so it cannot be removed.',
  loadingPuzzle: 'Loading the puzzle...',
} as const;

/** "30 of 30 inputs used" (AC-47), from pool_status. */
export function usedSentence(claimed: number, total: number): string {
  return `${claimed} of ${total} ${total === 1 ? 'input' : 'inputs'} used`;
}

/** After "Add my own puzzle": "Week 1 quiz is puzzle 4 of this season, with 30 inputs." */
export function ownAddedSentence(title: string, position: number, inputs: number, opens?: string): string {
  const base = `${title} is puzzle ${position} of this season, with ${inputs} ${inputs === 1 ? 'input' : 'inputs'}.`;
  // When it opens, from the stored schedule (review R5.1-7 (a)): "It opens Fri 18 Dec, 09:00 (America/Los_Angeles)."
  return opens ? `${base} It opens ${opens}.` : base;
}

/** After "Add more pairs": "12 more inputs added to Week 1 quiz." */
export function pairsAddedSentence(n: number, title: string): string {
  return `${n} more ${n === 1 ? 'input' : 'inputs'} added to ${title}.`;
}

/** A row repeated in the file, with the same answers, is left out: said beside the result. */
export function repeatsSentence(n: number): string {
  return n === 1 ? 'One repeated row of the file was left out.' : `${n} repeated rows of the file were left out.`;
}

/** A save of the pairs that stopped part way: what is stored is the first `saved` pairs of the file. */
export function partialPairsSentence(saved: number, all: number, lastLine: number | null): string {
  // Nothing stored: no "Only 0 of the 2" (Manager's observation 1 at m5).
  if (saved === 0) return all === 1 ? 'The pair was not saved.' : `None of the ${all} pairs were saved.`;
  const upTo = lastLine === null ? 'none of them' : `up to line ${lastLine} of the file`;
  return `Only ${saved} of the ${all} pairs were saved (${upTo}). Add the others with "Add more pairs".`;
}

/** The file's stages and the puzzle's stages differ. */
export function stagesMismatchSentence(fileStages: number, puzzleStages: number): string {
  const has = fileStages === 1 ? 'one answer a row' : 'two answers a row';
  const wants = puzzleStages === 1 ? 'one stage' : 'two stages';
  return `The file has ${has}, but the puzzle has ${wants}. Choose the stages that match the file.`;
}

/** The sentence of an upload file's error (AC-45): "Line 4: the answer is empty". */
export function uploadErrorSentence(e: { code: string; line: number | null; detail?: number; found?: number }): string {
  const at = (s: string) => (e.line === null ? `${s.charAt(0).toUpperCase()}${s.slice(1)}.` : `Line ${e.line}: ${s}.`);
  const which = e.detail === 2 ? 'the stage 2 answer' : 'the answer';
  switch (e.code) {
    case 'empty_file':
      return 'The file is empty. It needs the header input,answer1 or input,answer1,answer2 and one pair a line.';
    case 'file_too_big':
      return TEXT.fileTooBig;
    case 'bad_header':
      return at('the first line must be input,answer1 or input,answer1,answer2');
    case 'empty_columns':
      return at('the first line ends with empty columns. Delete the empty columns after the last answer (in a spreadsheet, select them and delete them) and save again');
    case 'not_utf8':
      return at('the file is not saved as UTF-8, so some of its characters cannot be read. Save it as UTF-8 ("CSV UTF-8" in Excel; Google Sheets\' CSV download already is) and choose it again');
    case 'semicolons':
      return at('the file has semicolons between its fields. Save it with commas between the fields (Google Sheets\' CSV download has them) and choose it again');
    case 'tabs':
      return at('the file has tabs between its fields. Save it as CSV, with commas between the fields, and choose it again');
    case 'open_quote':
      return at('a quoted field is not closed');
    case 'after_quote':
      return at('after a closing quote there must be a comma or the end of the line');
    case 'field_count':
      return at(`expected ${e.detail} fields, found ${e.found}`);
    case 'empty_input':
      return at('the input is empty');
    case 'bad_character':
      return at('a field holds a character that cannot be stored');
    case 'input_too_big':
      return at('an input can be at most 20 KB');
    case 'empty_answer':
      return at(`${which} is empty`);
    case 'answer_too_long':
      return at(`${which} is longer than 200 characters`);
    case 'same_input':
      return at(`this input is also on line ${e.detail}, with a different answer`);
    case 'too_many_pairs':
      return at('a puzzle can have at most 500 pairs, and this is the 501st');
    case 'no_pairs':
      return 'The file has a header but no pairs.';
    default:
      return CODE_MESSAGES.network;
  }
}

/** "Postcard Swaps is puzzle 3 of this season." (AC-44, the picker's live region) */
export function pickedSentence(title: string, position: number): string {
  return `${title} is puzzle ${position} of this season.`;
}

/** "Postcard Swaps is no longer in this season." */
export function unpickedSentence(title: string): string {
  return `${title} is no longer in this season.`;
}

/** The confirmation before an organiser removes a player (AC-34). */
export function removeConfirm(nickname: string): string {
  return `Remove ${nickname} and the answers they gave in this group? This cannot be undone.`;
}

/** The confirmation before a player leaves a group (AC-34). */
export function leaveConfirm(group: string): string {
  return `Leave ${group}? Your input and the answers you gave in this group are deleted. This cannot be undone.`;
}

/** The purge note (AC-37). */
export function purgedSentence(date: string): string {
  return `Player data was deleted on ${date}, as the organiser set.`;
}

/** "Player data is deleted 30 days after the group's last puzzle closes." (AC-27; review RPT.2: the group's, in any season) */
export function retentionSentence(days: number): string {
  return `Player data is deleted ${days} ${days === 1 ? 'day' : 'days'} after the group's last puzzle closes.`;
}

/** "Up to 100 players." */
export function playersSentence(n: number): string {
  return `Up to ${n} ${n === 1 ? 'player' : 'players'}.`;
}

/** "This puzzle opens on Mon 14 Dec, 09:00 (America/Los_Angeles)." (AC-23) */
export function opensOnSentence(when: string): string {
  return `This puzzle opens on ${when}.`;
}

/** "Stage 1 solved on Tue 15 Dec, 07:42 (America/Los_Angeles)." (AC-25) */
export function solvedOnSentence(stage: number, when: string): string {
  return `Stage ${stage} solved on ${when}.`;
}

/** "Inputs ready: 100 for each puzzle" or, when the puzzles differ, each one's count (AC-22). */
export function inputsReadySentence(counts: readonly { title: string; total: number }[]): string {
  if (counts.length === 0) return 'No library puzzles need inputs.';
  const first = counts[0].total;
  if (counts.every((c) => c.total === first)) return `Inputs ready: ${first} for each puzzle`;
  return `Inputs ready: ${counts.map((c) => `${c.total} for ${c.title}`).join(', ')}`;
}

/**
 * The privacy page, `#/privacy` (AC-50): what is kept, who sees it, how long, and how to export and delete. Each
 * section is a heading and its sentences; test/m6.test.ts holds the sentences AC-50 names and fails if one is missing.
 */
export const PRIVACY: readonly { heading: string; lines: readonly string[] }[] = [
  {
    heading: 'What is kept',
    lines: [
      "Your account's email, held by HintWise sign-in. It is never shown to your group.",
      'Your nickname in each group you join, when you joined, and when you confirmed that you are 13 or older.',
      'Your progress: the puzzle input you were handed, each stage you solved and when.',
      'Your wrong-answer counts: the time of each wrong answer, used to slow down guessing.',
      'When you first and last used the app, and the time of any join code you typed that did not exist (kept to slow down guessing codes, and deleted at the next clean-up after it is 10 minutes old; the clean-up runs at least once a day, so it is kept at most about a day).',
      "The group's join code, and its share code if the organiser shares a board.",
      'For an organiser: the groups you run, their names, time zone, settings, seasons and puzzles, and for a puzzle of your own its statement and inputs. Its answers are kept only as salted hashes, which no page shows.',
      'It is kept in the HintWise database, in the United States (East).',
    ],
  },
  {
    heading: 'Who sees what',
    lines: [
      'Your group sees your nickname, days solved, streaks and stages solved on the board, never your email.',
      'The organiser can always see when each player solved, in the board\'s CSV file. The group sees those times only if the organiser turns that on.',
      "If the organiser shares a season's board, anyone with the link sees it without signing in: every player's nickname, days solved, streaks and stages solved, never emails.",
      "To run the service, HintWise admins can see the email and account name of everyone who has signed in to the app, when they first and last used it, and how many groups they run and joined; and each group's name, its organiser's email and its numbers of players, puzzles and active days. They do not see nicknames or answers.",
      'Visits are counted without cookies, by HintWise\'s own counter. It is sent the page\'s path and an event name, and nothing that names you or your group.',
    ],
  },
  {
    heading: 'Who it is for',
    lines: [
      'Players are 13 or older: joining a group asks you to confirm it.',
      'Seasons are opt-in practice. Nothing is graded, and nothing is synced to a learning platform.',
    ],
  },
  {
    heading: 'How long it is kept',
    lines: [
      "Player data in a group is deleted after the organiser's retention: the number of days that the organiser chose (7 to 365, 30 by default), counted from when the group's last puzzle closes, in any of its seasons. A season's player data is not deleted on its own: if the organiser adds another season's puzzles before that date, everything in the group is kept until that many days after the group's last puzzle closes, counting the new ones. The clean-up runs once a day, and also when someone signs in or the organiser opens the group.",
      'Someone who joins after that date is deleted at the next clean-up.',
      'A group with no puzzle at all keeps its players until they leave or the organiser removes them.',
      'The group itself, its seasons and its puzzles stay until the organiser deletes their data or their account.',
    ],
  },
  {
    heading: 'Export and delete',
    lines: [
      'Signed in, on the home page, "Export my data" downloads one file of what the app keeps for you: when you first and last used the app; the groups you run, with their seasons and puzzles; your nickname in each group you joined; the inputs you were handed, and when; each stage you solved and when; your wrong answers, as a count for each puzzle (not their times); and the times of join codes you typed that did not exist. A library puzzle\'s input is in it as the seed it is made from. The text of an input of an organiser\'s own puzzle is not in it: neither the one you were handed nor, for an organiser, the ones you uploaded.',
      '"Delete my data" deletes it and keeps your account: the groups you run, with every player\'s progress in them, and your own progress in other groups.',
      '"Leave this group", on a group\'s page, deletes your input and answers in that group.',
      'To delete your account itself, open your name at the top right and choose "Delete my account". That deletes your account, and your data in every HintWise app but UpvoteMe, PasteMD, YPai, Chess TD and MeetMe. It does not reach those five: if you used any of them, delete what you made there, or email support@hintwise.org.',
    ],
  },
];

/**
 * The About page, `#/about`, and the short introduction on the signed-out home (owner, 20 December 2026: "All 16 apps
 * should have a detailed about page and a shorter introduction on the main page"; D-124, D-125). The About page says who
 * it is for, how a season works, the library by level (its puzzles, their count and what each practises come from
 * src/engine), a puzzle of your own, and the honest limits. Plain text only, never the name of the yearly December
 * event (AC-57).
 */
export const ABOUT = {
  /** The About page's h1 and the browser tab's title on it. */
  title: 'About Term Puzzle Season',
  /** The signed-out home's short introduction; `{count}` is the number of library puzzles, in words. */
  shortHeading: 'In short',
  short: [
    'For CS instructors, teaching assistants and coding-club advisers, and their players, 13 or older.',
    '{count} original puzzles at three levels, from first loops to dynamic programming, or puzzles of your own from a CSV file.',
    'Free and ungraded. Each player gets their own input, and the board counts the days solved and streaks, never speed.',
  ],
  /** The link to the About page, from the signed-out home (its words name the page) and below every page. */
  moreLink: 'About Term Puzzle Season',
  footerLink: 'About',
  back: 'Back to the home page',
  forHeading: 'Who it is for',
  forOrganisers:
    'Organisers: CS instructors and teaching assistants, coding-club advisers, and bootcamp or meetup leads who want a short, friendly puzzle season for their own group, at the group\'s level and during their own term.',
  forPlayers: 'Players: the students or club members, 13 or older. They sign in, then join with a code and a nickname; their group never sees their email.',
  stepsHeading: 'How a season works',
  /** `{warmUp}` is the warm-up season's length in days. */
  steps: [
    'Sign in and make a group. It comes with a warm-up season: one puzzle, Lantern Row, open at once for {warmUp} days.',
    "Set up the season: pick puzzles from the library or add your own, daily or weekly, when each opens and how long it stays open, in the group's time zone, and the season's rule on AI help.",
    'Give your players the join code or the invite link. Each player gets their own input for every puzzle, so an answer copied from a friend will almost never work for them.',
    'Players check their answers, and the second stage opens once the first is solved. The board counts the days (or weeks) each player solved and their streaks, never speed. Share a read-only link to it, or download it as a CSV file.',
  ],
  libraryHeading: 'The puzzle library',
  /** `{count}` is the number of library puzzles, in words. */
  libraryLead: '{count} original puzzles, two at each of three levels. Each has two stages: the second asks a new question about the same input. Pick the ones that suit your group, in any order.',
  levels: {
    1: { heading: 'Level 1: first steps', suits: 'For players in or just after a first programming course, who can write a loop and read lines of input.' },
    2: { heading: 'Level 2: building up', suits: 'For players at home with lists and dictionaries and ready for grids and graphs, as in a second course or a club.' },
    3: { heading: 'Level 3: a stretch', suits: 'For players who have met recursion, as in a data structures or algorithms course: trying every possibility, or every step, is far too slow for some answers.' },
  },
  practises: 'Practises',
  ownHeading: 'Your own puzzles',
  /** `{pairs}` is the most inputs a puzzle of your own holds. */
  own: 'Add a puzzle of your own: a title, a statement and a CSV file of up to {pairs} inputs with their answers, for one or two stages. Each player gets a different input. The answers are turned into salted hashes in your browser, so the app never stores them.',
  goodHeading: 'Good to know',
  /** `{min}`, `{max}` and `{days}` are the retention limits and default, in days. */
  good: [
    'Free, opt-in and ungraded. Nothing is sent to a learning platform.',
    'Players must be 13 or older. Their group sees their nickname, days solved, streaks and stages solved, never their email.',
    'Player data is deleted by group: {days} days after the group\'s last puzzle closes, in any of its seasons, or the number of days the organiser picks ({min} to {max}). Download the board first to keep a copy.',
    'Signing in, with Google or an emailed code, is needed to make a group or to play. A shared board can be read without signing in.',
  ],
  limitsHeading: 'What it does not do',
  limits: [
    "It cannot stop a player asking an AI for help, and it does not try. Each season states its rule on AI help on every puzzle, and the board rewards coming back, not speed.",
    "The library's solvers are published with the app's source, so per-player inputs stop answers being shared, not a player who runs one.",
    'It grades no one. A season is practice, for fun.',
    'It sends no reminders or news: the only email is the sign-in code, if you choose it, so no one is reminded when a puzzle opens.',
  ],
} as const;

/** One screen's three states (AC-53): what it says with nothing to show, while it loads, and when its reading failed. */
export interface ScreenStates {
  empty: string;
  loading: string;
  error: string;
}

/**
 * Every screen's empty, loading and error sentence (AC-53), from the words above. An error is shown with a "Try again"
 * button. The privacy page reads nothing from the network, so it is drawn whole at once and has none of the three (D-111).
 */
export const SCREEN_STATES: Readonly<Record<'home' | 'group' | 'setup' | 'season' | 'puzzle' | 'board' | 'shared' | 'admin', ScreenStates>> & { privacy: null; about: null } = {
  home: { empty: TEXT.noGroups, loading: TEXT.loadingGroups, error: TEXT.groupsFailed },
  group: { empty: TEXT.noPlayers, loading: TEXT.loadingGroup, error: TEXT.groupFailed },
  setup: { empty: TEXT.noPicks, loading: TEXT.loadingSetup, error: TEXT.setupFailed },
  season: { empty: TEXT.noPuzzlesYet, loading: TEXT.loadingSeason, error: TEXT.seasonFailed },
  puzzle: { empty: CODE_MESSAGES.no_input, loading: TEXT.loadingPuzzle, error: TEXT.puzzleFailed },
  board: { empty: TEXT.noSolvesYet, loading: TEXT.loadingBoard, error: TEXT.boardFailed },
  shared: { empty: TEXT.noPlayersShared, loading: TEXT.loadingBoard, error: TEXT.boardFailed },
  admin: { empty: TEXT.noPeople, loading: TEXT.loadingAdmin, error: TEXT.adminFailed },
  privacy: null,
  about: null,
};
