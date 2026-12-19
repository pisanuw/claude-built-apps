/** Shared by test/m6.test.ts and test/m6-privacy.test.ts. */
/** AC-50's sentences: the privacy page fails the test if one is missing. */
export const PRIVACY_MUST = [
  "Your account's email, held by HintWise sign-in. It is never shown to your group.",
  'Your nickname in each group you join',
  'Your progress: the puzzle input you were handed, each stage you solved and when.',
  'Your wrong-answer counts',
  'When you first and last used the app',
  // Review R6.1-4: what the database keeps, not only the limit's 10 minutes.
  'deleted at the next clean-up after it is 10 minutes old; the clean-up runs at least once a day, so it is kept at most about a day',
  "The group's join code, and its share code if the organiser shares a board.",
  'Visits are counted without cookies',
  'Players are 13 or older',
  'Nothing is graded, and nothing is synced to a learning platform.',
  "HintWise admins can see group names, organisers' emails and nicknames",
  "Player data in a group is deleted after the organiser's retention",
  'Someone who joins after that date is deleted at the next clean-up.',
  'A group with no puzzle at all keeps its players until they leave or the organiser removes them.',
  "The organiser can always see when each player solved, in the board's CSV file.",
  '"Export my data" downloads everything the app keeps for you as one file.',
  '"Delete my data" deletes it and keeps your account',
  '"Delete my account"',
];
