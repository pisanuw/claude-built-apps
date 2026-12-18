/**
 * The privacy note (AC-73, with CR-6) at `#/privacy`, and the class join step's words (AC-68), which link to it.
 * test/m5-ui.test.ts reads both and fails if either lacks the sentences AC-68 and AC-73 name.
 */
import { el } from './dom.ts';

/** AC-73: the sign-in record, and nothing else tracked beyond the platform's visit counts (owner, 14 December 2026, decision 3). */
export const PRIVACY_VISITS =
  'When you sign in, Bot Ladder records the first and the last time you used it (the last time is updated at most once an hour). Apart from HintWise\'s own cookieless visit counts, no tracking is added.';
/** AC-73 with CR-6: what HintWise admins can see, and why; the second sentence is the owner's (14 December 2026, decision 3). */
export const PRIVACY_ADMINS = 'HintWise admins can see every ladder, class ladders too (handles, bot names, results and replays), to remove abusive names. Admins see each player\'s email address and when they last signed in.';
/** AC-73: the runner reads what is entered. */
export const PRIVACY_RUNNER = "The ladder's runner reads the source of every bot entered in a ladder, to play its matches.";

/** AC-68's join step, with CR-6's second sentence. */
export const JOIN_TEACHER = 'Your teacher can read the code of bots you enter here.';
export const JOIN_ADMINS = 'HintWise admins can also see this ladder (names, results and replays) to remove abusive names.';

export const PRIVACY_PARAGRAPHS: readonly string[] = [
  'Bot Ladder keeps what you save while you are signed in: your display name, your bots and every version of them, your saved replays, your ladder entries and their results, and the class ladders you teach or joined.',
  PRIVACY_VISITS,
  "A bot's source is private unless you switch Share source on. In a class ladder, its teacher can read the source of the bots entered there while the entry is not withdrawn.",
  PRIVACY_RUNNER,
  PRIVACY_ADMINS,
  'Public ladders, their standings, matches and replays can be seen by anyone, signed in or not. A class ladder is seen by its members, and by HintWise admins.',
  'Export my data and Delete all my data are in My bots; Delete my account is in the account panel at the top.',
];

/** The join step's text with its link to the note (AC-68). */
export function joinNote(): HTMLElement {
  return el('p', { class: 'join-note', id: 'join-note' }, `${JOIN_TEACHER} ${JOIN_ADMINS} `, el('a', { href: '#/privacy' }, 'Read the privacy note.'));
}

export function mountPrivacyPage(root: HTMLElement): void {
  root.replaceChildren(
    el('section', { class: 'pane privacy', 'aria-labelledby': 'privacy-heading', id: 'privacy-note' }, el('h2', { id: 'privacy-heading' }, 'Privacy'), ...PRIVACY_PARAGRAPHS.map((p) => el('p', {}, p))),
  );
}
