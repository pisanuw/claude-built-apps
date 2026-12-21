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
  // Top-tier recheck TR-tps-12: the shared board, and what the admin panel shows.
  "If the organiser shares a season's board, anyone with the link sees it without signing in: every player's nickname, days solved, streaks and stages solved, never emails.",
  "HintWise admins can see the email and account name of everyone who has signed in to the app, when they first and last used it, and how many groups they run and joined",
  "They do not see nicknames or answers.",
  "Player data in a group is deleted after the organiser's retention",
  // TR-tps-11: purge_expired deletes by group, after the last puzzle of any of its seasons.
  "counted from when the group's last puzzle closes, in any of its seasons",
  // Review RPT.1: only puzzles added before that date move it; data already deleted does not come back.
  'if the organiser adds another season\'s puzzles before that date, everything in the group is kept until that many days after the group\'s last puzzle closes, counting the new ones',
  'Someone who joins after that date is deleted at the next clean-up.',
  'A group with no puzzle at all keeps its players until they leave or the organiser removes them.',
  "The organiser can always see when each player solved, in the board's CSV file.",
  // TR-tps-13: what export_my_data holds, not "everything".
  '"Export my data" downloads one file of what the app keeps for you',
  'your wrong answers, as a count for each puzzle (not their times)',
  "The text of an input of an organiser's own puzzle is not in it",
  '"Delete my data" deletes it and keeps your account',
  '"Delete my account"',
];
