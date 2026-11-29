/**
 * The eight fault classes (SPEC section 4; AC-39 to AC-48). Pure: no DOM.
 *
 * File faults are found in the file by the intended-reading walk
 * (src/core/intended.ts): `missing-alt`, `untagged-content`, `table`,
 * `reversed-rtl`, `language`, `repeated-text`. Reading differences come from
 * the diff of the heard tree's two layers against the intended reading's two
 * projections: the heard structure against the structure tree (roles, order,
 * a table's rows, columns and header cells), the heard text against the
 * intended text (in order and in words, whitespace collapsed, Artifact text
 * left out): `reading-order` and `heard-differs`. An element the heard tree
 * gives no name, or whose words it gives apart from it, is never a difference
 * for that reason alone: the structure is compared without names, and the
 * text without the elements it belongs to (AC-40, AC-47).
 *
 * Every diff is bounded (src/core/diff.ts) and each list is cut at 5000 lines
 * (AC-38). Keys never hold a page (AC-48).
 */
import classes from './data/fault-classes.json';
import { COMPARED_NOTE, cutLists, diff, hunks, type Hunk } from './diff';
import { buildIntended, type Element, type Intended } from './intended';
import type { Payload, Run } from './payload';
import { pagesOf, renderItem, structureItems, textLines, type StructItem } from './transcript';
import { clip, firstWords, normalise, scriptOf, scriptsOfLanguage, tokens, words, type Token } from './words';

export type FaultClass = keyof typeof classes;
export type Severity = 'error' | 'warning';
export type FaultKind = 'file' | 'reading';

export interface FaultClassInfo {
  title: string;
  kind: FaultKind;
  severity: Severity;
  severityWithoutMarkedContent?: Severity;
  why: string;
}

export const FAULT_CLASSES = classes as Record<FaultClass, FaultClassInfo>;

/** The classes the engine reports, in the order the Differences tab and the reports list them. */
export const CLASS_ORDER: FaultClass[] = ['missing-alt', 'untagged-content', 'table', 'reversed-rtl', 'language', 'repeated-text', 'reading-order', 'heard-differs'];

/**
 * payloadVersion 1 never reads the marked-content properties (part 3 of AC-12;
 * DECISIONS.md D-18), so `reversed-rtl` is a warning (AC-43) and `language`
 * judges the structure tree's `lang` only (AC-44).
 */
export const MARKED_CONTENT_READ = false;

export interface Fault {
  key: string;
  class: FaultClass;
  kind: FaultKind;
  severity: Severity;
  page: number;
  heard: string;
  intended: string;
  /** Milestone 5 marks the reading differences that match `quirks.json`; milestone 4 marks none. */
  quirk: boolean;
  /** `reading-order` only: the two blocks, as heard (first words and page). */
  blocks?: { words: string; page: number }[];
}

export interface Findings {
  intended: Intended;
  faults: Fault[];
  /** Sentences about the comparison itself (a cut, a comparison that ran out of steps, no tags). */
  notes: string[];
}

/** The note when there is nothing to compare. */
export const NO_TAGS_TO_COMPARE = 'This PDF has no tags, so there is no intended reading to compare with what is heard.';
/** The note when a diff ran out of steps (D-81). */
export const TOO_DIFFERENT = 'The heard text differs too much from the intended text to compare word by word; the rest is one difference.';

/** The part of a key that stands for an element: the first 60 characters of its normalised text (AC-48). */
const keyText = (s: string) => [...normalise(s)].slice(0, 60).join('');
export function faultKey(cls: FaultClass, role: string, text: string): string {
  return `${cls}|${role}|${keyText(text)}`;
}

function severityOf(cls: FaultClass): Severity {
  const c = FAULT_CLASSES[cls];
  return !MARKED_CONTENT_READ && c.severityWithoutMarkedContent ? c.severityWithoutMarkedContent : c.severity;
}

function fault(cls: FaultClass, role: string, keyOf: string, page: number, heard: string, intended: string, extra: Partial<Fault> = {}): Fault {
  return { key: faultKey(cls, role, keyOf), class: cls, kind: FAULT_CLASSES[cls].kind, severity: severityOf(cls), page, heard: clip(normalise(heard)), intended: clip(normalise(intended)), quirk: false, ...extra };
}

/** Faults compared as multisets by key (AC-48, AC-59, AC-67): each key counts as often as it occurs. */
export function compareFaults<T extends { key: string }>(baseline: readonly T[], run: readonly T[]): { new: T[]; fixed: T[]; unchanged: T[] } {
  const left = new Map<string, T[]>();
  for (const f of baseline) left.set(f.key, [...(left.get(f.key) ?? []), f]);
  const out = { new: [] as T[], fixed: [] as T[], unchanged: [] as T[] };
  for (const f of run) {
    const same = left.get(f.key);
    if (same && same.length) {
      same.shift();
      out.unchanged.push(f);
    } else out.new.push(f);
  }
  for (const rest of left.values()) out.fixed.push(...rest);
  return out;
}

// ---- The heard side ---------------------------------------------------------------

interface HeardWord {
  text: string;
  page: number;
  line: string;
}

interface Heard {
  structure: { page: number; items: StructItem[] }[];
  lines: { page: number; text: string }[];
}

function heardSide(payload: Pick<Payload, 'heard' | 'file'>): Heard {
  const pages = pagesOf(payload.heard);
  const structure: Heard['structure'] = [];
  const lines: Heard['lines'] = [];
  const nums = [...pages.keys()].sort((a, b) => a - b);
  for (const p of nums) {
    const pg = pages.get(p)!;
    if (pg.root === null) continue;
    structure.push({ page: p, items: structureItems(pg.nodes, pg.root) });
    for (const t of textLines(pg.nodes, pg.root)) lines.push({ page: p, text: t });
  }
  return { structure, lines };
}

// ---- Shapes: the structure compared without names ---------------------------------

/** The shape of an announced element without its name, or null for the lines a table or list token already holds. */
function shapeKey(it: StructItem): string | null {
  switch (it.kind) {
    case 'heading':
      return it.level !== null ? `heading ${it.level}` : 'heading';
    case 'paragraph':
    case 'link':
    case 'figure':
      return it.kind;
    case 'list':
      return `list ${it.items}`;
    case 'table':
      return `table ${it.rows}x${it.columns} ${it.headers.join(',')}`;
    case 'other':
      return it.word;
    default:
      return null;
  }
}

/** How a shape is written in a fault: the grammar's line without a name, a table with its header cells counted. */
function shapeText(it: StructItem): string {
  if (it.kind === 'table') {
    const cols = it.headers.filter((h) => h.startsWith('column')).length;
    const rows = it.headers.length - cols;
    const parts = [renderItem({ ...it, name: '' })];
    if (!it.headers.length) parts.push('no header cells');
    if (cols) parts.push(`${cols} column ${cols === 1 ? 'header' : 'headers'}`);
    if (rows) parts.push(`${rows} row ${rows === 1 ? 'header' : 'headers'}`);
    return parts.join(', ');
  }
  if (it.kind === 'figure') return 'figure';
  return renderItem({ ...(it as Exclude<StructItem, { kind: 'end' }>), name: '' } as StructItem);
}

interface Shape {
  key: string;
  text: string;
  page: number;
  kind: StructItem['kind'];
}

const shapesOf = (structure: { page: number; items: StructItem[] }[]): Shape[] =>
  structure.flatMap(({ page, items }) =>
    items.flatMap((it) => {
      const key = shapeKey(it);
      return key === null ? [] : [{ key, text: shapeText(it), page, kind: it.kind }];
    }),
  );

// ---- Words in content order, with what each belongs to ----------------------------

type Category = 'owned' | 'artifact' | 'untagged' | 'orphan';

interface RunWord {
  text: string;
  run: number;
}

const isArtifact = (r: Run) => r.tag === 'Artifact' || r.tags.includes('Artifact');

/** The heard words of a list of text lines, with their page and line. */
function heardWords(lines: { page: number; text: string }[]): HeardWord[] {
  return lines.flatMap((l) => words(l.text).map((w) => ({ text: w, page: l.page, line: l.text })));
}

// ---- The whole check --------------------------------------------------------------

/** Finds every fault of a capture (milestone 4: none is marked a quirk yet). */
export function findFaults(payload: Pick<Payload, 'heard' | 'structTrees' | 'runs' | 'file' | 'tagged' | 'structCut'>): Findings {
  const intended = buildIntended(payload);
  const notes: string[] = [];
  if (!payload.tagged) return { intended, faults: [], notes: [NO_TAGS_TO_COMPARE] };
  const heard = heardSide(payload);
  const faults: Fault[] = [];

  // AC-38: each compared list is cut at 5000 lines.
  const iBlocks = blocksOf(intended);
  const sh = cutLists(shapesOf(heard.structure), shapesOf(intended.structure));
  const tx = cutLists(heard.lines, iBlocks);
  if (sh.cut || tx.cut) notes.push(COMPARED_NOTE);

  // ---- Heard words against every run's words, page by page: which heard words are artifacts or untagged text.
  const owned = intended.owned;
  const category = (r: Run): Category => (isArtifact(r) ? 'artifact' : r.mcid === null ? 'untagged' : owned.get(r.p)?.has(r.mcid) ? 'owned' : 'orphan');
  const hWords = heardWords(tx.a);
  const keep = new Array<boolean>(hWords.length).fill(true);
  const runHeard = new Array<boolean>(payload.runs.length).fill(false);
  // Grouped by page once, so the whole pass stays linear in the input.
  const hByPage = new Map<number, number[]>();
  hWords.forEach((w, i) => {
    const list = hByPage.get(w.page);
    if (list) list.push(i);
    else hByPage.set(w.page, [i]);
  });
  const rByPage = new Map<number, RunWord[]>();
  payload.runs.forEach((r, ri) => {
    if (!hByPage.has(r.p)) return;
    const list = rByPage.get(r.p) ?? [];
    rByPage.set(r.p, list);
    for (const w of words(r.text)) list.push({ text: w, run: ri });
  });
  for (const [p, hIdx] of hByPage) {
    const rWords = rByPage.get(p) ?? [];
    const hT = tokens(hIdx.map((i) => hWords[i].text));
    const rT = tokens(rWords.map((w) => w.text));
    const d = diff(hT.map((t) => t.key), rT.map((t) => t.key));
    for (const [a, b] of d.pairs) {
      const run = rWords[rT[b].from].run;
      const cat = category(payload.runs[run]);
      if (cat === 'owned') continue;
      if (cat === 'untagged' || cat === 'orphan') for (let k = rT[b].from; k <= rT[b].to; k++) runHeard[rWords[k].run] = true;
      for (let k = hT[a].from; k <= hT[a].to; k++) keep[hIdx[k]] = false;
    }
  }

  // ---- untagged-content (AC-41): runs outside the structure tree, not artifacts, that are heard (D-83).
  let group: { runs: number[]; page: number } | null = null;
  const flush = () => {
    if (!group) return;
    const text = normalise(group.runs.map((i) => payload.runs[i].text).join(' '));
    if (text) faults.push(fault('untagged-content', 'none', text, group.page, text, ''));
    group = null;
  };
  payload.runs.forEach((r, i) => {
    const cat = category(r);
    const counts = (cat === 'untagged' || (cat === 'orphan' && !payload.structCut)) && runHeard[i];
    if (!counts) {
      if (cat !== 'artifact') flush();
      return;
    }
    if (group && group.page === r.p) group.runs.push(i);
    else {
      flush();
      group = { runs: [i], page: r.p };
    }
  });
  flush();

  // ---- File faults from the structure tree.
  const items = itemIndex(intended, heard);
  // The first heard text line of each page that holds a token, by the token's key.
  const lineOf = new Map<string, string>();
  for (const l of heard.lines) for (const t of tokens(words(l.text))) if (!lineOf.has(`${l.page}\u0002${t.key}`)) lineOf.set(`${l.page}\u0002${t.key}`, l.text);
  const heardLineFor = (page: number, text: string): string => {
    const t = tokens(words(text));
    return t.length ? (lineOf.get(`${page}\u0002${t[0].key}`) ?? '') : '';
  };
  const ownText = (el: Element) => el.text || captionOf(intended, el) || el.heading || '';
  const replacedAbove = (el: Element): boolean => {
    for (let p = el.parent; p; p = intended.byId.get(p)?.parent ?? null) {
      const a = intended.byId.get(p)!;
      if (a.alt !== null && a.role !== 'Figure') return true;
    }
    return false;
  };
  const docScript = scriptOf(intended.words.map((w) => w.text).join(' '));
  const runsAt = new Map<string, Run[]>();
  for (const r of payload.runs) {
    if (r.mcid === null || isArtifact(r)) continue;
    const k = `${r.p}:${r.mcid}`;
    const list = runsAt.get(k);
    if (list) list.push(r);
    else runsAt.set(k, [r]);
  }
  const runsOf = (el: Element) => el.mcids.flatMap((m) => runsAt.get(`${el.page}:${m}`) ?? []);

  for (const el of intended.elements) {
    // missing-alt (AC-42): a Figure with neither Alt nor ActualText.
    if (el.role === 'Figure' && !normalise(el.alt ?? '')) {
      faults.push(fault('missing-alt', el.role, ownText(el), el.page, items.heardLine(el) ?? '', 'figure, no description'));
    }
    // table (AC-45): no header cell, or headers that do not fit the cells.
    if (el.role === 'Table') {
      const why = tableProblem(intended, el);
      if (why) faults.push(fault('table', el.role, ownText(el), el.page, items.heardLine(el) ?? '', `${items.intendedLine(el) ?? 'table'}, ${why}`));
    }
    // repeated-text (AC-46): an Alt or ActualText that repeats the element's own text.
    if (el.alt !== null && normalise(el.stored) && normalise(el.alt).toLowerCase() === normalise(el.stored).toLowerCase()) {
      faults.push(fault('repeated-text', el.role, ownText(el), el.page, items.heardLine(el) ?? heardLineFor(el.page, el.stored), el.alt));
    }
    if (el.role === 'Figure' || replacedAbove(el)) continue;
    const replaced = el.alt !== null;
    // reversed-rtl (AC-43): a right-to-left run stored in visual order, judged inside one show-text string (S3-6, D-84).
    if (!replaced) {
      const bad = runsOf(el).filter((r) => !r.tags.includes('ReversedChars') && r.tag !== 'ReversedChars' && storedVisually(r.text));
      if (bad.length) {
        const text = bad.map((r) => r.text).join(' ');
        faults.push(fault('reversed-rtl', el.role, ownText(el), el.page, heardLineFor(el.page, text), text));
      }
    }
    // language (AC-44): the text's script against the language in force (the structure tree's lang; D-85).
    const direct = normalise(replaced ? (el.alt ?? '') : runsOf(el).map((r) => r.text).join(' '));
    if (direct) {
      const script = scriptOf(direct);
      const expected = el.langInForce ? scriptsOfLanguage(el.langInForce) : docScript ? [docScript] : null;
      if (script && expected && !expected.includes(script)) {
        faults.push(fault('language', el.role, ownText(el), el.page, heardLineFor(el.page, direct), direct));
      }
    }
  }

  // ---- Reading differences, page by page: both trees are read page by page, and each page's diff has its own
  // linear budget, so many small differences on a long file do not exhaust one budget (D-81).
  const shH = byPage(sh.a);
  const shI = byPage(sh.b);
  const hKept = byPage(hWords.filter((_, i) => keep[i]));
  const iWords = byPage(tx.b.flatMap((b) => b.words));
  const pages = [...new Set([...shH.keys(), ...shI.keys(), ...hKept.keys(), ...iWords.keys()])].sort((x, y) => x - y);
  for (const p of pages) {
    // The structure.
    const a = shH.get(p) ?? [];
    const b = shI.get(p) ?? [];
    const shapeDiff = diff(a.map((s) => s.key), b.map((s) => s.key));
    if (!shapeDiff.exact) notes.push(TOO_DIFFERENT);
    for (const h of hunks(shapeDiff.pairs, a.length, b.length)) {
      const hs = a.slice(h.aFrom, h.aTo);
      const is = b.slice(h.bFrom, h.bTo);
      const first = is[0] ?? hs[0];
      faults.push(fault('heard-differs', first.kind, is.map((s) => s.text).join('; ') || hs.map((s) => s.text).join('; '), p, hs.map((s) => s.text).join('; '), is.map((s) => s.text).join('; ')));
    }
    // The text.
    faults.push(...textDifferences(hKept.get(p) ?? [], iWords.get(p) ?? [], notes, p));
  }

  const order = new Map(CLASS_ORDER.map((c, i) => [c, i]));
  const sorted = faults.map((f, i) => ({ f, i })).sort((x, y) => x.f.page - y.f.page || (x.f.kind === y.f.kind ? 0 : x.f.kind === 'file' ? -1 : 1) || order.get(x.f.class)! - order.get(y.f.class)! || x.i - y.i);
  return { intended, faults: sorted.map((x) => x.f), notes: [...new Set(notes)] };
}

/** A list grouped by page, in its order. */
function byPage<T extends { page: number }>(list: readonly T[]): Map<number, T[]> {
  const out = new Map<number, T[]>();
  for (const x of list) {
    const l = out.get(x.page);
    if (l) l.push(x);
    else out.set(x.page, [x]);
  }
  return out;
}

/** The intended text in blocks: consecutive words of one announced element on one page (a block is a "line" for the cut of AC-38). */
function blocksOf(intended: Intended): { page: number; unit: string; words: { text: string; page: number }[] }[] {
  const out: { page: number; unit: string; words: { text: string; page: number }[] }[] = [];
  for (const w of intended.words) {
    const last = out[out.length - 1];
    if (last && last.unit === w.unit && last.page === w.page) last.words.push({ text: w.text, page: w.page });
    else out.push({ page: w.page, unit: w.unit, words: [{ text: w.text, page: w.page }] });
  }
  return out;
}

/** The caption's text of a Table or Figure, if it has one. */
function captionOf(intended: Intended, el: Element): string {
  for (const k of el.kids) {
    const c = intended.byId.get(k);
    if (c?.role === 'Caption' && c.text) return c.text;
  }
  return '';
}

/** Each element's item in the intended structure, and the heard item at the same place (the n-th of its kind on its page). */
function itemIndex(intended: Intended, heard: Heard) {
  const where = new Map<string, { page: number; kind: string; n: number; item: StructItem }>();
  for (const { page, items } of intended.structure) {
    const seen = new Map<string, number>();
    for (const it of items) {
      if (it.kind === 'end') continue;
      const n = seen.get(it.kind) ?? 0;
      seen.set(it.kind, n + 1);
      where.set(it.id, { page, kind: it.kind, n, item: it });
    }
  }
  const heardBy = new Map<string, StructItem[]>();
  for (const { page, items } of heard.structure) {
    for (const it of items) {
      const k = `${page}:${it.kind}`;
      const list = heardBy.get(k);
      if (list) list.push(it);
      else heardBy.set(k, [it]);
    }
  }
  const heardAt = (page: number, kind: string, n: number): StructItem | undefined => heardBy.get(`${page}:${kind}`)?.[n];
  return {
    heardLine(el: Element): string | null {
      const w = where.get(el.id);
      const h = w && heardAt(w.page, w.kind, w.n);
      return h ? renderItem(h) : null;
    },
    intendedLine(el: Element): string | null {
      const w = where.get(el.id);
      return w ? renderItem({ ...(w.item as Exclude<StructItem, { kind: 'end' }>), name: '' } as StructItem) : null;
    },
  };
}

/**
 * A table's fault (AC-45), or null: no header cell; a cell whose `headers`
 * names no header cell of the table; or a header row whose width, with
 * column spans, differs from the table's (D-86).
 */
export function tableProblem(intended: Intended, table: Element): string | null {
  const rows: Element[][] = [];
  const stack = [...table.kids].reverse();
  while (stack.length) {
    const el = intended.byId.get(stack.pop()!)!;
    if (el.role === 'TR') rows.push(el.kids.map((k) => intended.byId.get(k)!).filter((c) => c.role === 'TH' || c.role === 'TD'));
    else if (el.role === 'THead' || el.role === 'TBody' || el.role === 'TFoot') for (let k = el.kids.length - 1; k >= 0; k--) stack.push(el.kids[k]);
  }
  const cells = rows.flat();
  const ths = cells.filter((c) => c.role === 'TH');
  if (!ths.length) return 'no header cell';
  const ids = new Set(ths.map((c) => c.structId).filter((x): x is string => typeof x === 'string'));
  for (const c of cells) {
    if (Array.isArray(c.headers) && c.headers.some((h) => typeof h !== 'string' || !ids.has(h))) return 'a cell names a header that is not one of the table\'s header cells';
  }
  // Widths with spans: a cell spanning rows takes its columns in the rows below.
  const widths: number[] = [];
  const carry: number[] = [];
  rows.forEach((r, i) => {
    let w = carry[i] ?? 0;
    for (const c of r) {
      const cs = Math.max(1, Math.floor(Number(c.colSpan) || 1));
      const rs = Math.max(1, Math.floor(Number(c.rowSpan) || 1));
      w += cs;
      for (let k = 1; k < rs && i + k < rows.length; k++) carry[i + k] = (carry[i + k] ?? 0) + cs;
    }
    widths.push(w);
  });
  const width = Math.max(...widths);
  const headRow = rows.findIndex((r) => r.length > 0 && r.every((c) => c.role === 'TH'));
  if (headRow >= 0 && widths[headRow] !== width) return `the header row covers ${widths[headRow]} of ${width} columns`;
  return null;
}

/**
 * Whether a show-text string holds a right-to-left word stored in visual order
 * (AC-43, S3-6): Hebrew final letters (ך ם ן ף ץ) come only at the end of a
 * word, and Arabic ة and ى only at the end, the article ال only at the start;
 * a string whose words show more of these signs reversed than in place is in
 * visual order (D-84).
 */
export function storedVisually(text: string): boolean {
  let visual = 0;
  let logical = 0;
  for (const w of text.match(/[א-ת]{2,}|[ؠ-ي]{2,}/gu) ?? []) {
    const first = w[0];
    const last = w[w.length - 1];
    if (/[ךםןףץ]/u.test(first)) visual++;
    if (/[ךםןףץ]/u.test(last)) logical++;
    if (/[כמנפצ]/u.test(last)) visual++;
    if (/[ةى]/u.test(first)) visual++;
    if (/[ةى]/u.test(last)) logical++;
    if (w.length >= 3 && w.startsWith('ال')) logical++;
    if (w.length >= 4 && w.endsWith('لا')) visual++;
  }
  return visual > logical;
}

/**
 * The heard text against the intended text: one fault per changed block; a
 * block of the intended text that is heard elsewhere, word for word, is one
 * `reading-order` fault naming the first words of the two blocks and their
 * pages (AC-39); a change only in spacing is none (D-81). One page at a time:
 * every word here is on `page`.
 */
function textDifferences(heard: HeardWord[], intended: { text: string; page: number }[], notes: string[], page: number): Fault[] {
  const hT = tokens(heard.map((w) => w.text));
  const iT = tokens(intended.map((w) => w.text));
  const d = diff(hT.map((t) => t.key), iT.map((t) => t.key));
  if (!d.exact) notes.push(TOO_DIFFERENT);
  const all = hunks(d.pairs, hT.length, iT.length).filter((h) => !spacingOnly(h, hT, iT));
  const sameKeys = (a: Token[], b: Token[]) => a.length > 0 && a.length === b.length && a.every((t, i) => t.key === b[i].key);
  // The heard parts of the hunks, by their keys, so each deleted part finds its moved copy in one look-up.
  const join = (toks: Token[]) => toks.map((t) => t.key).join('\u0002');
  const heardParts = new Map<string, number[]>();
  all.forEach((g, k) => {
    if (g.aTo === g.aFrom) return;
    const key = join(hT.slice(g.aFrom, g.aTo));
    const list = heardParts.get(key);
    if (list) list.push(k);
    else heardParts.set(key, [k]);
  });
  const used = new Set<number>();
  const moves = new Map<number, { ins: number }>();
  all.forEach((h, i) => {
    if (h.bTo === h.bFrom || used.has(i)) return;
    const gone = iT.slice(h.bFrom, h.bTo);
    const j = (heardParts.get(join(gone)) ?? []).find((k) => k !== i && !used.has(k) && sameKeys(hT.slice(all[k].aFrom, all[k].aTo), gone));
    if (j !== undefined) {
      used.add(j);
      used.add(i);
      moves.set(i, { ins: j });
    }
  });
  const insOf = new Set([...moves.values()].map((m) => m.ins));
  const text = (toks: Token[]) => toks.map((t) => t.text).join(' ');
  // The index in the intended list of the heard token at `a` (through the pairs), for a move's direction.
  const iIndexOfH = (a: number): number => {
    let lo = 0;
    let hi = d.pairs.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (d.pairs[mid][0] < a) lo = mid + 1;
      else hi = mid;
    }
    return lo < d.pairs.length ? d.pairs[lo][1] : iT.length;
  };
  const out: Fault[] = [];
  all.forEach((h, i) => {
    const move = moves.get(i);
    const wasIns = insOf.has(i);
    const hs = hT.slice(h.aFrom, h.aTo);
    const is = iT.slice(h.bFrom, h.bTo);
    if (move) {
      const g = all[move.ins];
      const moved = text(is);
      const later = iIndexOfH(g.aFrom) > h.bFrom;
      // The other block: the intended words right after the moved one (moved later), or the heard words right after it (moved earlier).
      const other = later ? text(iT.slice(h.bTo, h.bTo + 6)) : text(hT.slice(g.aTo, g.aTo + 6));
      const a = { words: firstWords(moved), page };
      const b = { words: firstWords(other), page };
      const heardOrder = later ? [b, a] : [a, b];
      const intendedOrder = later ? [a, b] : [b, a];
      out.push(fault('reading-order', 'text', moved, a.page, heardOrder.map((x) => x.words).join(' … '), intendedOrder.map((x) => x.words).join(' … '), { blocks: heardOrder }));
      // What else changed in the same place.
      if (h.aTo > h.aFrom) out.push(fault('heard-differs', 'text', text(hs), page, text(hs), ''));
      return;
    }
    if (wasIns) {
      if (is.length) out.push(fault('heard-differs', 'text', text(is), page, '', text(is)));
      return;
    }
    out.push(fault('heard-differs', 'text', text(is) || text(hs), page, text(hs), text(is)));
  });
  return out;
}

/** A hunk whose two sides are the same text once spaces are taken out (words split or joined differently). */
function spacingOnly(h: Hunk, a: Token[], b: Token[]): boolean {
  const join = (toks: Token[]) => toks.map((t) => (t.key.startsWith('\u0001') ? t.key : t.text)).join('');
  return h.aTo > h.aFrom && h.bTo > h.bFrom && join(a.slice(h.aFrom, h.aTo)) === join(b.slice(h.bFrom, h.bTo));
}

