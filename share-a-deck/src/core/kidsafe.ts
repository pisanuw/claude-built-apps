/**
 * The kid-safe check (AC-15), written twice: here for the page, and as `app_share_a_deck.check_deck` in migration
 * 0001 for the database. Both take the same steps in the same order, with no locale-dependent class or case mapping:
 *
 *   1. Unicode NFKD (compatibility decomposition: fullwidth and "fancy text" letters fold to a to z; D-6, S3-3 (c));
 *   2. remove the combining marks in MARK_RANGES and the invisible characters in INVISIBLE_RANGES (removed, not turned
 *      into spaces, so a soft hyphen inside a word does not split it; S3-3 (a), (b));
 *   3. lower case A to Z only;
 *   -- the link check reads the text at this point --
 *   4. read the digits and symbols `0 1 3 4 5 7 @ $` as the letters `o i e a s t a s`;
 *   5. every character outside a to z becomes a space; runs of spaces become one; the ends are trimmed.
 *
 * The phrases of the list's "allow" (ordinary words that hold a term, such as "root beer"; CR-1) are then masked: only
 * the words of their terms become '|' (R1.F1-1).
 * Words are then matched whole: a term (one or more words) is found when ' term ' occurs in ' text '. A run of two or
 * more single letters ("s h i t") is also read joined ("shit") as one more word. Text in a script other than Latin
 * reaches the list only as spaces and is not checked by it (the limit the privacy page states, AC-81).
 *
 * The term list is `blocklist.json`; scripts/gen-blocklist-sql.mjs writes it into 0001_init.sql, and
 * test/kidsafe-parity.test.ts checks that the two sides agree on every fixture and word for word on the list.
 */
import list from './blocklist.json';

export type Category = 'profanity' | 'hate' | 'sexual' | 'drugs' | 'self_harm' | 'violence';
export type FlagCategory = Category | 'link';

export interface Flag {
  /** "Title", "Topic note", "Card 7" or "Card 7's clue". */
  field: string;
  category: FlagCategory;
}

export interface CheckResult {
  ok: boolean;
  flags: Flag[];
}

export interface CardIn {
  t: string;
  h?: string;
}

export const CATEGORIES: readonly Category[] = ['profanity', 'hate', 'sexual', 'drugs', 'self_harm', 'violence'];

/** The combining marks removed in step 2; 0001_init.sql's class is checked against these ranges. */
export const MARK_RANGES: readonly (readonly [number, number])[] = [
  [0x0300, 0x036f],
  [0x1ab0, 0x1aff],
  [0x1dc0, 0x1dff],
  [0x20d0, 0x20ff],
  [0xfe20, 0xfe2f],
];

/**
 * Characters drawn as nothing, removed with the marks: Unicode's whole Default_Ignorable_Code_Point set (the soft
 * hyphen, the zero-width characters and direction controls, the invisible operators, the Hangul fillers, the variation
 * selectors, the byte order mark, the tag block, and the rest), and three format characters browsers also draw as
 * nothing, U+070F and U+FFF9 to U+FFFB (S3-3 (b); R1.1-1, reopened), and U+007F, the delete control, which Chromium
 * also draws as nothing (R1.1-1, reopened again). test/kidsafe-parity.test.ts checks that no character the browser's
 * \p{Default_Ignorable_Code_Point} matches is left out.
 */
export const INVISIBLE_RANGES: readonly (readonly [number, number])[] = [
  [0x007f, 0x007f],
  [0x00ad, 0x00ad],
  [0x034f, 0x034f],
  [0x061c, 0x061c],
  [0x070f, 0x070f],
  [0x115f, 0x1160],
  [0x17b4, 0x17b5],
  [0x180b, 0x180f],
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x206f],
  [0x3164, 0x3164],
  [0xfe00, 0xfe0f],
  [0xfeff, 0xfeff],
  [0xffa0, 0xffa0],
  [0xfff0, 0xfffb],
  [0x1bca0, 0x1bca3],
  [0x1d173, 0x1d17a],
  [0xe0000, 0xe0fff],
];

const RANGES = [...MARK_RANGES, ...INVISIBLE_RANGES];
const classOf = (esc: (n: number) => string) => `[${RANGES.map(([a, b]) => (a === b ? esc(a) : `${esc(a)}-${esc(b)}`)).join('')}]`;
const hexOf = (n: number, width: number) => n.toString(16).toUpperCase().padStart(width, '0');
/** Step 2's class in JavaScript (read with the `u` flag): `[\u0300-\u036F...\u{E0020}-\u{E007F}...]`. */
export const REMOVE_CLASS = classOf((n) => (n > 0xffff ? `\\u{${hexOf(n, 4)}}` : `\\u${hexOf(n, 4)}`));
/** The same class as 0001_init.sql writes it for PostgreSQL: `[\u0300-\u036F...\U000E0020-\U000E007F...]`. */
export const REMOVE_CLASS_SQL = classOf((n) => (n > 0xffff ? `\\U${hexOf(n, 8)}` : `\\u${hexOf(n, 4)}`));
const REMOVE = new RegExp(REMOVE_CLASS, 'gu');

export const LOWER_FROM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const LOWER_TO = 'abcdefghijklmnopqrstuvwxyz';
export const LEET_FROM = '013457@$';
export const LEET_TO = 'oieastas';
/** Step 5's class, spelled out (no range, so no collation can change it). */
export const NOT_LETTER_CLASS = `[^${LOWER_TO}]+`;
/** The one-letter words of English, Spanish and French ("a", "I", "y", "o", "e", "u", and "à" once its accent goes). */
export const ONE_LETTER_WORDS = 'aeiouy';
/** A word of one letter, and a one-letter word: the two tests kid_haystack writes the same way (R1.F2-1). */
export const SINGLE_LETTER = `^[${LOWER_TO}]$`;
export const ONE_LETTER = `^[${ONE_LETTER_WORDS}]$`;
const SINGLE_RE = new RegExp(SINGLE_LETTER);
const ONE_RE = new RegExp(ONE_LETTER);
/** A link or an address: `http`, `www.` or `x@y.z`, read after step 3. */
export const LINK = `http|www\\.|[${LOWER_TO}0123456789._%+-]+@[${LOWER_TO}0123456789-]+\\.[${LOWER_TO}0123456789.-]+`;
const LINK_RE = new RegExp(LINK);

function translate(s: string, from: string, to: string): string {
  let out = '';
  for (const ch of s) {
    const i = from.indexOf(ch);
    out += i === -1 ? ch : to[i];
  }
  return out;
}

/** Steps 1 to 3: what the link check reads. */
export function plainText(text: string): string {
  return translate(text.normalize('NFKD').replace(REMOVE, ''), LOWER_FROM, LOWER_TO);
}

/** Steps 4 and 5 after plainText: the words the list is matched against. */
export function wordsOf(plain: string): string {
  return translate(plain, LEET_FROM, LEET_TO).replace(new RegExp(NOT_LETTER_CLASS, 'g'), ' ').trim();
}

/** The whole normaliser, as the database's admin box applies it to a new term. */
export function normalise(text: string): string {
  return wordsOf(plainText(text));
}

export interface Allowed {
  phrase: string;
  /** The phrase with only the words of its terms replaced by '|' ("root beer" -> "root |"). */
  mask: string;
}

/**
 * The phrases of blocklist.json's "allow" with their masks, longest first then in order (CR-1). Each phrase found whole
 * is replaced by its mask, one phrase after another in this order, so the terms inside it are not found and a term
 * that overlaps its edge keeps its other words ("fag end my life" -> "| end my life", still "end my life"; R1.F1-1).
 * 0001's kid_allow holds the same two lists in the same order (scripts/gen-blocklist-sql.mjs).
 */
export const ALLOW: readonly Allowed[] = [...(list as { allow: Allowed[] }).allow].sort(
  (a, b) => b.phrase.length - a.phrase.length || (a.phrase < b.phrase ? -1 : 1),
);
const ALLOW_RES = ALLOW.map(({ phrase, mask }) => ({ re: new RegExp(`(^| )${phrase}(?= |$)`, 'g'), to: `$1${mask}` }));

export function allowOut(words: string): string {
  let out = words;
  for (const { re, to } of ALLOW_RES) out = out.replace(re, to);
  return out;
}

/** The mask a phrase should have: each maximal run of words covered by a term of `terms` becomes one '|'. */
export function maskOf(phrase: string, terms: readonly string[]): string {
  const toks = phrase.split(' ');
  const covered = toks.map(() => false);
  for (const t of terms) {
    const tt = t.split(' ');
    for (let i = 0; i + tt.length <= toks.length; i++) if (tt.every((w, j) => toks[i + j] === w)) for (let j = 0; j < tt.length; j++) covered[i + j] = true;
  }
  const out: string[] = [];
  toks.forEach((w, i) => {
    if (!covered[i]) out.push(w);
    else if (i === 0 || !covered[i - 1]) out.push('|');
  });
  return out.join(' ');
}

/**
 * The text a term is looked for in. Words of one letter next to each other make a run, a spelled-out word, and the run
 * is joined in place between the words around it, four ways (R1.F2-1):
 * 1. whole: "s h i t" -> "shit", "c u t myself" -> "cut myself";
 * 2. with its first letter kept apart when that is a one-letter word: "what a s h i t" -> "what a shit";
 * 3. with its last letter kept apart when that is one: "f u c k a" -> "fuck a";
 * 4. with both kept apart: "a s h i t a" -> "a shit a".
 * The parts are the words and those four, each between spaces, with '|' between parts so that no term spans two. A
 * part the same as the one it was made from is left out (the fourth differs only where the second and the third both
 * do). One pass over the words for each part, so it stays linear in the text; kid_haystack does the same in SQL.
 */
export function haystack(words: string): string {
  const w = ` ${words} `;
  const toks = words.split(' ');
  const single = toks.map((t) => SINGLE_RE.test(t));
  const one = toks.map((t) => ONE_RE.test(t));
  const joined = (keepFirst: boolean, keepLast: boolean) =>
    ` ${toks
      .map((t, i) => {
        const join = single[i] && single[i + 1] === true;
        const first = keepFirst && one[i] && single[i - 1] !== true;
        const last = keepLast && one[i + 1] === true && single[i + 2] !== true;
        return join && !first && !last ? t : `${t} `;
      })
      .join('')}`;
  const all = joined(false, false);
  const first = joined(true, false);
  const last = joined(false, true);
  const parts = [w];
  if (all !== w) parts.push(all);
  if (first !== all) parts.push(first);
  if (last !== all) parts.push(last);
  if (first !== all && last !== all) parts.push(joined(true, true));
  return parts.join('|');
}

export interface Term {
  term: string;
  category: Category;
}

/** The terms of blocklist.json, flattened. */
export function listTerms(): Term[] {
  const out: Term[] = [];
  for (const c of CATEGORIES) for (const term of (list.terms as Record<Category, string[]>)[c]) out.push({ term, category: c });
  return out;
}

const TERMS = listTerms();

/** The categories (sorted, distinct) and 'link' found in one text. */
export function checkText(text: string, terms: readonly Term[] = TERMS): FlagCategory[] {
  const plain = plainText(text);
  const hay = haystack(allowOut(wordsOf(plain)));
  const found = new Set<FlagCategory>();
  for (const { term, category } of terms) if (hay.includes(` ${term} `)) found.add(category);
  if (LINK_RE.test(plain)) found.add('link');
  return [...found].sort();
}

/** The fields of a deck in the order they are reported, with their names. */
export function deckFields(title: string | null | undefined, topic: string | null | undefined, cards: readonly CardIn[]): { field: string; text: string }[] {
  const out: { field: string; text: string }[] = [];
  if (title) out.push({ field: 'Title', text: title });
  if (topic) out.push({ field: 'Topic note', text: topic });
  cards.forEach((c, i) => {
    if (typeof c?.t === 'string' && c.t) out.push({ field: `Card ${i + 1}`, text: c.t });
    if (typeof c?.h === 'string' && c.h) out.push({ field: `Card ${i + 1}'s clue`, text: c.h });
  });
  return out;
}

/** The check over every text a shared deck shows: the same answer as the database's check_deck. */
export function checkDeck(title: string | null | undefined, topic: string | null | undefined, cards: readonly CardIn[], terms: readonly Term[] = TERMS): CheckResult {
  const flags: Flag[] = [];
  for (const { field, text } of deckFields(title, topic, cards)) for (const category of checkText(text, terms)) flags.push({ field, category });
  return { ok: flags.length === 0, flags };
}

/**
 * The direction controls that change the order in which letters are drawn: the embeddings and overrides U+202A to
 * U+202E and the isolates U+2066 to U+2069. The check removes them (they are in INVISIBLE_RANGES) and reads the letters
 * in stored order, but U+202E draws every letter after it backwards, so "\u202Etihs" passes the check and reads as a
 * blocked word (TR-sad-1). The page removes them from a person's text wherever it takes it in (a pasted list, the
 * editor, the deck maker's reply, the tab's draft), so what is drawn is what was checked.
 */
export const REORDER_CLASS = '[\\u202A-\\u202E\\u2066-\\u2069]';
const REORDER = new RegExp(REORDER_CLASS, 'gu');

/** A person's text without the direction controls of REORDER_CLASS (TR-sad-1). */
export function drawable(text: string): string {
  return text.replace(REORDER, '');
}

/** The category of a flag in words, for the editor's "Not kid-safe" marks (AC-47). */
export const CATEGORY_WORDS: Readonly<Record<FlagCategory, string>> = {
  profanity: 'rude words',
  hate: 'hate or slurs',
  sexual: 'sexual content',
  drugs: 'drugs or alcohol',
  self_harm: 'self-harm',
  violence: 'graphic violence',
  link: 'a link or an email address',
};
