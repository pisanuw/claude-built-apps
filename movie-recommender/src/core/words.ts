/**
 * The page's words that the criteria fix, in one place so the tests can use the same text.
 */
export const APP_NAME = 'Movie Recommender';
export const PROMISE = 'A private place for two people who watch together: each of you taps what you have watched and says, in private, what you thought, and you see the films and series you both liked.';

export const RATINGS: { value: 1 | 2 | 3 | 4; label: string }[] = [
  { value: 4, label: 'Loved' },
  { value: 3, label: 'Liked' },
  { value: 2, label: 'It was OK' },
  { value: 1, label: "Didn't like" },
];
export const SKIP_LABEL = "Can't remember";
export const ratingLabel = (r: number | null | undefined): string => RATINGS.find((x) => x.value === r)?.label ?? '';

export const T = {
  loading: 'Loading',
  authError: 'Sign-in could not be checked. Reload.',
  statusError: 'Could not check your access. Try again.',
  privateHeading: 'This app is private',
  privateText: 'Only two invited people use it. If someone sent you an invitation, type its code here.',
  haveInvitation: 'You have an invitation. Sign in to accept it.',
  checkingInvitation: 'Checking the invitation',
  invalidCode: 'This invitation is not valid. It may have been used, replaced or have expired. Ask for a new one.',
  startPair: 'Start your pair',
  invite: 'Invite',
  newInvite: 'Make a new invitation',
  noInvite: 'No invitation yet',
  valid: 'valid for 7 days',
  filmInfoDown: 'Film information is not available right now',
  tryAgain: 'Try again',
  noMoreTitles: 'No more titles in this decade. Pick another.',
  allMarkedSoFar: 'Every title looked at so far has a mark. There are more further down the list.',
  lookFurther: 'Look further',
  nothingWaiting: 'Nothing waiting. Tap more titles you have seen.',
  notSaved: 'Not saved. Try again.',
  tooMany: 'You have 10,000 marks, the most one person can keep.',
  inviteFirst: 'Invite the other person first',
  nothingYet: 'Nothing yet. A title appears here when you have both rated it Liked or Loved.',
  sessionChanged: 'The sign-in in this browser changed. Nothing was saved.',
  listError: 'Could not load this list. Try again.',
  pairError: 'That did not work. Try again.',
  // milestone 2
  noRatings: 'You have not marked anything yet.',
  notInPair: 'You are no longer in a pair. Your marks are kept.',
  deleteData: 'Delete my data',
  downloadData: 'Download my data',
  deleteExplain: 'This removes every title you marked and your ratings, and ends your membership of the pair (if you started it, the pair ends for both of you). Your sign-in stays. It cannot be undone.',
  typeDelete: 'Type DELETE to confirm.',
  dataDeleted: 'Your marks and ratings are deleted.',
  downloadError: 'Could not prepare the download. Try again.',
  shareTitles: 'Put each other\'s titles first',
  keepToMyself: 'Keep to myself',
  anyLanguage: 'Any language',
  // milestone 3
  fileUnreadable: 'This file could not be read. Choose it again.',
  noResults: 'Nothing of that name. Try other words, or Skip.',
  searchFailed: 'The search did not work. Try again.',
  searchKept: 'The titles found so far are kept: "Try again" goes on from where it stopped.',
  watchedTogether: 'We watched this together',
  fewEpisodes: 'You watched only a few episodes of these',
  seenYes: 'Yes, I have seen it',
  seenNo: 'No',
  // milestone 4
  newForBoth: 'New for both',
  newChecking: 'Checking the details of the titles you rated',
  newAsking: 'Looking at what you have both rated',
  newWellKnown: 'Finding well-known titles',
  newSeeds: 'Finding titles recommended from what you liked',
  newRanking: 'Working out suggestions for both of you',
  guesses: 'These are guesses',
  tested: 'On your past ratings this did better than listing popular titles',
  someUnchecked: 'Some titles could not be checked',
  noSuggestions: 'No suggestions for both of you yet. Rate more titles, or look again later.',
  testMine: 'Test my suggestions',
  wantToSee: 'Want to see',
  wellKnown: 'Well known',
  // milestone 5
  showEachOther: 'Show each other',
  showMe: 'Show me',
  weDisagree: 'We disagree',
  notForMe: 'Not for me',
  shareLoved: 'Share my Loved list',
  notForMeNote: 'Not for me: this title leaves your lists. Press "Not for me" again to take it back.',
  seenIt: 'Seen it',
  seenNote: 'Marked seen. It waits for your rating on Rate, and leaves this list.',
  rateIt: 'Rate it',
  disagreeEmpty: 'Nothing here. A title appears here when you have both rated it and your ratings are two or more steps apart.',
  partnerChanged: 'Your pair has changed since this page was loaded. Nothing was switched on. Look at the switch again.',
};

/** AC-62's sentence, with the other's name. */
export const lovedText = (name: string): string => `${name} will see titles you rated Loved that they have not seen, and you will see which of your Loved titles they have not seen.`;
/** Screen 13, "Show each other": the heading of the second list, and what each list holds (AC-63, AC-64). */
export const showThem = (name: string): string => `Show ${name}`;
export const showMeLead = (name: string): string => `Titles ${name} rated Loved that you have not seen.`;
export const showThemLead = (name: string): string => `Your Loved titles that ${name} has not seen.`;
/** AC-68: the empty states, which say what would fill the list and hold no count of the other's activity. */
export const showMeEmpty = (name: string): string => `Nothing here yet. A title appears here when ${name} rates it Loved and you have not seen it.`;
export const showThemEmpty = (name: string): string => `Nothing here yet. A title appears here when you rate it Loved and ${name} has not seen it.`;
export const showOff = (name: string, mine: boolean): string => mine
  ? `"Share my Loved list" is on for you. These lists start when ${name} switches it on too.`
  : `"Share my Loved list" is off. These lists work when you and ${name} have both switched it on, on the Pair page.`;

/** AC-61: what the screen is doing while it fetches the details of candidates. */
export const newDetails = (n: number): string => `Checking the details of ${n} title${n === 1 ? '' : 's'}`;

/** AC-55: before "New for both" is shown. */
export const needMore = (n: number, media: 'movie' | 'tv'): string => `Rate ${n} more ${media === 'movie' ? (n === 1 ? 'film' : 'films') : n === 1 ? 'series' : 'series'} to see suggestions for both of you.`;
export const partnerNotReady = (name: string): string => `${name} has not rated enough yet.`;
/** The thresholds of AC-55: 20 films, 10 series. */
export const NEED = { movie: 20, tv: 10 } as const;

/** AC-58: a suggestion's reason, in words. */
export function reasonText(r: { kind: string; via?: string; name?: string }, media: 'movie' | 'tv'): string {
  if (r.kind === 'well_known') return T.wellKnown;
  const who = r.kind === 'both' ? 'which you both liked' : 'which you liked';
  const name = `\u201c${r.name ?? 'a title'}\u201d`;
  if (r.via === 'recommends') return `TMDB recommends it for ${name}, ${who}`;
  if (r.via === 'maker') return `${media === 'movie' ? 'Same director as' : 'Same creator as'} ${name}, ${who}`;
  return `Shares cast with ${name}, ${who}`;
}

/** AC-56: the person's own test, in words. */
export function testText(r: { liked: number; not_liked: number; ours: number | null; popular: number | null; passes: boolean }, media: 'movie' | 'tv'): string[] {
  const kind = media === 'movie' ? 'films' : 'series';
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const out: string[] = [];
  if (r.ours !== null && r.popular !== null)
    out.push(`Each ${media === 'movie' ? 'film' : 'series'} you rated was hidden in turn and scored from the rest. Paired with one you did not like, a title you liked scored higher ${pct(r.ours)} of the time; ordering by popularity alone got ${pct(r.popular)}.`);
  if (r.liked < 10 || r.not_liked < 5)
    out.push(`The test needs at least 10 ${kind} you liked and 5 you did not (you have ${r.liked} and ${r.not_liked}), so it does not pass yet.`);
  else out.push(r.passes ? 'It passes: it beat popularity by at least 5 points.' : 'It does not pass: it needs to beat popularity by at least 5 points.');
  return out;
}

/** AC-50: the question, and the note above the rating buttons of a title already marked seen, with the other's name. */
export const togetherAsk = (name: string): string => `${name} says you watched this together. Seen it?`;
export const togetherNote = (name: string): string => `${name} says you watched this together.`;
/** AC-49: what "We watched this together" does, with the other's name. */
export const togetherText = (name: string): string => `${name} is asked "Seen it?" about this title, and learns only that you say you watched it together. You are not told the answer. It ends "Keep to myself" on this title.`;
/** AC-47: "You watched N episodes". */
export const episodesLine = (n: number): string => `You watched ${n} episode${n === 1 ? '' : 's'}`;

/** AC-32's sentence, with the other's name. */
export const shareText = (name: string): string => `${name} can learn which titles you have rated, never what you thought, and you can learn theirs.`;

/** AC-37's two lines, with the other's name (CR-37: a kept rating still counts in suggestions for two, D-91). */
export const keepText = (name: string): string[] => [
  `${name} can still see your rating if they rate it too.`,
  'Suggestions for two still leave the title out, and your rating still counts in them.',
];

/** CR-34 option (b), the owner's choice, in plain words: the disclosure on screen 5 (AC-6) and the About page (AC-22). */
export const FACTS_DISCLOSURE =
  "If the other person in your pair uses programming tools to get around the app, they can find out what you thought of a title they choose, such as whether you liked it, without rating it themselves. This is accepted because a pair is just two people, one invited by the other.";

/** AC-31: the key of each rating button, and of Can't remember and Undo. */
export const KEYS: Record<string, string> = { 4: '4', 3: '3', 2: '2', 1: '1', skip: '0', undo: 'U' };

/** Screen 5's text (AC-6), with S3-3's admin sentence and CR-34's disclosure. */
export function acceptText(inviter: string): string[] {
  return [
    "Once you accept, you see each other's name, and each other's rating of a title when you have both rated it.",
    "Anyone can learn the other's rating of a title by rating it themselves.",
    "Suggestions for two are worked out from both sets of ratings, so a suggestion says something about the other's taste, though it never shows a rating. They also leave out what either of you has seen, so they, and how fresh a title's details are, can hint at what you have watched.",
    FACTS_DISCLOSURE,
    'When the app is used normally, nothing else you watched or thought is shared unless you choose to.',
    `${inviter} is a HintWise admin, so the app also shows them your email address and when you first and last used it. Being an admin shows them none of your ratings.`,
    `Outside the app, whoever runs HintWise's database can read everything you mark and rate; for this app, take that to be ${inviter}.`,
  ];
}
