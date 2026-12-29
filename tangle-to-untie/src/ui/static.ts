/**
 * The page before (or without) JavaScript (AC-28; SPEC section 5.4, last paragraph): the build writes the start
 * drawing into index.html with the same drawing code as the page, in the same boxes, so the first paint is the start
 * drawing and the footer the deploy adds does not jump; mount() then replaces it. Without JavaScript a note says what
 * the puzzle is and that it needs JavaScript.
 */
import { litMoves, size } from '../engine/engine';
import { litRegions, onBoard } from '../draw/board';
import { boardSvg } from '../draw/svg';
import { BOARD_FALLBACK, FIRST_MOVE, GOAL, SIGN_IN_SLOT } from './app';
import { startPosition } from './game';
import { boardLabel } from './words';

export const NEEDS_JS =
  'Tangle to Untie is a puzzle: this loop looks knotted, but it is not. Untie it to 0 crossings with the true moves of knot theory; no move makes it smaller until you first make it bigger. The puzzle needs JavaScript: turn it on in your browser to play.';

/** The page before JavaScript; with `signIn`, the header keeps the sign-in buttons' place, so it does not move when they come. */
export function staticApp(signIn = false): string {
  const drawn = startPosition().drawn;
  const board = onBoard(drawn, BOARD_FALLBACK);
  const lit = litRegions(drawn, board, litMoves(drawn.diagram));
  const n = size(drawn.diagram);
  const svg = boardSvg({ drawn, board, lit, highlight: [], label: boardLabel(n, lit.length, null) });
  return [
    `<header class="top-bar"><h1>Tangle to Untie</h1><div class="top-links"><a class="top-link" href="about.html">How it works</a>${signIn ? SIGN_IN_SLOT : ''}</div></header>`,
    '<main class="puzzle">',
    `<p class="goal">${GOAL}</p>`,
    `<p class="goal-next">${FIRST_MOVE}</p>`,
    `<noscript><p class="noscript">${NEEDS_JS}</p></noscript>`,
    '<div class="play"><div class="board-col">',
    `<div class="count-row"><p class="count-line"><span class="count">${n}</span><span class="count-word"> crossings</span></p></div>`,
    `<div class="board" data-board>${svg}</div>`,
    '</div></div>',
    '</main>',
  ].join('');
}

/** Writes the static page into index.html's `<div id="app"></div>` (the Vite plugin in vite.config.ts). */
export function withStaticApp(html: string, signIn = false): string {
  const marker = '<div id="app"></div>';
  if (html.split(marker).length !== 2) throw new Error('index.html needs exactly one empty <div id="app"></div>');
  return html.replace(marker, `<div id="app">${staticApp(signIn)}</div>`);
}
