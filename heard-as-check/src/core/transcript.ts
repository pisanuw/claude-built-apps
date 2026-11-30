/**
 * The transcript grammar (SPEC section 4, CR-4; AC-29 to AC-32): what the
 * heard tree gives a listener, page by page, in two parts. "Structure:" and
 * the structure layer's elements as the heard tree gives them (an element
 * with no heard name is announced without text), then "Text:" and the text
 * layer's blocks, one line each. The engine never takes text from another
 * node, so it never joins text to an element the viewer did not join it to.
 * Language changes come from the structure tree's `lang` and are placed
 * around the text line that holds the span's words (part 2 of AC-12).
 *
 * Pure and deterministic: the same payload gives the same lines on every
 * call (AC-32). No recursion: the heard tree and the structure trees are
 * walked with explicit stacks, and each node is visited once.
 */
import type { HeardRecord, Payload, Run, StructNode, StructPage } from './payload';

export interface Line {
  /** 1-based position in the transcript. */
  n: number;
  page: number;
  text: string;
}

export interface Transcript {
  lines: Line[];
  /**
   * True when a heard element carries pdf.js's `owns` and has no heard name:
   * pdf.js linked text to it and the viewer did not join it. The Transcript
   * tab then shows the note of section 4 (NO_TAG_TEXT_NOTE).
   */
  noTagText: boolean;
  /** Language changes of the structure tree whose words were not found in the heard text (no language line; the result says so). */
  languagesUnplaced: number;
}

/** Roles the grammar does not name but a screen reader announces; written in words, with the name when heard (D-64). */
const OTHER_ANNOUNCED: Record<string, string> = { article: 'article', blockquote: 'block quote', note: 'note', caption: 'caption', form: 'form', image: 'image' };
const CELL_ROLES = new Set(['cell', 'gridcell', 'columnheader', 'rowheader']);
/** Containers that hold a list's items, a table's rows or a row's cells without being announced. */
const PASS_THROUGH = new Set(['none', 'generic', 'group', 'rowgroup', 'presentation']);

export const clean = (s: string | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** One page of the heard tree (or of a tree built like it): records by id. */
export type Page = Map<string, HeardRecord>;

/** The heard records by page, with each page's root (its RootWebArea). */
export function pagesOf(heard: HeardRecord[]): Map<number, { nodes: Page; root: string | null }> {
  const out = new Map<number, { nodes: Page; root: string | null }>();
  for (const h of heard) {
    let pg = out.get(h.p);
    if (!pg) out.set(h.p, (pg = { nodes: new Map(), root: null }));
    if (!pg.nodes.has(h.i)) pg.nodes.set(h.i, h);
    if (pg.root === null || (h.r === 'RootWebArea' && pg.nodes.get(pg.root)?.r !== 'RootWebArea')) pg.root = h.i;
  }
  return out;
}

/** A child found below a list, a table or a row: one of the wanted role, or any other node, kept in its place (R3.1-3). */
type Entry = { want: HeardRecord } | { other: string };

/**
 * The children of `start`, looking through pass-through containers and
 * ignored nodes: each node of a role in `want` (marked seen), and in its
 * place, in tree order, every other node (a caption, a nested list, a
 * figure), which the caller walks as an ordinary node.
 */
function collect(nodes: Page, start: HeardRecord, want: (r: string) => boolean, seen: Set<string>): Entry[] {
  const found: Entry[] = [];
  const stack = [...start.c].reverse();
  while (stack.length) {
    const id = stack.pop() as string;
    const h = nodes.get(id);
    if (!h || seen.has(id)) continue;
    if (h.r && want(h.r) && !h.g) {
      seen.add(id);
      found.push({ want: h });
    } else if (h.g || PASS_THROUGH.has(h.r ?? 'none')) {
      seen.add(id);
      for (let k = h.c.length - 1; k >= 0; k--) stack.push(h.c[k]);
    } else found.push({ other: id });
  }
  return found;
}

const wanted = (es: Entry[]): HeardRecord[] => es.flatMap((e) => ('want' in e ? [e.want] : []));

/**
 * One announced element of the structure layer, in reading order. The lines
 * of the grammar are rendered from these (structureLines), and milestone 4's
 * diff compares their shape without names (src/core/faults.ts). `id` is the
 * heard record's id (or the structure element's, for the intended reading).
 */
export type StructItem =
  | { kind: 'heading'; id: string; level: number | null; name: string }
  | { kind: 'paragraph' | 'link' | 'bullet'; id: string; name: string }
  | { kind: 'figure'; id: string; name: string }
  | { kind: 'list'; id: string; items: number; name: string }
  | { kind: 'table'; id: string; rows: number; columns: number; headers: string[]; name: string }
  | { kind: 'cell'; id: string; row: number; column: number; header: 'column' | 'row' | null; name: string }
  | { kind: 'end'; of: 'list' | 'table' }
  | { kind: 'other'; id: string; word: string; name: string };

/** The line of the grammar for one item (SPEC section 4). */
export function renderItem(it: StructItem): string {
  const withName = (base: string, name: string) => (name ? `${base}: ${name}` : base);
  switch (it.kind) {
    case 'heading':
      return withName(it.level !== null ? `heading level ${it.level}` : 'heading', it.name);
    case 'paragraph':
    case 'link':
    case 'bullet':
      return withName(it.kind, it.name);
    case 'figure':
      return it.name ? `figure: ${it.name}` : 'figure, no description';
    case 'list':
      return withName(`list, ${count(it.items, 'item', 'items')}`, it.name);
    case 'table':
      return withName(`table, ${count(it.rows, 'row', 'rows')}, ${count(it.columns, 'column', 'columns')}`, it.name);
    case 'cell': {
      const where = `row ${it.row} column ${it.column}`;
      return withName(it.header === 'column' ? `column header, ${where}` : it.header === 'row' ? `row header, ${where}` : where, it.name);
    }
    case 'end':
      return `end of ${it.of}`;
    case 'other':
      return withName(it.word, it.name);
  }
}

/** The announced elements of one page's structure layer, in reading order. */
export function structureItems(nodes: Page, root: string): StructItem[] {
  const out: StructItem[] = [];
  const seen = new Set<string>();
  type Work = { id: string } | { item: StructItem };
  const work: Work[] = [{ id: root }];
  const kids = (h: HeardRecord) => {
    for (let k = h.c.length - 1; k >= 0; k--) work.push({ id: h.c[k] });
  };
  while (work.length) {
    const w = work.pop() as Work;
    if ('item' in w) {
      out.push(w.item);
      continue;
    }
    const h = nodes.get(w.id);
    if (!h || seen.has(w.id)) continue;
    seen.add(w.id);
    const role = h.r ?? 'none';
    if (role === 'StaticText' || role === 'InlineTextBox') continue;
    if (h.g) {
      kids(h);
      continue;
    }
    const name = clean(h.n);
    if (role === 'heading') {
      const level = Number(h.pr?.level);
      out.push({ kind: 'heading', id: h.i, level: Number.isInteger(level) && level > 0 ? level : null, name });
      kids(h);
    } else if (role === 'paragraph' || role === 'link') {
      out.push({ kind: role, id: h.i, name });
      kids(h);
    } else if (role === 'figure') {
      out.push({ kind: 'figure', id: h.i, name });
    } else if (role === 'list') {
      const entries = collect(nodes, h, (r) => r === 'listitem', seen);
      out.push({ kind: 'list', id: h.i, items: wanted(entries).length, name });
      const seq: Work[] = [];
      for (const e of entries) {
        if ('other' in e) seq.push({ id: e.other });
        else seq.push({ item: { kind: 'bullet', id: e.want.i, name: clean(e.want.n) } }, ...e.want.c.map((id) => ({ id })));
      }
      seq.push({ item: { kind: 'end', of: 'list' } });
      for (let k = seq.length - 1; k >= 0; k--) work.push(seq[k]);
    } else if (role === 'listitem') {
      out.push({ kind: 'bullet', id: h.i, name });
      kids(h);
    } else if (role === 'table') {
      const rowEntries = collect(nodes, h, (r) => r === 'row', seen).map((e) => ('want' in e ? { row: e.want, cells: collect(nodes, e.want, (r) => CELL_ROLES.has(r), seen) } : e));
      const rowCount = rowEntries.filter((e) => 'row' in e).length;
      const columns = rowEntries.reduce((m, e) => ('row' in e ? Math.max(m, wanted(e.cells).length) : m), 0);
      const headers: string[] = [];
      const seq: Work[] = [];
      let r = 0;
      for (const e of rowEntries) {
        if (!('row' in e)) {
          seq.push({ id: e.other });
          continue;
        }
        r++;
        let c = 0;
        for (const ce of e.cells) {
          if ('other' in ce) {
            seq.push({ id: ce.other });
            continue;
          }
          const cell = ce.want;
          c++;
          const header = cell.r === 'columnheader' ? 'column' : cell.r === 'rowheader' ? 'row' : null;
          if (header) headers.push(`${header} ${r}-${c}`);
          seq.push({ item: { kind: 'cell', id: cell.i, row: r, column: c, header, name: clean(cell.n) } }, ...cell.c.map((id) => ({ id })));
        }
      }
      out.push({ kind: 'table', id: h.i, rows: rowCount, columns, headers, name });
      seq.push({ item: { kind: 'end', of: 'table' } });
      for (let k = seq.length - 1; k >= 0; k--) work.push(seq[k]);
    } else if (Object.hasOwn(OTHER_ANNOUNCED, role)) {
      out.push({ kind: 'other', id: h.i, word: OTHER_ANNOUNCED[role], name });
      kids(h);
    } else {
      kids(h);
    }
  }
  return out;
}

/** The structure lines of one page, in reading order. */
export function structureLines(nodes: Page, root: string): string[] {
  return structureItems(nodes, root).map(renderItem);
}

/** The text layer's blocks of one page: the heard text pieces under one node, joined, whitespace collapsed, empty blocks left out. */
export function textLines(nodes: Page, root: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const flush = (buf: string[]) => {
    const t = clean(buf.join(''));
    if (t) out.push(t);
    buf.length = 0;
  };
  const stack: { kids: string[]; i: number; buf: string[] }[] = [{ kids: [root], i: 0, buf: [] }];
  while (stack.length) {
    const top = stack[stack.length - 1];
    if (top.i >= top.kids.length) {
      flush(top.buf);
      stack.pop();
      continue;
    }
    const id = top.kids[top.i++];
    const h = nodes.get(id);
    if (!h || seen.has(id)) continue;
    seen.add(id);
    if (h.r === 'StaticText') {
      if (!h.g && h.n) top.buf.push(h.n);
      continue;
    }
    if (h.r === 'InlineTextBox') continue;
    // Anything but text between two pieces ends the block.
    flush(top.buf);
    stack.push({ kids: h.c, i: 0, buf: [] });
  }
  return out;
}

const isElement = (k: StructNode | { t: string } | null): k is StructNode => k !== null && typeof (k as StructNode).r === 'string' && (k as { t?: unknown }).t === undefined;

/**
 * The Start line (SPEC section 4, CR-7): it says where the language was read.
 * payloadVersion 1 carries each structure element's `lang` and not the
 * catalog's `/Lang`, so the words claim nothing about the file as a whole.
 */
export const startLine = (lang: string | null): string => `Language in the structure tree: ${lang ?? 'none'}`;

/** The closing language line's words when the structure tree declared no language before the span (CR-7). */
export const NONE_IN_TREE = 'none in the structure tree';

/** The language declared at the top of a structure tree: Root, then down through single grouping elements (Document, Part, Sect, Div, Art). */
export function topLanguage(tree: StructNode | null): string | null {
  let n: StructNode | null = tree;
  for (let depth = 0; n && depth < 64; depth++) {
    if (n.lang) return n.lang;
    const els = n.k.filter(isElement);
    if (els.length !== 1 || !/^(Document|DocumentFragment|Part|Sect|Div|Art)$/.test(els[0].r)) return null;
    n = els[0];
  }
  return null;
}

/** A span of the structure tree whose `lang` differs from the language in force, with its marked-content ids. */
export interface LangSpan {
  lang: string;
  previous: string | null;
  mcids: number[];
}

/** The language spans of one page's structure tree, in tree order. */
export function languageSpans(tree: StructNode | null, inForce: string | null): LangSpan[] {
  const spans: LangSpan[] = [];
  if (!tree) return spans;
  const stack: { n: StructNode; lang: string | null; owners: LangSpan[] }[] = [{ n: tree, lang: inForce, owners: [] }];
  while (stack.length) {
    const { n, lang, owners } = stack.pop() as { n: StructNode; lang: string | null; owners: LangSpan[] };
    let here = lang;
    let mine = owners;
    if (n.lang && n.lang !== lang) {
      const span: LangSpan = { lang: n.lang, previous: lang, mcids: [] };
      spans.push(span);
      here = n.lang;
      mine = [...owners, span];
    }
    for (let k = n.k.length - 1; k >= 0; k--) {
      const kid = n.k[k];
      if (kid === null) continue;
      if (isElement(kid)) stack.push({ n: kid, lang: here, owners: mine });
      else if (kid.t === 'content') {
        const m = /_mc(\d+)$/.exec(kid.id);
        if (m) for (const s of mine) s.mcids.push(Number(m[1]));
      }
    }
  }
  for (const s of spans) s.mcids.sort((a, b) => a - b);
  return spans;
}

const reverse = (w: string) => [...w].reverse().join('');
/** Right-to-left letters. A key is folded first, so presentation forms are tested as their letters (D-106). */
const RTL = /[\u0590-\u08ff]/;
const WORD = /[\p{L}\p{N}\p{M}]/u;
const MARK = /\p{M}/u;
const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff;
const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff;
const SPACE = /\s/;

/** How far from a span's expected place its words are looked for, in characters of heard text (D-71). */
export const LANG_WINDOW = 4096;

/** Work counters for the language search (tests compare two sizes; R3.1-11). */
export interface LangStats {
  steps: number;
}

/** A page's text lines without whitespace, each character folded (NFKC), with its line and whether a gap (a space or a line's start) comes before it. */
interface Flat {
  text: string;
  line: number[];
  gap: boolean[];
}

/**
 * A text as the language search compares it (D-78): each character folded
 * to NFKC on its own (presentation forms and ligatures to their letters, so a
 * drawn "ﻼ" equals a heard "لا"), whitespace removed.
 */
export function fold(s: string): string {
  let out = '';
  for (const ch of s) for (const c of ch.normalize('NFKC')) if (!SPACE.test(c)) out += c;
  return out;
}

function flatten(lines: string[], stats?: LangStats): Flat {
  const chars: string[] = [];
  const line: number[] = [];
  const gap: boolean[] = [];
  lines.forEach((l, i) => {
    let g = true;
    for (const ch of l) {
      for (const c of ch.normalize('NFKC')) {
        if (SPACE.test(c)) {
          g = true;
          continue;
        }
        // A character outside the basic plane is two code units; both carry its line.
        for (let u = 0; u < c.length; u++) {
          chars.push(c[u]);
          line.push(i);
          gap.push(g && u === 0);
        }
        g = false;
      }
    }
  });
  if (stats) stats.steps += chars.length;
  return { text: chars.join(''), line, gap };
}

/** Scripts told apart at a word's edge (D-78). A character of none of them (digits, marks, punctuation) never makes a script edge. */
const SCRIPTS = [
  'Latin', 'Greek', 'Cyrillic', 'Armenian', 'Georgian', 'Hebrew', 'Arabic', 'Syriac', 'Thaana', 'Devanagari', 'Bengali', 'Gurmukhi', 'Gujarati', 'Oriya', 'Tamil',
  'Telugu', 'Kannada', 'Malayalam', 'Sinhala', 'Thai', 'Lao', 'Tibetan', 'Myanmar', 'Khmer', 'Mongolian', 'Ethiopic', 'Hangul', 'Hiragana', 'Katakana', 'Han',
].map((name) => ({ name, re: new RegExp(`\\p{Script=${name}}`, 'u') }));
/** Scripts written without spaces between words: each of their characters is a word's edge on both sides. */
const SPACELESS = new Set(['Han', 'Hiragana', 'Katakana', 'Thai', 'Lao', 'Khmer', 'Myanmar']);
/**
 * Letters of the Common script used only in Chinese and Japanese text, such as
 * the long-vowel mark "ー" (U+30FC) and the kana repeat marks U+3031 to U+3035:
 * their Script_Extensions name Han, Hiragana or Katakana, so they are spaceless too (D-105).
 */
const SPACELESS_X = /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}]/u;
const scriptCache = new Map<string, string | null>();
function scriptOf(ch: string): string | null {
  let s = scriptCache.get(ch);
  if (s === undefined) {
    s = SCRIPTS.find((x) => x.re.test(ch))?.name ?? null;
    if (scriptCache.size < 4096) scriptCache.set(ch, s);
  }
  return s;
}

/**
 * True when a word's edge lies before position `p` of the flattened text: at
 * its ends, at a gap, between a letter or digit and anything else, between two
 * scripts, or next to a character of a script written without spaces, by
 * its Script_Extensions (D-71, D-78, D-105). So "a" is not inside "cat", but "PDF" is a word in "これはPDFです".
 */
export function edgeAt(f: Pick<Flat, 'text' | 'gap'>, p: number): boolean {
  const t = f.text;
  if (p <= 0 || p >= t.length || f.gap[p]) return true;
  // Whole characters on both sides: never an edge between the two halves of a character outside the basic plane (D-107).
  if (isLow(t.charCodeAt(p)) && isHigh(t.charCodeAt(p - 1))) return false;
  const a = p >= 2 && isLow(t.charCodeAt(p - 1)) && isHigh(t.charCodeAt(p - 2)) ? t.slice(p - 2, p) : t[p - 1];
  const b = String.fromCodePoint(t.codePointAt(p) as number);
  // A mark belongs to the character before it, also in a script written without spaces (D-107).
  if (MARK.test(b)) return false;
  if (!WORD.test(a) || !WORD.test(b)) return true;
  const sa = scriptOf(a);
  const sb = scriptOf(b);
  if ((sa && SPACELESS.has(sa)) || (sb && SPACELESS.has(sb)) || SPACELESS_X.test(a) || SPACELESS_X.test(b)) return true;
  return sa !== null && sb !== null && sa !== sb;
}

/**
 * Where a span's text is heard: the span's whole text (folded, whitespace
 * removed), as stored, or reversed when it holds right-to-left letters (stored
 * in visual order, heard in logical order): the folded text reversed, and the
 * drawn text `raw` reversed and then folded, so a ligature in visual order
 * gives its letters in logical order (D-106). Beginning and ending on a word's
 * edge, from `cursor` on. Of the matches within LANG_WINDOW of `hint` (the
 * span's place in the page's drawn text), the nearest wins; with none there,
 * the first within LANG_WINDOW after `cursor` (D-71, R3.2-3). Null when it is
 * not heard.
 */
export function findSpan(f: Flat, key: string, hint: number, cursor: number, stats?: LangStats, raw: string = key): [number, number] | null {
  if (!key) return null;
  const keys = RTL.test(key) ? [...new Set([key, reverse(key), fold(reverse(raw))])] : [key];
  const scan = (lo: number, hi: number, nearest: boolean): [number, number] | null => {
    let best: [number, number] | null = null;
    // Only the window is searched: indexOf on the whole text would run to its end when the key is absent.
    const win = f.text.slice(lo, Math.max(lo, hi));
    for (const k of keys) {
      if (stats) stats.steps += win.length;
      for (let q = win.indexOf(k); q !== -1; q = win.indexOf(k, q + 1)) {
        const p = lo + q;
        if (!edgeAt(f, p) || !edgeAt(f, p + k.length)) continue;
        if (best === null || (nearest ? Math.abs(p - hint) < Math.abs(best[0] - hint) : p < best[0])) best = [p, p + k.length];
        if (!nearest) break;
      }
    }
    return best;
  };
  const lo = Math.max(cursor, hint - LANG_WINDOW);
  const hi = Math.min(f.text.length, hint + LANG_WINDOW + key.length);
  let at = scan(lo, hi, true);
  // The fallback runs whenever the first window did not already cover the stretch after the last match (R3.2-3).
  const end = Math.min(f.text.length, cursor + LANG_WINDOW + key.length);
  if (at === null && !(lo <= cursor && hi >= end)) at = scan(cursor, end, false);
  return at;
}

/** The text lines of one page with the language lines placed around the lines that hold each span's words (D-71). */
export function withLanguages(text: string[], spans: LangSpan[], runs: Run[], docLang: string | null, stats?: LangStats): { lines: string[]; unplaced: number } {
  if (!spans.length) return { lines: text, unplaced: 0 };
  // Each marked-content id's text, in content order, and where it begins in the page's drawn text (whitespace removed).
  const byMcid = new Map<number, { text: string; raw: string; at: number; first: number }>();
  let pos = 0;
  runs.forEach((r, k) => {
    const t = fold(r.text);
    if (r.mcid !== null) {
      const e = byMcid.get(r.mcid);
      if (e) {
        e.text += t;
        e.raw += r.text;
      } else byMcid.set(r.mcid, { text: t, raw: r.text, at: pos, first: k });
    }
    pos += t.length;
  });
  const f = flatten(text, stats);
  const before = text.map(() => [] as string[]);
  const after = text.map(() => [] as string[]);
  let cursor = 0;
  let unplaced = 0;
  for (const s of spans) {
    const parts = s.mcids.map((m) => byMcid.get(m)).filter((e) => e !== undefined).sort((x, y) => x.first - y.first);
    if (stats) stats.steps += parts.length + 1;
    const key = parts.map((e) => e.text).join('');
    const raw = parts.map((e) => e.raw).join('');
    const found = findSpan(f, key, parts.length ? parts[0].at : cursor, cursor, stats, raw);
    if (!found) {
      if (key) unplaced++;
      continue;
    }
    before[f.line[found[0]]].push(`[language: ${s.lang}]`);
    after[f.line[found[1] - 1]].unshift(`[language: ${s.previous ?? docLang ?? NONE_IN_TREE}]`);
    cursor = found[0];
  }
  return { lines: text.flatMap((t, i) => [...before[i], t, ...after[i]]), unplaced };
}

/** The sentence for language changes whose words are not heard (R3.1-2): they get no language line, and the result says so. */
export function unplacedNote(n: number): string | null {
  if (!n) return null;
  return n === 1
    ? 'The structure tree marks 1 change of language whose words were not found in the heard text; it has no language line.'
    : `The structure tree marks ${n} changes of language whose words were not found in the heard text; they have no language line.`;
}

/** The whole transcript of a capture (SPEC section 4). */
export function buildTranscript(payload: Pick<Payload, 'heard' | 'structTrees' | 'runs' | 'file'>, stats?: LangStats): Transcript {
  const pages = pagesOf(payload.heard);
  const trees = new Map<number, StructPage>();
  for (const s of payload.structTrees) if (!trees.has(s.p)) trees.set(s.p, s);
  const runsByPage = new Map<number, Run[]>();
  for (const r of payload.runs) {
    const list = runsByPage.get(r.p);
    if (list) list.push(r);
    else runsByPage.set(r.p, [r]);
  }
  const docLang = topLanguage(trees.get(1)?.tree ?? payload.structTrees[0]?.tree ?? null);
  const texts: { page: number; text: string }[] = [{ page: 1, text: startLine(docLang) }];
  const pageCount = Math.max(payload.file.pagesRead, 0);
  let unplaced = 0;
  for (let p = 1; p <= pageCount; p++) {
    const pg = pages.get(p);
    const structure = pg && pg.root !== null ? structureLines(pg.nodes, pg.root) : [];
    const plain = pg && pg.root !== null ? textLines(pg.nodes, pg.root) : [];
    const tree = trees.get(p)?.tree ?? null;
    const spans = languageSpans(tree, topLanguage(tree) ?? docLang);
    const placed = withLanguages(plain, spans, runsByPage.get(p) ?? [], docLang, stats);
    unplaced += placed.unplaced;
    texts.push({ page: p, text: 'Structure:' }, ...structure.map((t) => ({ page: p, text: t })), { page: p, text: 'Text:' }, ...placed.lines.map((t) => ({ page: p, text: t })));
  }
  const noTagText = payload.heard.some((h) => !h.g && Array.isArray(h.owns) && h.owns.length > 0 && !clean(h.n));
  return { lines: texts.map((t, k) => ({ n: k + 1, page: t.page, text: t.text })), noTagText, languagesUnplaced: unplaced };
}

/** The transcript as plain text, one line each, as the golden files hold it. */
export function transcriptText(lines: Pick<Line, 'text'>[]): string {
  return lines.map((l) => `${l.text}\n`).join('');
}
