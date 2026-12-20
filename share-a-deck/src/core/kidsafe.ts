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
 * The phrases of the list's "allow" (ordinary words that hold a term, such as "root beer"; CR-1) are then taken out.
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
 * Characters drawn as nothing, removed with the marks: the soft hyphen, the zero-width characters and direction marks,
 * the invisible operators and the other format controls (U+2060 to U+206F), the byte order mark, the variation
 * selectors, the Arabic letter mark, the Mongolian vowel separator, the Khmer inherent vowels and the tag characters
 * (S3-3 (b); R1.1-1).
 */
export const INVISIBLE_RANGES: readonly (readonly [number, number])[] = [
  [0x00ad, 0x00ad],
  [0x061c, 0x061c],
  [0x17b4, 0x17b5],
  [0x180e, 0x180e],
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x2064],
  [0x2066, 0x206f],
  [0xfe00, 0xfe0f],
  [0xfeff, 0xfeff],
  [0xe0001, 0xe0001],
  [0xe0020, 0xe007f],
  [0xe0100, 0xe01ef],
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
/** A run of two or more single letters between spaces. */
export const LETTER_RUN = `(?:^| )([${LOWER_TO}](?: [${LOWER_TO}])+)(?= |$)`;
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

/** The words, then each run of single letters joined, each part between '|' so no term spans two parts. */
/** The phrases of blocklist.json's "allow", longest first (CR-1). */
export const ALLOW: readonly string[] = [...(list as { allow: string[] }).allow].sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
/** Takes each allowed phrase out of the words, leaving '|' in its place, so no term inside it is found (CR-1). */
export const ALLOW_PATTERN = `(^| )(${ALLOW.join('|')})(?= |$)`;
const ALLOW_RE = new RegExp(ALLOW_PATTERN, 'g');

export function allowOut(words: string): string {
  return words.replace(ALLOW_RE, '$1|');
}

export function haystack(words: string): string {
  const runs = [...words.matchAll(new RegExp(LETTER_RUN, 'g'))].map((m) => m[1].replace(/ /g, ''));
  return [` ${words} `, ...runs.map((r) => ` ${r} `)].join('|');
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
