/** The page's words that the live region, the board's description and the static page share (AC-25, AC-28). */
import type { Kind } from '../engine/engine';

export const crossings = (n: number) => `${n} ${n === 1 ? 'crossing' : 'crossings'}`;

export const litCount = (k: number) => (k === 0 ? 'no lit move' : k === 1 ? '1 lit move' : `${k} lit moves`);

/** A move as the board's description names it: "Last move: a slide." */
export const A_MOVE: Record<Kind, string> = {
  'R1-': 'an untwist',
  'R2-': 'a pull apart',
  R3: 'a slide',
  'R1+': 'a twist',
  'R2+': 'a push',
};

/** A move as Undo names it: "Undone: the slide." */
export const THE_MOVE: Record<Kind, string> = {
  'R1-': 'the untwist',
  'R2-': 'the pull apart',
  R3: 'the slide',
  'R1+': 'the twist',
  'R2+': 'the push',
};

/** The board's text description (AC-25): the count, how many lit moves, and the move that led here. */
export function boardLabel(n: number, lit: number, last: Kind | null): string {
  const facts = n === 0 ? 'a plain circle, 0 crossings' : `${crossings(n)}, ${litCount(lit)}`;
  return `The loop: ${facts}. ${last ? `Last move: ${A_MOVE[last]}.` : 'This is the start.'}`;
}

/**
 * N-m4-1 (D-71): after a failed renewal the sign-in library waits about a minute before it tries again, so for that
 * minute "Try again" fails even once the connection is back. Every failure sentence of a signed-in call says so.
 */
export const BACK_ONLINE = 'If you have just come back online, it can take a minute to work again.';
