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
  bad_season_name: 'The season name must be 1 to 60 characters.',
  bad_title: 'A puzzle title must be 1 to 80 characters.',
  bad_note: 'The note for players can be at most 300 characters.',
  bad_retention: 'Player data can be kept for 7 to 365 days after the last puzzle closes.',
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
} as const;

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

/** "Player data is deleted 30 days after the last puzzle closes." (AC-27) */
export function retentionSentence(days: number): string {
  return `Player data is deleted ${days} ${days === 1 ? 'day' : 'days'} after the last puzzle closes.`;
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
