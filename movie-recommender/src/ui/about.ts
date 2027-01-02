/**
 * The About and privacy page (AC-22; screen 15). It names only what exists in milestone 5: "Delete my account",
 * "Delete my data", "Download my data", the import, "We watched this together", "New for both" with "Test my
 * suggestions", and "Show me", "Show <name>", "We disagree", "Want to see" and "Not for me" with "Share my Loved list",
 * and the rows of section 5's personal data table that milestone 5 keeps (milestone 5 adds no row: "Want to see" and
 * "Not for me" are in the marks row, the Loved switch in the sharing row). Each claim is borne out by the code named in
 * projects/movie-recommender/HANDOFF.md ("Builder notes", milestones 1 to 5, the personal data claims).
 */
import { h } from './dom';
import { APP_NAME, FACTS_DISCLOSURE } from '../core/words';

export const TMDB_NOTICE_1 = 'This product uses the TMDB API but is not endorsed or certified by TMDB.';
export const TMDB_NOTICE_2 = 'This application uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.';
export const ADMIN_SENTENCE = 'The person who runs HintWise controls the database and could read it outside this app. For this app, take that to be the person who started the pair.';
export const ABOVE_TABLE = 'Whoever administers the database (here the person who runs HintWise, who is also one of the two of you) can read every row the database holds, whatever the app shows. "Who sees it" below is about the app unless it names the database.';

/** Section 5's personal data table, the rows that exist in milestone 5, in plain words. */
export const DATA_ROWS: [what: string, where: string, kept: string, who: string, download: string, processors: string][] = [
  ['Your email address and name from sign-in', 'Supabase Auth, and the HintWise profile that all HintWise apps share', 'Until you delete your account', 'You; HintWise admins, the person who started the pair among them; your name also to the other person, and to whoever holds an unused invitation from you; the database\'s administrator', 'No (it is your account\'s, not this app\'s)', 'Supabase; Resend, which sends the sign-in code email; Google, if you sign in with Google; Netlify, which runs this app\'s server function, sees them in passing when the page asks it for film information; it keeps none'],
  ['When you first and last used this app', 'This app\'s database (people)', 'Until you delete your account', 'You; HintWise admins; the database\'s administrator', 'Yes', 'Supabase'],
  ['Your pair, and when you joined it', 'This app\'s database (groups, members)', 'Until you leave the pair, are removed, press "Delete my data", or delete your account', 'The two of you see that you are paired; neither is shown when the other joined; the database\'s administrator', 'Yes (when you joined)', 'Supabase'],
  ['Your sharing choices ("Put each other\'s titles first" and "Share my Loved list")', 'This app\'s database (members)', 'Until you change it, someone new joins your pair, you leave the pair, press "Delete my data", or delete your account', 'You; the other person sees whether it is on; the database\'s administrator', 'Yes', 'Supabase'],
  ['An invitation: a fingerprint of its code (SHA-256), never the code itself', 'This app\'s database (invitations)', 'Until it is used or replaced, the pair ends, or the account that made it is deleted. It stops working after 7 days', 'Nobody in the app; the database\'s administrator can see that one exists and when it ends, not the code', 'No', 'Supabase'],
  ['"We watched this together" presses', 'This app\'s database (together)', 'Until you take it back, mark the title not seen or remove the mark, turn on "Keep to myself" on it, leave the pair, press "Delete my data", or delete your account', 'You; the other person sees the title and your name, nothing else; the database\'s administrator', 'Yes (your own presses; never the other person\'s answer)', 'Supabase'],
  ['What you marked as seen, your ratings, "Can\'t remember", "Keep to myself", "Want to see" and "Not for me", whether you answered a "Seen it?", the episode count from an import, and where a mark came from (a tap, Netflix or Prime Video)', 'This app\'s database (marks)', 'Until you change or remove the mark, press "Delete my data", or delete your account', 'You; the other person only as "What the other person can learn" says below; admins cannot see them in the app; the database\'s administrator can read all of it', 'Yes', 'Supabase'],
  ['Title names searched, including the names in a file you import', 'Not kept by this app', 'Only for the search', 'TMDB receives the names, not who you are', 'No', 'Netlify, which runs this app\'s server function; TMDB'],
  ['A file you import (Netflix or Prime Video)', 'Your browser\'s memory only; it is never sent', 'Until you close or leave the page', 'You', 'No', 'None'],
  ['Poster images, which your browser loads from TMDB\'s image server', 'Your browser\'s cache; the app does not keep them', 'As your browser decides', 'TMDB sees your IP address and which posters are asked for', 'No', 'TMDB'],
  ['Your light or dark choice, the decades you picked, and an invitation code being used', 'This browser', 'Until you change them; the invitation code for at most 1 hour', 'Whoever uses this browser', 'No', 'None'],
  ['Visits', 'HintWise\'s own visit counter (the page\'s path only, no cookies; an invitation code comes after # and is never sent)', 'As the platform keeps its counts', 'HintWise', 'No', 'Supabase'],
];

/** Milestone 4: how "New for both" is worked out, and that nothing of it is kept. */
export const SUGGESTIONS_TEXT = 'New for both is worked out each time you open it, by counting and fixed weights over both people\'s ratings and TMDB\'s facts about each title (genres, directors or creators, the first five cast, the decade, and the titles TMDB recommends for the ones you liked). Nothing is learned from the data, and no suggestion, score or test result is kept. TMDB\'s facts are stored once for everyone, with no person in them.';

export const BROWSER_KEEPS = [
  'the sign-in: your email address, your name and the keys that keep you signed in, until you press "Sign out";',
  'a random browser id that the email code is tied to; it stays after "Sign out";',
  'an invitation code you opened, for at most 1 hour;',
  'the decades you picked for the grid;',
  'your light or dark choice.',
];

export const CODE_LOG = 'When you ask for a sign-in code by email, HintWise\'s sign-in service keeps a log line of the request for 30 days. The line holds scrambled fingerprints of the address, the network and the browser id, never the address itself.';

export const LEARN = [
  'Pairing: each of you sees the other\'s name, and that they accepted.',
  'Both liked: for a title you have both rated Liked or Loved, each of you sees the other\'s rating. Nothing about other titles.',
  'Rating a title yourself: if you both then rated it Liked or Loved, the other\'s rating shows in Both liked. The app does not stop someone rating a title only to learn this.',
  'Putting each other\'s titles first, only while you have both switched it on: each of you can learn which titles the other has rated (over time, all they have not kept to themselves), never what they thought. "Keep to myself" takes a title out of it.',
  '"We watched this together", when one of you presses it: the other is asked "Seen it?" about that title, and learns that you say you watched it together. Nothing more: not your rating, not when, not what else you watched. You are not told their answer. If they say yes and rate it, their rating shows to you as any rating does (in Both liked, and, with titles put first, that they rated it).',
  'New for both: a title listed is one neither of you has marked seen (a title kept to yourself still counts as marked) and that the other person\'s ratings, as well as yours, score above 0. A title you might expect that is missing is one they marked, one their ratings score 0 or less, or one past the 30 shown. Where they rated a director or an actor only once, a suggestion can point to that rating. When the app is used normally, it never shows their ratings or scores as numbers, or which of their titles led to it, and the order comes from your ratings only. A reason names only a title you rated Liked or Loved ("which you both liked" when they did too, as Both liked shows), or says "Well known".',
  FACTS_DISCLOSURE,
  '"Show me" and "Show <their name>", only while you have both switched on "Share my Loved list": each of you sees the titles the other rated Loved that you have not seen, and which of your own Loved titles the other has not seen. Never another rating. A title missing from Show me is one they did not rate Loved, one they keep to themselves, or one your own ratings score below 0.',
  'A Loved title of yours missing from "Show <their name>" is one they marked seen or "Not for me" (never which of the two), one you keep to yourself, one you pressed "We watched this together" on, or one they answered a "Seen it?" about, whatever they answered. So after you take back "We watched this together", you can tell whether they had answered.',
  '"We disagree": for a title you have both rated two or more steps apart, each of you sees the other\'s rating. Nothing about other titles.',
  '"Want to see" is shown to you only. "Not for me" takes a title out of your New for both and Show me. A title missing from the other person\'s New for both or "Show <your name>" can be one you marked seen or "Not for me"; never which.',
  'Before New for both is shown: whether the other person has rated enough (yes or no), never how many.',
  'The heading of New for both says in one yes or no whether the method passed the test on both people\'s ratings. "Test my suggestions" shows each of you your own numbers only.',
  'Whether a title\'s stored facts are fresh or already fetched can show that the other person (or you, on another device) looked the title up, tapped, imported or rated it lately, or liked a title that TMDB recommends it for; never their rating. "Keep to myself" does not hide this.',
  'Nothing shows a count or a date of the other person\'s activity.',
];

export const DATA_TEXT = [
  'To get a copy of what this app keeps of yours: press "Download my data" on the Pair page (or on the first page, if you are no longer in a pair). It saves a JSON file with your marks and ratings (with title names where stored, and your "Want to see" and "Not for me"), the titles you pressed "We watched this together" on, your sharing choices, when you joined and when you first and last used the app. It holds nothing about the other person.',
  'To delete it but keep your HintWise account: press "Delete my data" in the same place and type DELETE to confirm. It removes your marks and ratings (with your "Want to see" and "Not for me") and your "We watched this together" presses, and ends your membership of the pair (if you started it, the pair ends for both of you). Afterwards the other person\'s "Both liked" is empty. A record of when you first and last used the app stays.',
];

export const DELETE_TEXT = 'To delete everything of yours: sign in, open your account at the top right and press "Delete my account". It deletes your HintWise account, which other HintWise apps share, and with it every row this app keeps about you: your marks and ratings, your "We watched this together" presses, your pair, your invitation and when you used the app. If you started the pair, the pair ends for both of you.';

export function aboutPage(): HTMLElement {
  const table = h('table', { class: 'data-table' },
    h('caption', {}, 'What this app keeps about you'),
    h('thead', {}, h('tr', {}, ...['What', 'Where', 'Kept until', 'Who sees it', 'In your download', 'Who processes it'].map((t) => h('th', { scope: 'col' }, t)))),
    h('tbody', {}, ...DATA_ROWS.map((r) => h('tr', {}, h('th', { scope: 'row' }, r[0]), ...r.slice(1).map((c) => h('td', {}, c))))),
  );
  return h('section', { class: 'about', 'aria-labelledby': 'about-h' },
    h('h2', { id: 'about-h' }, `About ${APP_NAME}`),
    h('p', {}, 'Two people tap what they have watched, say in private what they thought, and see what they both liked. It is private: only two invited people use it. It uses no AI model: what it shows comes from your own marks and ratings and from TMDB\'s public facts about films and series.'),
    h('p', {}, SUGGESTIONS_TEXT),
    h('div', { class: 'tmdb' },
      h('img', { src: 'tmdb-logo.svg', alt: 'TMDB', width: 83, height: 60, class: 'tmdb-logo' }),
      h('div', {}, h('p', {}, TMDB_NOTICE_1), h('p', {}, TMDB_NOTICE_2), h('p', {}, 'Film and series facts and posters come from ', h('a', { href: 'https://www.themoviedb.org/' }, 'themoviedb.org'), '.'))),
    h('h3', {}, 'Your data'),
    h('p', {}, ABOVE_TABLE),
    h('p', { class: 'admin-sentence' }, ADMIN_SENTENCE),
    h('div', { class: 'table-wrap', role: 'region', 'aria-label': 'What this app keeps about you', tabindex: 0 }, table),
    h('h3', {}, 'What the other person can learn'),
    h('ul', {}, ...LEARN.map((t) => h('li', {}, t))),
    h('h3', {}, 'What this browser keeps'),
    h('ul', {}, ...BROWSER_KEEPS.map((t) => h('li', {}, t))),
    h('p', {}, CODE_LOG),
    h('h3', {}, 'How to download or delete'),
    ...DATA_TEXT.map((t) => h('p', {}, t)),
    h('p', {}, DELETE_TEXT),
  );
}
