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

/** The nodes below `start` of a role in `want`, looking through pass-through containers and ignored nodes only. */
function collect(nodes: Page, start: HeardRecord, want: (r: string) => boolean, seen: Set<string>): HeardRecord[] {
  const found: HeardRecord[] = [];
  const stack = [...start.c].reverse();
  while (stack.length) {
    const id = stack.pop() as string;
    const h = nodes.get(id);
    if (!h || seen.has(id)) continue;
    if (h.r && want(h.r) && !h.g) {
      seen.add(id);
      found.push(h);
    } else if (h.g || PASS_THROUGH.has(h.r ?? 'none')) {
      seen.add(id);
      for (let k = h.c.length - 1; k >= 0; k--) stack.push(h.c[k]);
    }
  }
  return found;
}

/**
 * One announced element of the structure layer, in reading order. The lines
 * of the grammar are rendered from these (structureLines), and milestone 4's
 * diff compares their shape without names (src/core/compare.ts). `id` is the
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
      const items = collect(nodes, h, (r) => r === 'listitem', seen);
      out.push({ kind: 'list', id: h.i, items: items.length, name });
      work.push({ item: { kind: 'end', of: 'list' } });
      for (let k = items.length - 1; k >= 0; k--) {
        kids(items[k]);
        work.push({ item: { kind: 'bullet', id: items[k].i, name: clean(items[k].n) } });
      }
    } else if (role === 'listitem') {
      out.push({ kind: 'bullet', id: h.i, name });
      kids(h);
    } else if (role === 'table') {
      const rows = collect(nodes, h, (r) => r === 'row', seen).map((row) => collect(nodes, row, (r) => CELL_ROLES.has(r), seen));
      const columns = rows.reduce((m, r) => Math.max(m, r.length), 0);
      const headers: string[] = [];
      rows.forEach((r, ri) => r.forEach((cell, ci) => {
        if (cell.r === 'columnheader' || cell.r === 'rowheader') headers.push(`${cell.r === 'columnheader' ? 'column' : 'row'} ${ri + 1}-${ci + 1}`);
      }));
      out.push({ kind: 'table', id: h.i, rows: rows.length, columns, headers, name });
      work.push({ item: { kind: 'end', of: 'table' } });
      for (let r = rows.length - 1; r >= 0; r--) {
        for (let c = rows[r].length - 1; c >= 0; c--) {
          const cell = rows[r][c];
          kids(cell);
          const header = cell.r === 'columnheader' ? 'column' : cell.r === 'rowheader' ? 'row' : null;
          work.push({ item: { kind: 'cell', id: cell.i, row: r + 1, column: c + 1, header, name: clean(cell.n) } });
        }
      }
    } else if (OTHER_ANNOUNCED[role]) {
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

/**
 * The first and last text line (from `from`) that hold a span's words: a word
 * matches a line's word as stored or reversed (right-to-left text is stored in
 * visual order and heard in logical order). Null when no line holds them.
 */
export function findLines(lines: string[], words: string[], from = 0): [number, number] | null {
  if (!words.length) return null;
  const has = (line: string, w: string) => line.split(' ').some((t) => t === w || t === reverse(w));
  let a = -1;
  for (let i = from; i < lines.length; i++) {
    if (words.some((w) => has(lines[i], w))) {
      a = i;
      break;
    }
  }
  if (a < 0) return null;
  const left = new Set(words);
  let b = a;
  for (let i = a; i < lines.length && left.size; i++) {
    const hit = [...left].filter((w) => has(lines[i], w));
    if (!hit.length) break;
    for (const w of hit) left.delete(w);
    b = i;
  }
  return [a, b];
}

/** The text lines of one page with the language lines placed around the lines that hold each span's words. */
export function withLanguages(text: string[], spans: LangSpan[], runs: Run[], docLang: string | null): string[] {
  if (!spans.length) return text;
  const before = text.map(() => [] as string[]);
  const after = text.map(() => [] as string[]);
  let from = 0;
  for (const s of spans) {
    const ids = new Set(s.mcids);
    const words = clean(runs.filter((r) => r.mcid !== null && ids.has(r.mcid)).map((r) => r.text).join(' '))
      .split(' ')
      .filter(Boolean);
    const at = findLines(text, words, from);
    if (!at) continue;
    before[at[0]].push(`[language: ${s.lang}]`);
    after[at[1]].unshift(`[language: ${s.previous ?? docLang ?? 'not declared'}]`);
    from = at[0];
  }
  return text.flatMap((t, i) => [...before[i], t, ...after[i]]);
}

/** The whole transcript of a capture (SPEC section 4). */
export function buildTranscript(payload: Pick<Payload, 'heard' | 'structTrees' | 'runs' | 'file'>): Transcript {
  const pages = pagesOf(payload.heard);
  const trees = new Map<number, StructPage>();
  for (const s of payload.structTrees) if (!trees.has(s.p)) trees.set(s.p, s);
  const docLang = topLanguage(trees.get(1)?.tree ?? payload.structTrees[0]?.tree ?? null);
  const texts: { page: number; text: string }[] = [{ page: 1, text: `Document language: ${docLang ?? 'not declared'}` }];
  const pageCount = Math.max(payload.file.pagesRead, 0);
  for (let p = 1; p <= pageCount; p++) {
    const pg = pages.get(p);
    const structure = pg && pg.root !== null ? structureLines(pg.nodes, pg.root) : [];
    let text = pg && pg.root !== null ? textLines(pg.nodes, pg.root) : [];
    const tree = trees.get(p)?.tree ?? null;
    const spans = languageSpans(tree, topLanguage(tree) ?? docLang);
    text = withLanguages(
      text,
      spans,
      payload.runs.filter((r) => r.p === p),
      docLang,
    );
    texts.push({ page: p, text: 'Structure:' }, ...structure.map((t) => ({ page: p, text: t })), { page: p, text: 'Text:' }, ...text.map((t) => ({ page: p, text: t })));
  }
  const noTagText = payload.heard.some((h) => !h.g && Array.isArray(h.owns) && h.owns.length > 0 && !clean(h.n));
  return { lines: texts.map((t, k) => ({ n: k + 1, page: t.page, text: t.text })), noTagText };
}

/** The transcript as plain text, one line each, as the golden files hold it. */
export function transcriptText(lines: Pick<Line, 'text'>[]): string {
  return lines.map((l) => `${l.text}\n`).join('');
}
