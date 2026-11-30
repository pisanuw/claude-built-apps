/**
 * The intended reading (AC-37): what the file says, from the structure tree
 * the job returned (part 1 of AC-12) and the show-text strings it owns
 * (part 2), never from the heard tree.
 *
 * It follows the tree's order and uses the structure tree's `alt` (`Alt`,
 * else `ActualText`; on an element that is not a Figure it is read as the
 * element's text replacement), `lang` and the table attributes. It gives:
 * - `lines`: the joined reading, each element with its text (the grammar of
 *   section 4 with the file's text as each element's name);
 * - `structure`: the first projection, the elements without text, built with
 *   the same grammar as the transcript (`structureItems`) from the roles pdf.js
 *   gives each structure element (pdf.js 6.5.438's PDF_ROLE_TO_HTML_ROLE), so
 *   the diff compares like with like;
 * - `words`: the second projection, the text in order, from the show-text
 *   strings the structure tree owns by content id and that are not tagged
 *   `Artifact`, an `alt` replacing the text of an element that is not a Figure.
 *
 * Pure and deterministic; every walk uses an explicit stack.
 */
import type { HeardRecord, Payload, Run, StructNode } from './payload';
import { renderItem, structureItems, topLanguage, type Line, type Page, type StructItem } from './transcript';
import { normalise, own, words as wordsOf } from './words';

/** One structure element, as the fault classes need it. */
export interface Element {
  /** `s<page>.<n>`: unique in the result. */
  id: string;
  /** The structure type, as the tree gives it (`H1`, `P`, `Figure`, `TD`, ...). */
  role: string;
  /** The ARIA role pdf.js gives it, or null when pdf.js gives none. */
  aria: string | null;
  page: number;
  parent: string | null;
  alt: string | null;
  /** The element's own `lang`, and the language in force at it (its own or an ancestor's). */
  lang: string | null;
  langInForce: string | null;
  /** Table attributes as the tree gives them. */
  scope?: string;
  rowSpan?: number;
  colSpan?: number;
  headers?: unknown;
  structId?: string;
  /** Marked-content ids this element holds directly. */
  mcids: number[];
  /** Element children's ids. */
  kids: string[];
  /** The id of the announced element this one's text belongs to (itself when it is announced). */
  unit: string;
  /** Its text as the file stores it (its runs and those of children that are not announced), whitespace collapsed. */
  stored: string;
  /** Its text as intended: `alt` for an element that is not a Figure, else as stored. */
  text: string;
  /** The text of the nearest heading before it in the tree (for keys, AC-48). */
  heading: string | null;
}

/** A word of the intended text, with its page, the announced element it belongs to and its segment (one show-text string, or one `alt`; D-116). */
export interface IntendedWord {
  text: string;
  page: number;
  unit: string;
  seg: number;
}

export interface Intended {
  lines: Line[];
  /** Per page, the announced elements as the grammar walks them (the first projection). */
  structure: { page: number; items: StructItem[] }[];
  words: IntendedWord[];
  elements: Element[];
  byId: Map<string, Element>;
  /** Per page, the marked-content ids the structure tree owns. */
  owned: Map<number, Set<number>>;
  /** Per page and marked-content id, the element that holds it directly. */
  holder: Map<string, Element>;
  docLang: string | null;
}

/** pdf.js 6.5.438's roles for structure types (web/pdf_viewer.mjs, PDF_ROLE_TO_HTML_ROLE); a type not listed gets none. */
const PDF_TO_ARIA: Record<string, string | null> = {
  Part: 'group', Art: 'article', Sect: 'group', Div: 'group', BlockQuote: 'blockquote', Aside: 'note', NonStruct: 'none', P: 'paragraph', H: 'heading', FENote: 'note', Sub: 'group',
  Em: 'emphasis', Strong: 'strong', Note: 'note', Code: 'code', Link: 'link', Annot: 'note', Form: 'form', L: 'list', LI: 'listitem', Table: 'table', TR: 'row', TH: 'columnheader', TD: 'cell',
  THead: 'rowgroup', TBody: 'rowgroup', TFoot: 'rowgroup', Caption: 'caption', Figure: 'figure',
};

/** Roles the grammar announces: text inside one of them belongs to it. */
const ANNOUNCED = new Set(['heading', 'paragraph', 'link', 'figure', 'list', 'listitem', 'table', 'row', 'cell', 'columnheader', 'rowheader', 'article', 'blockquote', 'note', 'caption', 'form']);

const HEADING = /^H(\d+)$/;

/**
 * The level a heading is heard at (R4.2-1, D-112): pdf.js 6.5.438 writes
 * `aria-level` only for `H<n>`, and Chromium reports a heading with no valid
 * level (1 to 9) at level 2, the ARIA default: so `H`, `H0` and `H10` and
 * deeper are heard at level 2.
 */
export function headingLevel(role: string): number {
  const lv = HEADING.exec(role);
  const n = lv ? Number(lv[1]) : 0;
  return n >= 1 && n <= 9 ? n : 2;
}

/** The ARIA role pdf.js gives a structure element, as its struct tree layer decides it. */
export function ariaRole(node: StructNode, parents: StructNode[]): string | null {
  if (HEADING.test(node.r)) return 'heading';
  let role = own(PDF_TO_ARIA, node.r) ?? null;
  if (node.r === 'TH') {
    if (node.scope === 'Row') role = 'rowheader';
    else if (node.scope === 'Column') role = 'columnheader';
    else if (parents.at(-1)?.r === 'TR' && parents.at(-2)?.r === 'TBody') role = 'rowheader';
  } else if (node.r === 'Caption') {
    const p = parents.at(-1)?.r;
    if (p !== 'Table' && p !== 'Figure') role = null;
  }
  return role;
}

const isElement = (k: StructNode | { t: string } | null): k is StructNode => k !== null && typeof (k as StructNode).r === 'string' && (k as { t?: unknown }).t === undefined;
const mcidOf = (id: string): number | null => {
  const m = /_mc(\d+)$/.exec(id);
  return m ? Number(m[1]) : null;
};
const isArtifact = (r: Run) => r.tag === 'Artifact' || r.tags.includes('Artifact');

/** Builds the intended reading of a capture. */
export function buildIntended(payload: Pick<Payload, 'structTrees' | 'runs'>): Intended {
  // Runs by page and marked-content id, artifacts left out, in content order.
  const runsAt = new Map<string, Run[]>();
  for (const r of payload.runs) {
    if (r.mcid === null || isArtifact(r)) continue;
    const key = `${r.p}:${r.mcid}`;
    const list = runsAt.get(key);
    if (list) list.push(r);
    else runsAt.set(key, [r]);
  }
  // Runs of one id are joined with a space: the payload has no glyph positions to tell a split word from two words (D-100).
  const runText = (page: number, mcid: number) => (runsAt.get(`${page}:${mcid}`) ?? []).map((r) => r.text).join(' ');
  let seg = 0;

  const elements: Element[] = [];
  const byId = new Map<string, Element>();
  const owned = new Map<number, Set<number>>();
  const holder = new Map<string, Element>();
  const structure: { page: number; items: StructItem[] }[] = [];
  const words: IntendedWord[] = [];
  const lines: { page: number; text: string }[] = [];

  const trees = [...payload.structTrees].sort((a, b) => a.p - b.p);
  const firstTree = trees.find((t) => t.p === 1)?.tree ?? trees[0]?.tree ?? null;
  const docLang = topLanguage(firstTree);
  lines.push({ page: 1, text: `Document language: ${docLang ?? 'not declared'}` });
  let heading: string | null = null;
  let counter = 0;

  for (const { p, tree } of trees) {
    if (!tree) continue;
    const own = owned.get(p) ?? new Set<number>();
    owned.set(p, own);
    // Pass 1: the elements in tree order (pre-order), with their parents, languages and units.
    const order: { node: StructNode; el: Element }[] = [];
    const stack: { node: StructNode; parents: StructNode[]; parent: Element | null; lang: string | null; unit: string | null }[] = [{ node: tree, parents: [], parent: null, lang: docLang, unit: null }];
    while (stack.length) {
      const { node, parents, parent, lang, unit } = stack.pop()!;
      const aria = ariaRole(node, parents);
      const id = `s${p}.${counter++}`;
      const inForce = node.lang || lang;
      const el: Element = {
        id, role: node.r, aria, page: p, parent: parent?.id ?? null, alt: typeof node.alt === 'string' ? node.alt : null, lang: node.lang ?? null, langInForce: inForce ?? null,
        mcids: [], kids: [], unit: aria && ANNOUNCED.has(aria) ? id : (unit ?? id), stored: '', text: '', heading: null,
      };
      for (const k of ['scope', 'rowSpan', 'colSpan', 'headers', 'structId'] as const) if (node[k] !== undefined) (el as unknown as Record<string, unknown>)[k] = node[k];
      if (parent) parent.kids.push(id);
      elements.push(el);
      byId.set(id, el);
      order.push({ node, el });
      for (const k of node.k) {
        if (k !== null && !isElement(k) && k.t === 'content') {
          const m = mcidOf(k.id);
          if (m !== null) {
            el.mcids.push(m);
            own.add(m);
            holder.set(`${p}:${m}`, el);
          }
        }
      }
      for (let i = node.k.length - 1; i >= 0; i--) {
        const k = node.k[i];
        if (isElement(k)) stack.push({ node: k, parents: [...parents, node], parent: el, lang: inForce ?? null, unit: el.unit });
      }
    }
    // Pass 2: texts, bottom-up (reverse pre-order visits children before parents).
    const replaced = (el: Element) => el.alt !== null && el.role !== 'Figure';
    for (let i = order.length - 1; i >= 0; i--) {
      const { node, el } = order[i];
      const stored: string[] = [];
      const text: string[] = [];
      let kid = 0;
      for (const k of node.k) {
        if (k === null) continue;
        if (isElement(k)) {
          const child = byId.get(el.kids[kid++])!;
          if (child.unit !== child.id) {
            stored.push(child.stored);
            text.push(child.text);
          }
        } else if (k.t === 'content') {
          const m = mcidOf(k.id);
          if (m !== null) {
            const t = runText(p, m);
            stored.push(t);
            text.push(t);
          }
        }
      }
      el.stored = normalise(stored.join(' '));
      el.text = replaced(el) ? normalise(el.alt ?? '') : normalise(text.join(' '));
    }
    // Pass 3: the second projection (words in tree order) and the nearest heading.
    type Work = { node: StructNode; el: Element } | { ws: string[][]; unit: string };
    const kidsOf = new Map(order.map((o) => [o.el.id, o]));
    const walk: Work[] = [order[0]];
    while (walk.length) {
      const w = walk.pop()!;
      if ('ws' in w) {
        for (const run of w.ws) {
          seg++;
          for (const x of run) words.push({ text: x, page: p, unit: w.unit, seg });
        }
        continue;
      }
      const { node, el } = w;
      el.heading = heading;
      if (el.aria === 'heading' && el.text) heading = el.text;
      if (replaced(el)) {
        seg++;
        for (const x of wordsOf(el.alt ?? '')) words.push({ text: x, page: p, unit: el.unit, seg });
        continue;
      }
      const todo: Work[] = [];
      let kid = 0;
      for (const k of node.k) {
        if (k === null) continue;
        if (isElement(k)) todo.push(kidsOf.get(el.kids[kid++])!);
        else if (k.t === 'content') {
          const m = mcidOf(k.id);
          if (m !== null) todo.push({ ws: (runsAt.get(`${p}:${m}`) ?? []).map((r) => wordsOf(r.text)), unit: el.unit });
        }
      }
      for (let j = todo.length - 1; j >= 0; j--) walk.push(todo[j]);
    }
    // The first projection: the same grammar as the transcript, over the roles pdf.js gives.
    const nodes: Page = new Map();
    const root = `root${p}`;
    nodes.set(root, { p, i: root, r: 'RootWebArea', c: [order[0].el.id] });
    for (const { el } of order) {
      const rec: HeardRecord = { p, i: el.id, r: el.aria ?? 'generic', c: el.kids, n: el.role === 'Figure' ? (el.alt ?? '') : el.unit === el.id ? el.text : '' };
      if (el.aria === 'heading') rec.pr = { level: headingLevel(el.role) };
      nodes.set(el.id, rec);
    }
    const items = structureItems(nodes, root);
    structure.push({ page: p, items });
    lines.push(...items.map((it) => ({ page: p, text: renderItem(it) })));
  }
  return { lines: lines.map((l, k) => ({ n: k + 1, page: l.page, text: l.text })), structure, words, elements, byId, owned, holder, docLang };
}
