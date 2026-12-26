/**
 * The list parser (AC-46): a pasted text becomes the cards of a deck. Items are lines, or, in a text of one line,
 * items separated by commas, semicolons or tabs; a text whose lines end with a comma is a comma list wrapped over
 * lines (DECISIONS D-80). In a text of several lines, a line with a tab is columns: the first is the card and the
 * second its clue, and a bullet or number alone before the first tab is a marker (CR-4, D-90). Each item loses its
 * bullet or number, its quotation marks and its extra spaces; empty, too long and repeated items are dropped (case and
 * accents ignored, the first spelling kept), a clue over 60 characters is dropped and its card kept, and at most 200
 * cards are kept. Pure and linear in the text's length (no pattern that can try a long run again at each place, D-89).
 */
import { drawable, MARK_RANGES, type CardIn } from './kidsafe';
import { LIMITS } from './limits';

/** A pasted text longer than this is read only up to it (the paste box has the same `maxlength`). */
export const PASTE_MAX_CHARS = 100_000;

export interface Dropped {
  repeated: number;
  empty: number;
  tooLong: number;
  /** Clues over 60 characters, dropped with their card kept (CR-4). */
  cluesTooLong: number;
  beyondLimit: number;
}

export interface Parsed {
  cards: CardIn[];
  dropped: Dropped;
}

const MARKS = new RegExp(`[${MARK_RANGES.map(([a, b]) => `\\u{${a.toString(16)}}-\\u{${b.toString(16)}}`).join('')}]`, 'gu');
const SPACES = /[\s\u00a0\u2000-\u200a\u202f\u205f\u3000]+/gu;
/** A bullet ("-", "*", "." and the round bullets) or a number ("1.", "2)", "(3)") at the start of an item. */
const MARKER = /^(?:[-*.+](?:\s+|$)|[•·‣◦▪●○■□–—]\s*|\(?\d{1,3}[.)](?:\s+|$)|\(\d{1,3}\)\s*)/u;
const DOUBLE_QUOTES = new Set(['"', '“', '”', '„', '«', '»']);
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
  s = stripDoubleQuotes(s).trim();
  for (const [open, close] of SINGLE_PAIRS) {
    if (s.length >= 2 && s.startsWith(open) && s.endsWith(close)) {
      s = s.slice(open.length, s.length - close.length).trim();
      break;
    }
  }
  return stripDoubleQuotes(s).trim();
}

/**
 * The double quotation marks at both ends taken off, by walking in from each end: one pass, whatever the item holds
 * (R4.1-4: the pattern `["…]+$` tried a long run of marks again at each place and took 7 s on 100,000 of them).
 */
export function stripDoubleQuotes(s: string): string {
  let a = 0;
  let b = s.length;
  while (a < b && DOUBLE_QUOTES.has(s[a])) a++;
  while (b > a && DOUBLE_QUOTES.has(s[b - 1])) b--;
  return s.slice(a, b);
}

/** One item before cleaning: the card's text and, from a second column, its clue. */
export interface RawItem {
  t: string;
  h?: string;
}

/** True when a line ends with a comma or a semicolon and spaces: a comma list wrapped over lines. Walks back, no pattern. */
function endsWithSeparator(line: string): boolean {
  let i = line.length - 1;
  while (i >= 0 && /\s/.test(line[i])) i--;
  return i >= 0 && (line[i] === ',' || line[i] === ';');
}

/** The index of a tab line's first column after its lone bullets or numbers (a non-blank cell that cleans to ''). */
function afterMarkers(cols: string[]): number {
  let i = 0;
  while (i < cols.length - 1 && cleanItem(cols[i]) === '' && cols[i].trim() !== '') i++;
  return i;
}

/**
 * The column a tab line's card is in when the line is a sheet row (a card with another column after it, once its
 * bullets or numbers are passed), or -1 (R6.1-1).
 */
function sheetCardColumn(line: string): number {
  const cols = line.split('\t');
  const i = afterMarkers(cols);
  return i + 1 < cols.length && cleanItem(cols[i]) !== '' ? i : -1;
}

/**
 * The columns of a line with tabs: a bullet or number alone before the card is always skipped (CR-4). A blank column
 * is skipped too (an indented line, R4.2-1, D-100), unless the paste's sheet rows hold their cards in that column: there
 * a blank cell is an empty card, so its clue never becomes a card (R4.F1-1, R6.1-1, with or without row numbers).
 */
function columns(line: string, cardColumns: ReadonlySet<number>): RawItem {
  const cols = line.split('\t');
  let i = 0;
  while (i < cols.length - 1 && cleanItem(cols[i]) === '' && (cols[i].trim() !== '' || !cardColumns.has(i))) i++;
  return cols[i + 1] === undefined ? { t: cols[i] } : { t: cols[i], h: cols[i + 1] };
}

/** The items of a text, before cleaning; whitespace-only lines are no items. */
export function splitItems(text: string): RawItem[] {
  const lines = text.split(/\r\n|\r|\n/).filter((l) => l.trim() !== '');
  // A separator at the end of a line ends its last item; it does not make an empty one.
  const pieces = (line: string, sep: RegExp) => {
    const parts = line.split(sep);
    if (parts.length > 1 && parts[parts.length - 1].trim() === '') parts.pop();
    return parts.map((t) => ({ t }));
  };
  if (lines.length <= 1) return pieces(lines[0] ?? '', /[,;\t]/);
  // Several lines: a line with a tab is a card and its clue (commas and semicolons stay in them); the other lines split
  // on semicolons, and on commas too when one of them ends with a comma (D-80).
  const commas = lines.some((l) => !l.includes('\t') && endsWithSeparator(l));
  // Decided over the whole paste (R4.F1-1, R6.1-1): the columns in which the sheet rows hold their cards.
  const cardColumns = new Set(lines.filter((l) => l.includes('\t')).map(sheetCardColumn).filter((c) => c >= 0));
  return lines.flatMap((l) => (l.includes('\t') ? [columns(l, cardColumns)] : pieces(l, commas ? /[,;]/ : /;/)));
}

export function parseList(text: string): Parsed {
  const dropped: Dropped = { repeated: 0, empty: 0, tooLong: 0, cluesTooLong: 0, beyondLimit: 0 };
  const cards: CardIn[] = [];
  const seen = new Set<string>();
  for (const raw of splitItems(text.slice(0, PASTE_MAX_CHARS))) {
    const t = cleanItem(raw.t);
    if (t === '') dropped.empty++;
    else if (Array.from(t).length > LIMITS.cardText) dropped.tooLong++;
    else if (seen.has(cardKey(t))) dropped.repeated++;
    else if (cards.length >= LIMITS.cardsPerDeck) dropped.beyondLimit++;
    else {
      seen.add(cardKey(t));
      const h = raw.h === undefined ? '' : cleanItem(raw.h);
      if (Array.from(h).length > LIMITS.hintText) dropped.cluesTooLong++;
      cards.push(h && Array.from(h).length <= LIMITS.hintText ? { t, h } : { t });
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
  if (d.cluesTooLong) out.push(`${d.cluesTooLong} ${d.cluesTooLong === 1 ? 'clue' : 'clues'} too long (over ${LIMITS.hintText} characters)`);
  if (d.beyondLimit) out.push(`${d.beyondLimit} beyond the ${LIMITS.cardsPerDeck} limit`);
  return out;
}
