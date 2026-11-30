/**
 * Words and scripts for the diff and the fault classes (milestone 4). Pure:
 * no DOM.
 *
 * Text is compared in words, whitespace collapsed (AC-40). A segment (one
 * heard text-layer line, one show-text string, or one `alt` replacement) that
 * holds a word in a right-to-left script (Hebrew or Arabic) is one token, from
 * its first word to its last, whose key is the same whether the segment is in
 * logical or in visual order: pdf.js's text layer puts such a line in logical
 * order and keeps each left-to-right group (digits, Latin words) in its own
 * order, while the file may store it in visual order; whether the file stores
 * it the wrong way round is the `reversed-rtl` file fault's question, not a
 * reading difference. Segments keep reading order between lines and strings
 * comparable; where the two sides cut a line differently, the changed block is
 * compared as a multiset (src/core/faults.ts; DECISIONS.md D-82, D-116, which
 * replaces D-97 and D-111).
 */

/** Hebrew (U+0590 to U+05FF) and Arabic (U+0600 to U+06FF, U+0750 to U+077F, U+08A0 to U+08FF, presentation forms) letters. */
const RTL_LETTER = /[א-תװ-ײؠ-يٮ-ۓەۺ-ۼݐ-ݿࢠ-ࣉיִ-ﭏﭐ-﷿ﹰ-ﻼ]/u;
const LATIN_LETTER = /\p{Script=Latin}/u;

export const isRtlWord = (w: string): boolean => RTL_LETTER.test(w) && !LATIN_LETTER.test(w);

/** Whitespace collapsed and trimmed, in Unicode NFC. */
export function normalise(s: string): string {
  return s.normalize('NFC').replace(/\s+/g, ' ').trim();
}

/** The words of a text, whitespace collapsed. */
export function words(s: string): string[] {
  const n = normalise(s);
  return n ? n.split(' ') : [];
}

const reverse = (s: string) => [...s].reverse().join('');

/** A table's own entry for a key, never one inherited from Object (`constructor`, `__proto__`, `toString`; R4.1-3). */
export function own<T>(table: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined;
}

/** The key of a right-to-left run: the same for the run and the run reversed character by character. */
export function rtlKey(run: string): string {
  // Normalised after reversing: a letter's marks (Hebrew points, Arabic harakat) come before it in the reversed string,
  // and NFC sorts them again, so the reversed NFC form is not the NFC form of the reversed run (R5.1-1, D-128).
  const r = reverse(run).normalize('NFC');
  return r < run ? r : run;
}

/** A token of a compared text: one word, or one segment that holds a right-to-left word (a span); `from` and `to` index the words it covers. */
export interface Token {
  key: string;
  text: string;
  from: number;
  to: number;
}

/** A word's own key: a right-to-left word by `rtlKey`, any other as it is. */
export const wordKey = (w: string): string => (isRtlWord(w) ? rtlKey(w) : w);

/**
 * The key of a right-to-left span: its words' keys (each the same in either
 * order), sorted, so that the span's two orders match while a changed number
 * or word does not (D-97's key, kept by D-116).
 */
export function spanKey(ws: string[]): string {
  return `\u0001${ws.map(wordKey).sort().join(' ')}`;
}

/**
 * Tokens of a list of words (see above). `segs`, when given, holds each word's
 * segment (equal numbers next to each other are one segment); without it the
 * list is one segment. Linear: each segment is scanned twice.
 */
export function tokens(ws: string[], segs?: readonly number[]): Token[] {
  const out: Token[] = [];
  const seg = (i: number) => (segs ? segs[i] : 0);
  for (let i = 0; i < ws.length; ) {
    let end = i;
    let rtl = isRtlWord(ws[i]);
    while (end + 1 < ws.length && seg(end + 1) === seg(i)) {
      end++;
      if (!rtl && isRtlWord(ws[end])) rtl = true;
    }
    if (rtl) {
      const span = ws.slice(i, end + 1);
      out.push({ key: spanKey(span), text: span.join(' '), from: i, to: end });
    } else for (let k = i; k <= end; k++) out.push({ key: ws[k], text: ws[k], from: k, to: k });
    i = end + 1;
  }
  return out;
}

/** At most `max` characters (code points), cut with an ellipsis (AC-41, AC-57: 60). */
export function clip(s: string, max = 60): string {
  const cps = [...s];
  return cps.length <= max ? s : `${cps.slice(0, max - 1).join('')}…`;
}

/** The first `n` words of a text (a reading-order fault names its two blocks by them, AC-39). */
export function firstWords(s: string, n = 4): string {
  const ws = words(s);
  return ws.slice(0, n).join(' ');
}

// ---- Scripts and languages (the `language` fault, AC-44) -------------------------

const SCRIPTS = ['Latin', 'Arabic', 'Hebrew', 'Cyrillic', 'Greek', 'Han', 'Hiragana', 'Katakana', 'Hangul', 'Thai', 'Devanagari', 'Bengali', 'Tamil', 'Telugu', 'Gujarati', 'Gurmukhi', 'Kannada', 'Malayalam', 'Georgian', 'Armenian', 'Ethiopic'] as const;
export type Script = (typeof SCRIPTS)[number];
const SCRIPT_RE = SCRIPTS.map((s) => [s, new RegExp(`\\p{Script=${s}}`, 'u')] as const);

/** The script most of a text's letters are in, or null when it has no letter of a known script. */
export function scriptOf(text: string): Script | null {
  const counts = new Map<Script, number>();
  for (const ch of text) {
    if (!/\p{L}/u.test(ch)) continue;
    for (const [s, re] of SCRIPT_RE) {
      if (re.test(ch)) {
        counts.set(s, (counts.get(s) ?? 0) + 1);
        break;
      }
    }
  }
  let best: Script | null = null;
  let most = 0;
  for (const s of SCRIPTS) {
    const c = counts.get(s) ?? 0;
    if (c > most) {
      best = s;
      most = c;
    }
  }
  return best;
}

const LATIN_LANGS = 'af ca cs cy da de en eo es et eu fi fil fr ga gl hr hu id is it la lt lv ms mt nb nl nn no pl pt ro sk sl sq sv sw tl tr vi'.split(' ');
const LANG_SCRIPTS: Record<string, Script[]> = {
  ...Object.fromEntries(LATIN_LANGS.map((l) => [l, ['Latin'] as Script[]])),
  ar: ['Arabic'], fa: ['Arabic'], ur: ['Arabic'], ps: ['Arabic'], sd: ['Arabic'], ug: ['Arabic'], ckb: ['Arabic'],
  he: ['Hebrew'], iw: ['Hebrew'], yi: ['Hebrew'],
  ru: ['Cyrillic'], uk: ['Cyrillic'], bg: ['Cyrillic'], be: ['Cyrillic'], mk: ['Cyrillic'], kk: ['Cyrillic'], ky: ['Cyrillic'],
  el: ['Greek'],
  zh: ['Han'], ja: ['Han', 'Hiragana', 'Katakana'], ko: ['Hangul', 'Han'],
  th: ['Thai'], hi: ['Devanagari'], mr: ['Devanagari'], ne: ['Devanagari'], sa: ['Devanagari'],
  bn: ['Bengali'], ta: ['Tamil'], te: ['Telugu'], gu: ['Gujarati'], pa: ['Gurmukhi'], kn: ['Kannada'], ml: ['Malayalam'],
  ka: ['Georgian'], hy: ['Armenian'], am: ['Ethiopic'],
};

/**
 * The scripts a language tag is written in, or null when the engine does not
 * know (an unknown language is never judged). A script subtag wins
 * (`sr-Latn`, `az-Arab`).
 */
export function scriptsOfLanguage(tag: string): Script[] | null {
  const parts = tag.trim().split(/[-_]/);
  const sub = parts.slice(1).find((p) => /^[A-Za-z]{4}$/.test(p));
  if (sub) {
    const map: Record<string, Script> = { latn: 'Latin', arab: 'Arabic', hebr: 'Hebrew', cyrl: 'Cyrillic', grek: 'Greek', hans: 'Han', hant: 'Han', deva: 'Devanagari', thai: 'Thai' };
    const s = own(map, sub.toLowerCase());
    return s ? [s] : null;
  }
  return own(LANG_SCRIPTS, parts[0].toLowerCase()) ?? null;
}
