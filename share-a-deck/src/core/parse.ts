/**
 * The list parser (AC-46): a pasted text becomes the cards of a deck. Items are lines, or, in a text of one line,
 * items separated by commas, semicolons or tabs; a text whose lines end with a comma is a comma list wrapped over
 * lines (DECISIONS D-80). Each item loses its bullet or number, its quotation marks and its extra spaces; empty, too
 * long and repeated items are dropped (case and accents ignored, the first spelling kept), and at most 200 are kept.
 * Pure and linear in the text's length.
 */
import { drawable, MARK_RANGES } from './kidsafe';
import { LIMITS } from './limits';

/** A pasted text longer than this is read only up to it (the paste box has the same `maxlength`). */
export const PASTE_MAX_CHARS = 100_000;

export interface Dropped {
  repeated: number;
  empty: number;
  tooLong: number;
  beyondLimit: number;
}

export interface Parsed {
  cards: string[];
  dropped: Dropped;
}

const MARKS = new RegExp(`[${MARK_RANGES.map(([a, b]) => `\\u{${a.toString(16)}}-\\u{${b.toString(16)}}`).join('')}]`, 'gu');
const SPACES = /[\s\u00a0\u2000-\u200a\u202f\u205f\u3000]+/gu;
/** A bullet ("-", "*", "." and the round bullets) or a number ("1.", "2)", "(3)") at the start of an item. */
const MARKER = /^(?:[-*.+](?:\s+|$)|[•·‣◦▪●○■□–—]\s*|\(?\d{1,3}[.)](?:\s+|$)|\(\d{1,3}\)\s*)/u;
const DOUBLE_QUOTES = /^["“”„«»]+|["“”„«»]+$/gu;
const SINGLE_PAIRS: readonly [string, string][] = [
  ["'", "'"],
  ['‘', '’'],
  ['’', '’'],
  ['‚', '‘'],
];

/** The key two cards are compared by: accents and case ignored, spaces collapsed ("Éclair" and "eclair" repeat). */
export function cardKey(text: string): string {
  return text.normalize('NFKD').replace(MARKS, '').toLowerCase().replace(SPACES, ' ').trim();
}

/** One item cleaned: spaces collapsed, its bullet or number and its quotation marks removed. */
export function cleanItem(raw: string): string {
  let s = drawable(raw).replace(SPACES, ' ').trim();
  s = s.replace(MARKER, '').trim();
  s = s.replace(DOUBLE_QUOTES, '').trim();
  for (const [open, close] of SINGLE_PAIRS) {
    if (s.length >= 2 && s.startsWith(open) && s.endsWith(close)) {
      s = s.slice(open.length, s.length - close.length).trim();
      break;
    }
  }
  return s.replace(DOUBLE_QUOTES, '').trim();
}

/** The items of a text, before cleaning; whitespace-only lines are no items. */
export function splitItems(text: string): string[] {
  const lines = text.split(/\r\n|\r|\n/).filter((l) => l.trim() !== '');
  // A separator at the end of a line ends its last item; it does not make an empty one.
  const pieces = (line: string, sep: RegExp) => {
    const parts = line.split(sep);
    if (parts.length > 1 && parts[parts.length - 1].trim() === '') parts.pop();
    return parts;
  };
  const commas = lines.length <= 1 || lines.some((l) => /[,;]\s*$/.test(l));
  return lines.flatMap((l) => pieces(l, commas ? /[,;\t]/ : /[;\t]/));
}

export function parseList(text: string): Parsed {
  const dropped: Dropped = { repeated: 0, empty: 0, tooLong: 0, beyondLimit: 0 };
  const cards: string[] = [];
  const seen = new Set<string>();
  for (const raw of splitItems(text.slice(0, PASTE_MAX_CHARS))) {
    const t = cleanItem(raw);
    if (t === '') dropped.empty++;
    else if (Array.from(t).length > LIMITS.cardText) dropped.tooLong++;
    else if (seen.has(cardKey(t))) dropped.repeated++;
    else if (cards.length >= LIMITS.cardsPerDeck) dropped.beyondLimit++;
    else {
      seen.add(cardKey(t));
      cards.push(t);
    }
  }
  return { cards, dropped };
}

/** What was dropped and why, in words: "3 repeated", "2 empty", "4 too long (over 40 characters)", "12 beyond the 200 limit". */
export function droppedNotes(d: Dropped): string[] {
  const out: string[] = [];
  if (d.repeated) out.push(`${d.repeated} repeated`);
  if (d.empty) out.push(`${d.empty} empty`);
  if (d.tooLong) out.push(`${d.tooLong} too long (over ${LIMITS.cardText} characters)`);
  if (d.beyondLimit) out.push(`${d.beyondLimit} beyond the ${LIMITS.cardsPerDeck} limit`);
  return out;
}
