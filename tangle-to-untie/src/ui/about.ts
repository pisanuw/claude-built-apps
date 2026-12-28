/**
 * "How it works" (about.html; AC-37, AC-46): written into the page by the build, like the start drawing (AC-28), with
 * the app's own drawing code. Each of the three moves is shown before and after, taken from the 18-move way (move 2 a
 * slide, move 4 a pull apart, move 7 an untwist), with its region outlined before and the move's outline (AC-26) after.
 */
import { size, WAY, type Kind } from '../engine/engine';
import { onBoard, regionOfMove, regionPathData, strandCurveData, strandPathData, type Board, type Drawn } from '../draw/board';
import { moveMark } from '../draw/marks';
import { boardSvg } from '../draw/svg';
import { readLine, type Position } from './game';
import { crossings } from './words';

/** The pictures' size in px. */
export const PICTURE = 240;
export const GRID_NOTE = 'The loop is drawn on a grid, so it looks different from the drawings in those sources. It has the same crossings and regions.';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);

/** A drawing with outlines in its top layer (the board's own markup; nothing in it can be tapped). */
function picture(drawn: Drawn, label: string, outlines: (board: Board) => string[]): string {
  const board = onBoard(drawn, PICTURE);
  const svg = boardSvg({ drawn, board, lit: [], highlight: [], label });
  return svg.replace('<g class="overlay" pointer-events="none"></g>', `<g class="overlay" pointer-events="none">${outlines(board).join('')}</g>`);
}

export interface MoveShown {
  step: number;
  kind: Kind;
  name: string;
  sentence: string;
}

/** The three moves the page shows, by their step on the 18-move way (AC-37). */
export const SHOWN: readonly MoveShown[] = [
  {
    step: 2,
    kind: 'R3',
    name: 'Slide',
    sentence:
      'Slide: when a region has three crossings and one strand passes over (or under) both of the others, that strand slides across the region, and the count stays the same.',
  },
  {
    step: 4,
    kind: 'R2-',
    name: 'Pull apart',
    sentence: 'Pull apart: when one strand lies over the other at both crossings of a region with two, the two strands come apart and both crossings go.',
  },
  {
    step: 7,
    kind: 'R1-',
    name: 'Untwist',
    sentence: 'Untwist: a loop with a single crossing straightens out, and its crossing goes.',
  },
];

/** AC-50: section 5.6's privacy table, word for word, and the sentence under it. */
export const PRIVACY_HEAD = ['What', 'Where', 'Kept until', 'Deleted by', 'Who sees it', 'In the export'] as const;
export const PRIVACY_ROWS: readonly (readonly string[])[] = [
  ['Your current game and hint count', 'this browser', 'you start again or clear the browser', '"Start again", or clearing site data', 'you', 'no'],
  ['Your light or dark choice', 'this browser', 'you clear the browser', 'clearing site data', 'you', 'no'],
  ['Email and name of your HintWise account, shared by every HintWise app', 'Supabase, US East', 'the account is deleted', '"Delete my account"', 'you, HintWise admins', 'no'],
  ['Your first and last visit to this app', 'Supabase, US East', 'the account is deleted', '"Delete my account"', 'you, HintWise admins', 'yes'],
  [
    'Your saved solves (puzzle, moves, peak, hints, date, the line)',
    'Supabase, US East',
    'you delete them; only the newest 100 are kept',
    '"Delete all my solves", "Delete my account"',
    'you; the admin page shows only their number and your fewest moves',
    'yes',
  ],
  [
    'Counted visits and events (page, a short event name, counts; no name, account or cookie)',
    "HintWise's own counting, at auth.hintwise.org",
    'no end date is set',
    'not kept by person',
    'HintWise',
    'no',
  ],
];
export const PRIVACY_INTRO =
  'Signing in is optional: it keeps your solves, which you can see under "My solves", export and delete. Saving a solve sends its puzzle, moves, peak, hints and the line; the game in progress stays in this browser. What the app keeps, and where:';
export const SERVICES =
  'Supabase keeps sign-in and data; Netlify serves the pages; Cloudflare runs the domain and, for email sign-in, the Turnstile check; Resend sends the sign-in code; Google is used only if you choose Google sign-in. HintWise, which runs the database, can read what is stored there.';

/**
 * R4.1-1, CR-3, AC-50: section 5.6's paragraph under the services sentence, word for word: what sign-in itself keeps
 * in this browser, and the platform's log of code requests. Borne out by: the sign-in library's session under
 * `sb-auth-auth-token`, removed by a sign-out (local) or when a renewal is refused; `BROWSER_ID_KEY`, made by the first
 * request for a code and never removed, and `CODE_ASKED_KEY`, removed at sign-in (src/lib/auth.ts); the PKCE values of
 * a Google sign-in (`flowType: 'pkce'`, src/lib/supabase.ts), which can stay after the return (acceptance/m4.md, CR-3)
 * until a sign-out removes them all; the platform's `sign_in_requests` (HMAC keys, pruned after 30 days) and
 * `sign_in_codes` (an HMAC of the code; the row goes when the code is used, or is pruned an hour after it runs out).
 */
export const SIGN_IN_KEPT =
  'Signing in also keeps a few things in this browser. While you are signed in, it keeps your sign-in, until you press "Sign out" or the sign-in ends. That is your email address, your account\'s id, the keys that keep you signed in, how you signed in, the account\'s dates (such as when it was made and last signed in), your name and picture address where the account has them and, if you have used Google sign-in, Google\'s own id for you. Asking for a code by email keeps a random id for this browser, which the sign-in service uses against abuse. The id is sent with each request for a code and each code you type. It stays after "Sign out" and after "Delete my account", until you clear the site\'s data. The time of your last code request is kept until your next sign-in. Signing in with Google keeps a one-time value that checks Google\'s answer, until you sign out or clear the site\'s data. HintWise\'s sign-in service logs each request for a code for 30 days. The log holds your email address, your network address and the browser id only as keyed hashes, never as plain text. The code itself is kept only as a keyed hash, until it is used or soon after its 10 minutes are up.';

function privacyTable(): string {
  const head = PRIVACY_HEAD.map((h) => `<th scope="col">${esc(h)}</th>`).join('');
  const rows = PRIVACY_ROWS.map((r) => `<tr>${r.map((c, i) => `<td data-label="${esc(PRIVACY_HEAD[i])}">${esc(c)}</td>`).join('')}</tr>`).join('');
  return `<table class="privacy-table"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
}

function figure(line: readonly Position[], m: MoveShown): string {
  const after = line[m.step];
  const before = after.before as Position;
  const move = after.move;
  /* c8 ignore next */
  if (!move || move.kind !== m.kind) throw new Error(`step ${m.step} of the 18-move way is not a ${m.name.toLowerCase()}`);
  const region = regionOfMove(before.drawn, move);
  const mark = moveMark(before.diagram, move);
  const nb = size(before.diagram);
  const na = size(after.diagram);
  const left = picture(before.drawn, `Before the ${m.name.toLowerCase()}: ${crossings(nb)}; the region is outlined.`, (b) => [
    `<path class="outline" d="${regionPathData(before.drawn, b, region)}"/>`,
  ]);
  const right = picture(after.drawn, `After the ${m.name.toLowerCase()}: ${crossings(na)}; the place of the move is outlined.`, (b) => [
    ...mark.regions.map((r) => `<path class="outline" d="${regionPathData(after.drawn, b, r)}"/>`),
    ...mark.strands.map((d) => `<path class="outline" d="${strandCurveData(after.drawn, b, d)}"/>`),
    ...(mark.circle ? [`<path class="outline" d="${strandPathData(after.drawn, b)}"/>`] : []),
  ]);
  return [
    `<figure class="move-shown" data-kind="${m.kind}" data-step="${m.step}">`,
    `<div class="pair"><div class="pic"><p class="pic-label">Before: ${crossings(nb)}</p>${left}</div>`,
    `<div class="pic"><p class="pic-label">After: ${crossings(na)}</p>${right}</div></div>`,
    `<figcaption>${esc(m.sentence)} <span class="from-way">(Move ${m.step} of the 18-move way.)</span></figcaption>`,
    '</figure>',
  ].join('');
}

/** The page's main content. */
export function aboutContent(): string {
  const game = readLine(WAY, 18);
  /* c8 ignore next */
  if (!game) throw new Error('the 18-move way does not play');
  const replay = `./#r=1:${WAY}`;
  return [
    '<header class="top-bar"><h1>How it works</h1><div class="top-links"><a class="top-link" href="./">Play the puzzle</a><hw-theme-toggle></hw-theme-toggle></div></header>',
    '<main class="about">',
    '<p class="lead">Tangle to Untie gives you a loop with 11 crossings that is not knotted: it can be untied to a plain circle. The catch is that no move makes it smaller at the start. You have to make it bigger first.</p>',
    '<h2>The three moves that never add a crossing</h2>',
    '<p>These are the lit moves of the puzzle: a region where one of them is possible is tinted, and has a button. Each picture is drawn by the puzzle itself, from its own 18-move way.</p>',
    ...SHOWN.map((m) => figure(game.line, m)),
    '<p>Two more moves add crossings: a <strong>twist</strong> puts a small loop in any strand (one crossing more), and a <strong>push</strong> slides one strand over or under another across a region (two more). All five are Reidemeister moves: they change the drawing, never the loop.</p>',
    '<h2>Why the first move must add a crossing</h2>',
    '<p>At the start no region has one crossing on its edge, so there is nothing to untwist, and none has three, so there is nothing to slide. Seven regions have two crossings, but in each of them a strand goes over at one crossing and under at the other, so none can be pulled apart. With no lit move, the only moves are a twist or a push, and both add crossings. Of the 88 possible first twists, 14 open a slide and 74 do not. Without going above 12 crossings, the fewest moves to the circle is 18.</p>',
    '<h2>Where the loop comes from</h2>',
    '<p>It is Goeritz\'s 11-crossing unknot (L. Goeritz, 1934, Abh. Math. Sem. Univ. Hamburg 10). The puzzle reads it from two sources, which give the same diagram: ' +
      'L. H. Kauffman and S. Lambropoulou, <a href="https://arxiv.org/abs/math/0601525">"Hard unknots and collapsing tangles"</a> (Figure 32), and ' +
      'B. A. Burton and others, <a href="https://arxiv.org/abs/2104.14076">"Hard diagrams of the unknot"</a> (Appendix A). ' +
      `${esc(GRID_NOTE)}</p>`,
    '<h2>For teaching</h2>',
    `<p class="teaching">The puzzle is a small, concrete case of a search that gets stuck: every obvious step is blocked, and the way forward starts with a step back. Open <a href="${esc(replay)}">one shortest way, 18 moves without going above 12 crossings</a>, and step through it with Next while the chart climbs from 11 to 12 before it falls; or let a class try first, then compare the replay links they copy. Two minutes, no maths needed.</p>`,
    '<h2>What is stored</h2>',
    '<p class="privacy">Visits are counted without cookies, with counts only. A game in progress (its moves and the hints taken, and the warm-up\'s too) and your light or dark choice are kept in this browser, not on a server: a game until you press Start again, play on from a replay or clear the site\'s data (a finished warm-up goes when you go on to the real one), and lines over 5,000 moves are not kept. The pages come from Netlify, and the domain is run by Cloudflare.</p>',
    `<p class="privacy-intro">${esc(PRIVACY_INTRO)}</p>`,
    privacyTable(),
    `<p class="privacy-services">${esc(SERVICES)}</p>`,
    `<p class="privacy-signin">${esc(SIGN_IN_KEPT)}</p>`,
    '</main>',
  ].join('');
}

/** Writes the content into about.html's `<div id="about"></div>` (the Vite plugin in vite.config.ts). */
export function withAbout(html: string): string {
  const marker = '<div id="about"></div>';
  if (html.split(marker).length !== 2) throw new Error('about.html needs exactly one empty <div id="about"></div>');
  return html.replace(marker, `<div id="about">${aboutContent()}</div>`);
}
