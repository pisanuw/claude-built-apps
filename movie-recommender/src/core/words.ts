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
};

/** Screen 5's text (AC-6), with S3-3's admin sentence. */
export function acceptText(inviter: string): string[] {
  return [
    "Once you accept, you see each other's name, and each other's rating of a title when you have both rated it.",
    "Anyone can learn the other's rating of a title by rating it themselves.",
    "Suggestions for two are worked out from both sets of ratings, so a suggestion says something about the other's taste, though it never shows a rating. They also leave out what either of you has seen, so they, and how fresh a title's details are, can hint at what you have watched.",
    'In the app, nothing else you watched or thought is shared unless you choose to.',
    `${inviter} is a HintWise admin, so the app also shows them your email address and when you first and last used it. Being an admin shows them none of your ratings.`,
    `Outside the app, whoever runs HintWise's database can read everything you mark and rate; for this app, take that to be ${inviter}.`,
  ];
}
