/**
 * The link to an arrangement (AC-21, AC-22): `#/c/` followed by the 20 numbers joined by dots. Reading one is capped
 * before it is split (the longest good link is 50 characters after `#/c/`), and linear in its length.
 */
import { CARDS, isArrangement } from './arrangements';

export const LINK_PREFIX = '#/c/';
/** 11 one-digit and 9 two-digit numbers and 19 dots: 50 characters. Anything longer is not an arrangement. */
export const LINK_MAX = 50;

export const linkHash = (cards: readonly number[]): string => `${LINK_PREFIX}${cards.join('.')}`;

/** The cards a link's part after `#/c/` holds, or null when it is not an arrangement of 1 to 20. */
export function cardsFromLink(text: string): number[] | null {
  if (text.length > LINK_MAX) return null;
  const parts = text.split('.');
  if (parts.length !== CARDS || !parts.every((p) => /^[1-9][0-9]?$/.test(p))) return null;
  const cards = parts.map(Number);
  return isArrangement(cards) ? cards : null;
}
