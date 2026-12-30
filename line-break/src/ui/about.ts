/**
 * `#/about` (AC-34, AC-35, AC-55): how the scoring works, the credits (each level's source, the font with its licence,
 * and World 3's hyphenation patterns with their authors and licence) and what is stored. The personal-data sentences follow SPEC section 5's table: visits, counted without cookies;
 * progress in this browser; and, from milestone 1b (AC-15), the anonymous first answers and the device id their hash
 * is made from; from milestone 3 (AC-53), signed-in progress, the sign-in record and the sign-in panel's two items;
 * from milestone 5 (AC-65, AC-67), the rule in the browser and in the account, and World 4's results; from milestone 6
 * (AC-69), instructors' classes, class members and their answers, the class this browser joined, and the sound choice.
 * HANDOFF.md lists each claim with the code that bears it out.
 */
import { LEVELS } from '../levels';
import { WORLD4_SOURCES } from '../levels/world4-sources';
import { h } from './dom';

/** The fonts the app serves (test/site.test.ts pins each file). */
export const FONTS = [
  { name: 'IBM Plex Mono', files: ['IBMPlexMono-Regular-Latin1.woff2', 'IBMPlexMono-SemiBold-Latin1.woff2'], licence: 'SIL Open Font License, version 1.1', licenceFile: 'licences/IBM-Plex-Mono-OFL.txt', by: 'IBM Corp.' },
  { name: 'IBM Plex Serif', files: ['IBMPlexSerif-Regular-Latin1.woff2'], licence: 'SIL Open Font License, version 1.1', licenceFile: 'licences/IBM-Plex-Serif-OFL.txt', by: 'IBM Corp.' },
] as const;

/** World 3's hyphenation patterns (AC-55): used by the level compiler only; test/world3.test.ts pins the file. */
export const PATTERNS = {
  name: 'TeX’s US English hyphenation patterns',
  file: 'hyph-en-us.tex',
  package: 'hyph-utf8',
  authors: ['Frank M. Liang', 'Donald E. Knuth', 'Gerard D.C. Kuiken'],
  licence:
    'Copying and distribution of this file, with or without modification, are permitted in any medium without royalty provided the copyright notice and this notice are preserved.',
  licenceFile: 'licences/hyphenation-patterns.txt',
} as const;

export const STORED = {
  visits:
    'Visits are counted by HintWise’s own analytics, without cookies: which page was opened and for how long, the sites of links followed, script errors, and three events of the game (a level started, a level solved and whether the setting was optimal, a world finished). They hold the level’s number, never anything you type. Nothing is sent when your browser asks for Global Privacy Control or Do Not Track. The visitor count is a hash with a salt that is thrown away each day, so two days cannot be linked, and your IP address is not stored.',
  visitsKept:
    'The counts are kept in HintWise’s database with no set end date; nothing in the game deletes them, and none of them can be traced back to you. Only HintWise’s administrators see them, as totals.',
  browser:
    'Your progress stays in this browser: the breaks you place, your move counts, your undo steps and your best setting for each level, kept in its local storage. Signed out, apart from your first answer to each level (below), it is never sent anywhere. It is kept until you clear it: “Clear it” on Your progress, “Delete my data”, or clearing this site’s data in your browser deletes it. A class you joined is kept apart (below): “Clear it” and “Delete my data” leave it. Anyone who uses this browser can see it.',
  answers:
    'Your first answer to each level is sent, with no name and no account, so that every player can see where they land: its break positions, its move count, and a code made from this browser’s device id and the level by a one-way hash. The server scores it again and keeps it in HintWise’s database with no end date, within fixed limits on how many are kept; nothing in the game deletes it. Anyone sees them grouped, as each level’s histogram, with no code and no time; whoever administers the database can see each stored row. An answer holds nothing that points to you, so it cannot be picked out to delete.',
  rule:
    'Your World 4 rule is kept in this browser’s local storage too (line-break:rule), with the best World 4 result this browser has had counted (line-break:w4). Signed out, the rule never leaves this browser. Both are kept until you clear them: “Clear it” on Your progress, “Delete my data”, or clearing this site’s data deletes them; the counted result also goes when someone signs out here. Anyone who uses this browser can see them.',
  results:
    'In World 4, “Submit” sends the ten settings your rule made, the steps your browser counted, and a code made from this browser’s device id and World 4 by a one-way hash; your rule itself is never sent. A result is sent only when it beats the best this browser has had counted. Results are kept and seen as first answers are: with no end date, within fixed limits (at most 20 of one code), grouped in World 4’s histogram for anyone, and row by row by whoever administers the database; they cannot be picked out to delete.',
  device:
    'This browser keeps the device id that code is made from: 32 random characters in its local storage, never sent anywhere. Clearing this site’s data deletes it; your next answer then gets a new code. “Clear it” and “Delete my data” on Your progress, a sign-out and another person signing in here replace it with a new one too.',
  signIn:
    'Signing in is optional, with Google or a 6-digit code sent to your email address, through HintWise’s shared sign-in (one account for every HintWise app). It keeps your progress in your account, so it shows on every device you sign in on.',
  account:
    'Signed in, your best setting for each level (its break positions, its move count, the level’s version and when it was saved) is kept in HintWise’s database until you delete it or your account. When you sign in, the best settings this browser holds are added to your account (the better score of each level wins), its other progress moves to your copy on this browser, and the browser’s signed-out copy is emptied. While you are signed in, this browser keeps its copy of your progress apart, under your account’s id, with a note of any level not yet saved to your account; signing out removes both, and the browser gets a new device id. If your session ends another way (it expires or is revoked), your copy stays in this browser, shown to no one, until you sign in here again, use “Delete my data”, or clear this site’s data. You and whoever administers the database can see it. “Delete my data” on Your progress deletes it, with this browser’s copy; “Delete my account” deletes it too.',
  ruleAccount:
    'Signed in, your World 4 rule is also kept in your account (its text and when it was saved) until you delete it or your account: “Delete my data” deletes it, with this browser’s copy, and “Delete my account” deletes it too. You and whoever administers the database can see it, and it is in “Download my data”. While you are signed in, this browser keeps its copy of your rule apart, under your account’s id; signing out removes it, and if your session ends another way it stays in this browser, shown to no one, until you sign in here again, use “Delete my data”, or clear this site’s data. When you sign in, a rule this browser holds moves to your copy; if your account already has a different rule, your account’s is shown and the browser’s is offered beside it, and nothing is replaced until you choose. If your rule is deleted from your account on another device while this browser holds newer work it never saved, that work stays here, the page says so, and it goes to your account again only when you run it or leave the editor.',
  record:
    'Signing in also keeps a sign-in record: your email address and name in HintWise’s shared sign-in, and in this game when you first came and when you last came (updated at most once an hour). It is kept until you delete your account; “Delete my data” keeps it. If another app on HintWise’s shared sign-in still uses your sign-in, “Delete my account” deletes this game’s record and keeps the sign-in itself, and says so. You and HintWise’s administrators can see it (your email address, name, first and last visit). While you are signed in, this browser keeps your sign-in session in its local storage; signing out removes it.',
  panel:
    'The sign-in panel keeps two things in this browser’s local storage: a random browser id (hintwise.browserId), sent with a request for a code so that the code works only in the browser that asked for it, and the time you last asked for a code (hintwise.signInCodeAt), never the address or the code. The browser id stays until this site’s data is cleared; the time, until a code signs you in or the site’s data is cleared. Pressing “Sign in with Google”, or sending a code, also notes the screen open then (line-break:return), so that a sign-in that leaves the page comes back to it; the note is removed when that sign-in comes back, when you sign in here without leaving the page, and when you sign out.',
  export:
    '“Download my data” on Your progress saves a file with your progress, your saved rule, your classes (each with its name, code and members: their nicknames as two word numbers, when they joined, and their answers) and your first and last visit, and, added by the page from your sign-in, the email address and name of your account (“none” when it has no name). A class you joined as a student is left out of it: what that class recorded is in the instructor’s file.',
  classes:
    'An instructor who makes a class link keeps the class in HintWise’s database: its name and its 8-character code, with when it was made. It is kept until the instructor deletes the class, uses “Delete my data” or deletes their account. The instructor sees it, and anyone with the link sees the class’s name. It is in the instructor’s “Download my data”.',
  members:
    'Joining a class needs no account. The class keeps a member as a nickname, stored as two word numbers (the words ship with the game), and a code made from this browser’s device id and the class code by a one-way hash; and, for each level, the member’s first setting in the class and its move count, and their newest World 4 results with their steps (break positions only: the scores are worked out from them). They are kept until the member presses “Leave class”, the instructor removes them or deletes the class, or the instructor uses “Delete my data” or deletes their account. A membership is not tied to an account: your own “Delete my data” and “Delete my account” leave it. Once this browser’s storage is cleared, only the instructor can remove the member. The instructor sees each nickname with its settings, moves and scores, and has them in their “Download my data”; classmates see the class’s results grouped, with no nickname; whoever administers the database can see each row. No request made for a class carries your sign-in, even when you are signed in.',
  classNote:
    'This browser keeps the class you joined in its local storage (line-break:class): its code and name, your nickname, the code you joined with, your first setting of each level in the class and your best World 4 result there. It is kept until you leave the class, until the game learns you were removed or the class was deleted, or until this site’s data is cleared; “Clear it” and “Delete my data” on Your progress leave it, and you stay in the class. Signed in, it is kept under your account’s id instead, and signing out forgets it on this browser (you stay in the class until the instructor removes you). If a sign-in ends while no page of the game is open (for example when the account is deleted on another device), the class stays in this browser, shown to no one, until that person signs in here again, someone else signs in here (then it is forgotten, and this browser gets a new device id) or this site’s data is cleared; a class joined here while nobody is signed in meanwhile gets a new device id first. While this browser keeps a sign-in the game could not check just then (for example offline), the class link offers no Join until it can. A class joined while signed out moves to the account you sign in to, unless that account already keeps one here; then it stays for when nobody is signed in. Anyone who uses this browser can see it.',
  sound:
    'The sound switch’s choice is kept in this browser’s local storage (line-break:sound) until this site’s data is cleared. Sound is off until you turn it on, and the sounds are made in the browser: no sound file is loaded.',
  processors:
    'Who handles data: Netlify serves the pages and runs the function that checks answers and class answers, so it receives every visitor’s IP address, as any web host does; Cloudflare runs the address’s DNS, and its Turnstile check may be asked for when one address or browser asks for many sign-in codes; Supabase (US East) holds the visit counts, the anonymous answers and World 4 results, the classes with their members and answers, the sign-in, and your account’s progress and saved rule; Resend sends the sign-in email, through HintWise’s sign-in service; Google signs you in when you choose “Sign in with Google”.',
} as const;

export function renderAbout(): HTMLElement {
  const sources = h('ol', { class: 'sources' },
    ...[...LEVELS, ...WORLD4_SOURCES].map((l) =>
      h('li', {},
        h('strong', {}, l.title), ` (${l.id}): ${l.source.author}, `, h('cite', {}, l.source.work), `, first published ${l.source.published}`,
        l.source.translator ? `, translated by ${l.source.translator}` : '',
        l.source.excerpt ? `; ${l.source.excerpt}` : '', '.'),
    ),
  );
  return h('section', { class: 'screen about', 'aria-labelledby': 'about-title' },
    h('h1', { id: 'about-title', tabindex: '-1' }, 'About Line Break'),
    h('h2', {}, 'How the scoring works'),
    h('p', {}, 'In World 1 every letter is as wide as every other, and the column is a number of characters wide. You choose where each line ends. A line’s empty space is the column’s width minus its letters and the spaces between its words; its cost is that number squared, so one line 4 short (16) costs more than two lines 2 short (4 and 4). The last line is free. A line may not cross the ruled edge.'),
    h('p', {}, 'The greedy setting fills each line as full as it can before starting the next, the way most word processors do. It often leaves one line very short, and squares punish that. The best setting is found by dynamic programming, the idea behind Knuth and Plass’s line breaking in TeX: for every place a line could end, it keeps the cheapest way to set the words before it, then follows the cheapest choices back from the end.'),
    h('p', {}, 'In World 2 the paragraphs are set in IBM Plex Serif, every letter at its own width (measured from the font file, in units of a thousandth of an em), and the spaces stretch and shrink so that each line but the last reaches the edge. A space may grow by its own width or shrink by half of it. A line’s ratio r is how far its spaces must stretch (or shrink, below 0) as a share of what they may; its badness is 100 × |r|³, rounded, at most 10,000. A line whose badness is over the level’s tolerance is too loose or too tight, and one that would have to shrink more than its spaces allow is overfull: neither is allowed. A line costs (10 + badness)² demerits, as in TeX; the last line may stretch freely. The lowest total of demerits wins.'),
    h('p', {}, 'In World 3 a line may also end inside a word, at a hyphenation point (a small mark between two parts of the word), found with TeX’s US English hyphenation patterns: at least 2 letters before a point and 3 after it. Such a line is drawn with a hyphen, counted in its width. A line’s demerits then add the terms of the level, with TeX’s values: 50² = 2,500 for a line that ends with a hyphen, 10,000 for the second of two hyphenated lines in a row, 5,000 for a hyphen before the last line, and 10,000 when a line’s fitness class (tight, decent, loose or very loose) is more than one away from the line before it; and, this game’s own rule, 2,500 for a last line narrower than a quarter of the column. The first five levels bring the terms in one at a time, and every level lists its numbers under “Rules of this level”. Because a line’s cost can depend on the line before it, the best setting looks further than one line ahead: the dynamic program keeps each place a line can end once for each fitness class a line ending there can have.'),
    h('p', {}, 'In World 4 you write the program instead: a small rule, breakLines(p), in a part of JavaScript, run by this page’s own interpreter in your browser, one step for each piece of the rule it runs. It sets ten paragraphs, scored as World 3 is: paragraphs 1 to 6 with only the terms of a line on its own, 7 to 10 also with the terms between neighbouring lines. A submitted result is scored again by the server from the settings alone.'),
    h('p', {}, 'After any setting, “Show how it was found” writes out the dynamic program step by step: for each place a line can end, the lines that could end there, what each costs, and the cheapest way to get there.'),
    h('p', {}, '“Optimal” means your total equals the best possible; “Better than greedy” means it is lower than greedy’s; “Set” means it is greedy’s or higher.'),
    h('h2', {}, 'The paragraphs'),
    h('p', {}, 'Every paragraph was first published in 1930 or earlier, by a writer who died in 1955 or earlier, so it is in the public domain in the United States and where copyright lasts the author’s life plus 70 years.'),
    sources,
    h('h2', {}, 'The typeface'),
    ...FONTS.map((f) => h('p', {}, `${f.name}, by ${f.by}, under the ${f.licence}: `, h('a', { href: f.licenceFile }, 'the licence'), '. The fonts are served by this site; no font or script comes from another site.')),
    h('h2', {}, 'The hyphenation patterns'),
    h('p', {}, `World 3’s hyphenation points were found with ${PATTERNS.name} (the file ${PATTERNS.file} of the ${PATTERNS.package} package), by ${PATTERNS.authors[0]}, ${PATTERNS.authors[1]} and ${PATTERNS.authors[2]}. Their licence: “${PATTERNS.licence}” The file is kept, unmodified, in this game’s source code; the pages hold only the points it gave. `,
      h('a', { href: PATTERNS.licenceFile }, 'The licence and the authors'), '.'),
    h('h2', {}, 'What is stored'),
    h('p', {}, STORED.visits),
    h('p', {}, STORED.visitsKept),
    h('p', {}, STORED.browser),
    h('p', {}, STORED.answers),
    h('p', {}, STORED.rule),
    h('p', {}, STORED.results),
    h('p', {}, STORED.device),
    h('p', {}, STORED.sound),
    h('h3', {}, 'Classes'),
    h('p', {}, STORED.classes),
    h('p', {}, STORED.members),
    h('p', {}, STORED.classNote),
    h('h3', {}, 'If you sign in'),
    h('p', {}, STORED.signIn),
    h('p', {}, STORED.account),
    h('p', {}, STORED.ruleAccount),
    h('p', {}, STORED.record),
    h('p', {}, STORED.panel),
    h('p', {}, STORED.export),
    h('h3', {}, 'Who handles data'),
    h('p', {}, STORED.processors),
    h('p', {}, 'There is no cookie notice: the game sets no cookie, and nobody has to sign in to play.'),
    h('p', {}, h('a', { href: '#/', class: 'button' }, 'Back to the levels')),
  );
}
