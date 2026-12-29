/**
 * Hyphenation by Frank Liang's algorithm with TeX's US English patterns (AC-55), for the level compiler only: the
 * page ships the hyphenation points, never the patterns (SPEC section 6).
 *
 * `scripts/hyphenation/hyph-en-us.tex` is the hyph-utf8 file, unmodified (its SHA-256 is pinned in
 * scripts/levels/world3.json and checked by the compiler): Liang's and Knuth's patterns from plain TeX's hyphen.tex,
 * Gerard D.C. Kuiken's additional patterns, and Knuth's exception list. Its licence is in its own header.
 *
 * A word is hyphenated as TeX does with \lefthyphenmin=2 and \righthyphenmin=3 (the file's own hyphenmins): only a
 * word whose letters are all a to z (a capital is taken as its small letter), with at least 2 letters before a point
 * and 3 after it; a word in the exception list takes the exception's points, a word listed with none gets none.
 * Punctuation before or after the letters stays on the first or last part. A word with anything else inside it (an
 * apostrophe, a digit) gets no point.
 */

/** TeX's US English minima: letters before the first point and after the last. */
export const LEFT_MIN = 2;
export const RIGHT_MIN = 3;

/** The body of a TeX group `\name{...}`, comments removed. */
function group(text, name) {
  const plain = text.replace(/%[^\n]*/gu, '');
  const start = plain.indexOf(`\\${name}{`);
  if (start < 0) throw new Error(`no \\${name} in the pattern file`);
  const open = start + name.length + 2;
  const close = plain.indexOf('}', open);
  if (close < 0) throw new Error(`\\${name} is not closed`);
  return plain.slice(open, close).split(/\s+/u).filter(Boolean);
}

/**
 * Reads a pattern file: each pattern's letters with its digits (`.ach4` is ".ach" with values [0,0,0,0,4]), and each
 * exception's letters with the places of its hyphens.
 */
export function parsePatterns(text) {
  const patterns = new Map();
  for (const p of group(text, 'patterns')) {
    if (!/^[.a-z0-9]+$/u.test(p)) throw new Error(`unexpected pattern “${p}”`);
    const letters = p.replace(/[0-9]/gu, '');
    const values = new Array(letters.length + 1).fill(0);
    let at = 0;
    for (const ch of p) {
      if (ch >= '0' && ch <= '9') values[at] = Number(ch);
      else at++;
    }
    patterns.set(letters, values);
  }
  const exceptions = new Map();
  for (const e of group(text, 'hyphenation')) {
    if (!/^[a-z-]+$/u.test(e)) throw new Error(`unexpected exception “${e}”`);
    const points = [];
    let letters = 0;
    for (const ch of e) {
      if (ch === '-') points.push(letters);
      else letters++;
    }
    exceptions.set(e.replace(/-/gu, ''), points);
  }
  let longest = 0;
  for (const k of patterns.keys()) longest = Math.max(longest, k.length);
  return { patterns, exceptions, longest };
}

/**
 * The points of a word of small letters a to z: the numbers of letters before each place it may break, ascending,
 * with TeX's minima.
 */
export function pointsOf(dict, letters) {
  const n = letters.length;
  if (n < LEFT_MIN + RIGHT_MIN) return [];
  const allowed = (p) => p >= LEFT_MIN && p <= n - RIGHT_MIN;
  const exception = dict.exceptions.get(letters);
  if (exception) return exception.filter(allowed);
  const word = `.${letters}.`;
  const values = new Array(word.length + 1).fill(0);
  for (let i = 0; i < word.length; i++) {
    for (let j = i + 1; j <= Math.min(word.length, i + dict.longest); j++) {
      const v = dict.patterns.get(word.slice(i, j));
      if (!v) continue;
      for (let k = 0; k < v.length; k++) if (v[k] > values[i + k]) values[i + k] = v[k];
    }
  }
  // values[i] sits before word[i]; the place after p letters of the word is before word[p + 1] (the leading dot).
  const points = [];
  for (let p = 1; p < n; p++) if (values[p + 1] % 2 === 1 && allowed(p)) points.push(p);
  return points;
}

/**
 * A word as shown (punctuation attached) in parts: one part when it has no hyphenation point. Joined, the parts give
 * the word back.
 */
export function hyphenate(dict, word) {
  const m = /^([^A-Za-z]*)([A-Za-z]+)([^A-Za-z]*)$/u.exec(word);
  if (!m) return [word];
  const [, before, core, after] = m;
  const points = pointsOf(dict, core.toLowerCase());
  if (!points.length) return [word];
  const parts = [];
  let from = 0;
  for (const p of points) {
    parts.push(core.slice(from, p));
    from = p;
  }
  parts.push(core.slice(from));
  parts[0] = before + parts[0];
  parts[parts.length - 1] += after;
  return parts;
}
