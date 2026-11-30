/**
 * Viewer quirks (AC-55): what the pinned viewer pair does to a correct file,
 * set apart from the file's own faults. `src/core/data/quirks.json` holds the
 * entries for the pinned pair; it is generated from the control fixtures of
 * SPEC section 4 (`npm run samples`, and the image test checks it), never
 * written by hand: an entry is listed only when its control shows it on this
 * pair (DECISIONS.md D-121).
 *
 * Two kinds of entry:
 * - `difference`: a reading difference (`reading-order` or `heard-differs`)
 *   of a specific pattern. A user file's reading difference that matches it
 *   is marked `quirk` and left out of the counts, the verdict and the CI rule.
 *   A file fault is never a quirk. An entry is a pattern, never a class.
 * - `heard`: something every file shows on this pair that the diff never
 *   counts (CR-4): "No tag is heard with its text" and "A link is heard by its
 *   URL". It matches no fault; it is listed once with the number of elements
 *   and the first page, each within its own boundary.
 *
 * Pure: no DOM.
 */
import data from './data/quirks.json';
import { textDifferences, type Fault, type Findings } from './faults';
import type { Element, Intended } from './intended';
import type { HeardRecord, Payload, StructNode } from './payload';
import { clip, firstWords, normalise, words } from './words';

export type QuirkId = 'actualtext-not-applied' | 'rowspan-ignored' | 'order-by-position' | 'no-tag-text' | 'link-url';

export interface QuirkEntry {
  id: QuirkId;
  kind: 'difference' | 'heard';
  title: string;
  /** For a `difference` entry: the reading difference's class and the role in its key. */
  class?: 'heard-differs' | 'reading-order';
  role?: string;
  /** The pattern in words: exactly what the entry covers. */
  pattern: string;
  /** The control fixture that shows it on the pinned pair. */
  control: string;
}

export interface QuirksFile {
  viewer: { pdfjs: string; chromium: string };
  /** How the file was made: the controls run, and the entries each showed on this pair. */
  controls: { name: string; found: QuirkId[] }[];
  entries: QuirkEntry[];
}

/** A quirk as a result lists it: once, with how many places it covers and the first page. */
export interface QuirkListing {
  id: QuirkId;
  title: string;
  pattern: string;
  count: number;
  page: number;
  /** What one place is: "element", "link" or "difference". */
  unit: 'element' | 'link' | 'difference';
}

/** The words above the list (AC-55). */
export const QUIRKS_HEADING = 'Viewer quirks (not counted against your file)';

/** Every pattern this engine knows, with its control. quirks.json takes those the controls show. */
export const CANDIDATES: readonly QuirkEntry[] = [
  {
    id: 'actualtext-not-applied',
    kind: 'difference',
    title: 'ActualText is not applied',
    class: 'heard-differs',
    role: 'text',
    pattern: 'An element that is not a figure has ActualText, and the viewer gives its stored text in place of the ActualText: the heard and intended words are the element\'s stored text and its ActualText, whole or where the two differ.',
    control: 'control-actualtext',
  },
  {
    id: 'rowspan-ignored',
    kind: 'difference',
    title: 'A cell\'s RowSpan or ColSpan is ignored',
    class: 'heard-differs',
    role: 'table',
    pattern: 'A table with a cell that spans rows or columns is heard with another number of rows or columns than the structure tree gives it.',
    control: 'control-rowspan',
  },
  {
    id: 'order-by-position',
    kind: 'difference',
    title: 'Text heard in another order than the file draws and tags it',
    class: 'reading-order',
    role: 'text',
    pattern: 'Two blocks are heard in another order, while the file both draws them and tags them in the intended order.',
    control: 'control-order',
  },
  {
    id: 'no-tag-text',
    kind: 'heard',
    title: 'No tag is heard with its text',
    pattern: 'A heard element of the structure layer that pdf.js linked to its text (aria-owns) and that is heard with no name: it is announced first, and its words follow as plain text.',
    control: 'basic',
  },
  {
    id: 'link-url',
    kind: 'heard',
    title: 'A link is heard by its URL',
    pattern: 'A link named by the URI of its link annotation, where the structure element the link comes from owns that annotation, and that element\'s own text is something else.',
    control: 'roles',
  },
];

export const QUIRKS = data as QuirksFile;

const isContentId = (id: string) => /_mc\d+$/.test(id);
const mcidOf = (id: string): number | null => {
  const m = /_mc(\d+)$/.exec(id);
  return m ? Number(m[1]) : null;
};

/** Roles the transcript announces as an element of its own: an `owns` below one of them belongs to it. */
const ANNOUNCED = new Set(['heading', 'paragraph', 'listitem', 'cell', 'columnheader', 'rowheader', 'link', 'caption', 'blockquote', 'note', 'figure', 'article']);

/** Per page, each heard record's parent. */
function parents(heard: HeardRecord[]): Map<string, HeardRecord> {
  const byKey = new Map<string, HeardRecord>();
  for (const h of heard) byKey.set(`${h.p}:${h.i}`, h);
  const up = new Map<string, HeardRecord>();
  for (const h of heard) for (const c of h.c) if (!up.has(`${h.p}:${c}`)) up.set(`${h.p}:${c}`, h);
  return up;
}

/**
 * "No tag is heard with its text" (CR-4): the elements of the structure layer
 * that pdf.js linked to text (an `owns` holding a content id) and that are
 * heard with no name. pdf.js puts `owns` on the element itself (a heading, a
 * paragraph, a cell) or on a child span of it (a list item, a link, a cell
 * with several content children; acceptance/m2.md), so each such span counts
 * for the announced element above it, once: the count is of elements a reader
 * would recognise. A figure is named by its alt text, and a figure with none
 * is the file's `missing-alt`, never this quirk. An element with no `owns` is
 * not covered.
 */
export function tagsWithoutText(heard: HeardRecord[]): { count: number; page: number } {
  const up = parents(heard);
  const counted = new Set<string>();
  let page = Infinity;
  for (const h of heard) {
    if (!h.owns?.some(isContentId) || normalise(h.n ?? '')) continue;
    let el: HeardRecord = h;
    for (let cur: HeardRecord | undefined = h, steps = 0; cur && steps < 64; cur = up.get(`${cur.p}:${cur.i}`), steps++) {
      if (cur.r && ANNOUNCED.has(cur.r)) {
        el = cur;
        break;
      }
    }
    if (el.r === 'figure' || normalise(el.n ?? '')) continue;
    const key = `${el.p}:${el.i}`;
    if (counted.has(key)) continue;
    counted.add(key);
    page = Math.min(page, el.p);
  }
  return { count: counted.size, page: counted.size ? page : 0 };
}

/**
 * "A link is heard by its URL" (D-19, AC-55), within its own boundary: a heard
 * `link` counts only when (a) its name is the URI the capture recorded on it
 * (`pr.url`, the link annotation's), (b) its parent is the heard element that
 * carries `owns` for an annotation id, and the structure tree holds that
 * annotation (an `OBJR`) under a structure element, and (c) that element's
 * own text, from its content in the structure tree, differs from the name.
 * Any other link is compared as any heard element is.
 */
export function linksByUrl(payload: Pick<Payload, 'heard' | 'structTrees' | 'runs'>): { count: number; page: number } {
  // Per page: each annotation id the structure tree holds, with the text of the element that holds it.
  const runText = new Map<string, string[]>();
  for (const r of payload.runs) {
    if (r.mcid === null) continue;
    const k = `${r.p}:${r.mcid}`;
    const list = runText.get(k);
    if (list) list.push(r.text);
    else runText.set(k, [r.text]);
  }
  const annots = new Map<string, string>();
  for (const sp of payload.structTrees) {
    if (!sp.tree) continue;
    // Each element's own text: the content below it, in order (the stack is popped in document order).
    type Item = { n: StructNode | { t: string; id: string }; chain: StructNode[] };
    const stack: Item[] = [{ n: sp.tree, chain: [] }];
    const texts = new Map<StructNode, string[]>();
    const holders: [string, StructNode][] = [];
    while (stack.length) {
      const { n, chain } = stack.pop()!;
      if ((n as { t?: string }).t !== undefined) {
        const ref = n as { t: string; id: string };
        const holder = chain[chain.length - 1];
        if (ref.t === 'annotation' && holder) holders.push([ref.id, holder]);
        const mc = ref.t === 'content' ? mcidOf(ref.id) : null;
        const got = mc !== null ? runText.get(`${sp.p}:${mc}`) : undefined;
        // Only the elements that hold an annotation need their text; the chain is at most pdf.js's 40 levels deep.
        if (got) for (const el of chain) texts.get(el)?.push(...got);
        continue;
      }
      const el = n as StructNode;
      // An element that holds an annotation collects its text from here on (an OBJR comes after or before its text).
      if (el.k.some((k) => (k as { t?: string } | null)?.t === 'annotation')) texts.set(el, []);
      const inner = [...chain, el];
      for (let k = el.k.length - 1; k >= 0; k--) {
        const kid = el.k[k];
        if (kid) stack.push({ n: kid, chain: inner });
      }
    }
    for (const [id, el] of holders) annots.set(`${sp.p}:${id}`, normalise((texts.get(el) ?? []).join(' ')));
  }
  const up = parents(payload.heard);
  let count = 0;
  let page = Infinity;
  for (const h of payload.heard) {
    if (h.r !== 'link') continue;
    const name = normalise(h.n ?? '');
    if (!name || normalise(h.pr?.url ?? '') !== name) continue;
    const parent = up.get(`${h.p}:${h.i}`);
    const own = parent?.owns?.find((id) => annots.has(`${h.p}:${id}`));
    if (!own) continue;
    if (annots.get(`${h.p}:${own}`) === name) continue;
    count++;
    page = Math.min(page, h.p);
  }
  return { count, page: count ? page : 0 };
}

/** What a difference entry's matcher needs about the file. */
interface Context {
  intended: Intended;
  /** Per page, the file's own text in content order (strings the tree owns), whitespace collapsed. */
  drawn: Map<number, string>;
  /**
   * The elements that are not figures and whose ActualText replaces other text, by page and texts; and the pages
   * with a spanning table. Built once, and each ActualText element is keyed over its own text only when no
   * ancestor has an ActualText (R5.3-1, D-131), so building and matching stay linear in the page's text.
   */
  replaced?: Set<string>;
  spanning?: Set<number>;
  /** How many elements were keyed (tests: nested ActualText keys only the outermost, R5.3-1). */
  keyed?: number;
}

function spans(intended: Intended, table: Element): boolean {
  const stack = [...table.kids];
  while (stack.length) {
    const el = intended.byId.get(stack.pop()!);
    if (!el) continue;
    if ((Number(el.rowSpan) || 1) > 1 || (Number(el.colSpan) || 1) > 1) return true;
    stack.push(...el.kids);
  }
  return false;
}

/** An ActualText element by its page, its stored text and its ActualText, as a fault clips them. */
const replacedKey = (page: number, heard: string, intended: string) => `${page}\u0002${heard}\u0002${intended}`;

function indexOf(ctx: Context): Required<Context> {
  if (!ctx.replaced || !ctx.spanning) {
    const replaced = new Set<string>();
    const spanning = new Set<number>();
    // An element inside another element's ActualText is never read on its own: only the outermost is keyed (linear in the page's text).
    const covered = new Set<string>();
    let keyed = 0;
    for (const el of ctx.intended.elements) {
      const inside = el.parent !== null && covered.has(el.parent);
      if (inside || (el.role !== 'Figure' && el.alt !== null)) covered.add(el.id);
      if (!inside && el.role !== 'Figure' && el.alt !== null && normalise(el.alt) !== normalise(el.stored)) {
        // The whole element, and each difference the engine itself finds between its stored words and its ActualText,
        // so "Dr. Smith" for "Doctor Smith" matches as "Dr." / "Doctor" (R5.2-1, D-130).
        replaced.add(replacedKey(el.page, clip(normalise(el.stored)), clip(normalise(el.alt))));
        const hw = words(el.stored).map((text) => ({ text, page: el.page, line: el.stored, seg: 0 }));
        const iw = words(el.alt).map((text) => ({ text, page: el.page, unit: '', seg: 0 }));
        // A piece with an empty side ("" / "for" from "e.g." for "for example") is not keyed: it would set apart every
        // lost "for" on the page, and CI passes a build on a quirk (R5.3-4, D-131). Such an element's other pieces still are.
        for (const f of textDifferences(hw, iw, [], el.page)) if (f.class === 'heard-differs' && f.heard && f.intended) replaced.add(replacedKey(el.page, f.heard, f.intended));
        keyed++;
      }
      if (el.role === 'Table' && !spanning.has(el.page) && spans(ctx.intended, el)) spanning.add(el.page);
    }
    ctx.replaced = replaced;
    ctx.spanning = spanning;
    ctx.keyed = keyed;
  }
  return ctx as Required<Context>;
}

/** Whether a reading difference has an entry's pattern. A file fault never has. */
export function matches(id: QuirkId, f: Fault, ctx: Context): boolean {
  if (f.kind !== 'reading') return false;
  switch (id) {
    case 'actualtext-not-applied':
      // The difference is the element's own: its whole texts, or one of their differences, on its page (R5.1-3, D-128; R5.2-1, D-130).
      return f.key.startsWith('heard-differs|text|') && indexOf(ctx).replaced.has(replacedKey(f.page, f.heard, f.intended));
    case 'rowspan-ignored':
      return (
        f.key.startsWith('heard-differs|table|') &&
        f.heard.startsWith('table') &&
        f.intended.startsWith('table') &&
        indexOf(ctx).spanning.has(f.page)
      );
    case 'order-by-position': {
      if (f.class !== 'reading-order' || f.blocks?.length !== 2) return false;
      const [heardFirst, heardSecond] = f.blocks;
      const drawn = ctx.drawn.get(heardFirst.page) ?? '';
      const a = drawn.indexOf(normalise(heardFirst.words));
      const b = drawn.indexOf(normalise(heardSecond.words));
      // The file draws the block heard second before the one heard first: it is in the intended order, the viewer moved it.
      return a >= 0 && b >= 0 && b < a;
    }
    default:
      return false;
  }
}

function contextOf(payload: Pick<Payload, 'runs'>, intended: Intended): Context {
  const drawn = new Map<number, string[]>();
  for (const r of payload.runs) {
    if (r.mcid === null || !intended.owned.get(r.p)?.has(r.mcid)) continue;
    const list = drawn.get(r.p);
    if (list) list.push(r.text);
    else drawn.set(r.p, [r.text]);
  }
  return { intended, drawn: new Map([...drawn].map(([p, l]) => [p, normalise(l.join(' '))])) };
}

export interface QuirkResult {
  /** The faults, each reading difference that matches an entry marked `quirk`. Null for a PDF with no tags. */
  faults: Fault[] | null;
  quirks: QuirkListing[];
  /** Set when the result was read by another viewer pair than the entries were made for: then none is applied (R5.1-4). */
  note: string | null;
}

/** The note when a result's viewer pair is not the one quirks.json was generated for (R5.1-4, D-128). */
export const quirksNotApplied = (read: { pdfjs: string; chromium: string }, made: { pdfjs: string; chromium: string }) =>
  `Viewer quirks are not applied: this result was read by pdf.js ${read.pdfjs} in Chromium ${read.chromium}, and the quirks list is for pdf.js ${made.pdfjs} in Chromium ${made.chromium}.`;

/** Marks the reading differences that match an entry, and lists each entry that applies to this file. */
export function applyQuirks(
  payload: Pick<Payload, 'heard' | 'structTrees' | 'runs' | 'tagged' | 'viewer'>,
  findings: Findings,
  entries: readonly QuirkEntry[] = QUIRKS.entries,
  madeFor: { pdfjs: string; chromium: string } = QUIRKS.viewer,
): QuirkResult {
  const quirks: QuirkListing[] = [];
  let faults = findings.faults;
  // The entries are the pinned pair's (AC-55): another pair's result gets none of them, and says so.
  if (payload.viewer.pdfjs !== madeFor.pdfjs || payload.viewer.chromium !== madeFor.chromium) return { faults, quirks, note: quirksNotApplied(payload.viewer, madeFor) };
  if (faults) {
    const ctx = contextOf(payload, findings.intended);
    const diffs = entries.filter((e) => e.kind === 'difference');
    const hits = new Map<QuirkId, Fault[]>();
    faults = faults.map((f) => {
      const e = diffs.find((d) => d.class === f.class && matches(d.id, f, ctx));
      if (!e) return f;
      const list = hits.get(e.id);
      if (list) list.push(f);
      else hits.set(e.id, [f]);
      return { ...f, quirk: true, quirkId: e.id };
    });
    for (const e of diffs) {
      const list = hits.get(e.id);
      if (list?.length) quirks.push({ id: e.id, title: e.title, pattern: e.pattern, count: list.length, page: list.reduce((m, f) => Math.min(m, f.page), Infinity), unit: 'difference' });
    }
  }
  if (payload.tagged) {
    for (const e of entries) {
      if (e.kind !== 'heard') continue;
      const r = e.id === 'no-tag-text' ? tagsWithoutText(payload.heard) : e.id === 'link-url' ? linksByUrl(payload) : { count: 0, page: 0 };
      if (r.count) quirks.push({ id: e.id, title: e.title, pattern: e.pattern, count: r.count, page: r.page, unit: e.id === 'link-url' ? 'link' : 'element' });
    }
  }
  return { faults, quirks, note: null };
}

/** "17 elements, first on page 1" (AC-55: the number and the first page). */
export function quirkCount(q: Pick<QuirkListing, 'count' | 'page' | 'unit'>): string {
  const what = q.unit === 'link' ? (q.count === 1 ? 'link' : 'links') : q.unit === 'element' ? (q.count === 1 ? 'element' : 'elements') : q.count === 1 ? 'place' : 'places';
  return `${q.count} ${what}, first on page ${q.page}`;
}

/** The first words a quirk's listing may name (not used for matching). */
export const quirkWords = (s: string) => firstWords(s, 6);

/**
 * quirks.json for the pinned pair, from the controls' captures (`npm run
 * samples` writes it; the image test compares it). Each candidate is tried on
 * its own control with every candidate as an entry; it is kept when its control
 * shows it. A control that shows nothing keeps the entry out.
 */
export function generateQuirks(viewer: { pdfjs: string; chromium: string }, controls: ReadonlyMap<string, { payload: Payload; findings: Findings }>): QuirksFile {
  const names = [...new Set(CANDIDATES.map((c) => c.control))];
  const out: QuirksFile = { viewer: { pdfjs: viewer.pdfjs, chromium: viewer.chromium }, controls: [], entries: [] };
  for (const name of names) {
    const c = controls.get(name);
    if (!c) throw new Error(`quirks: the control ${name} was not captured`);
    if (c.payload.viewer.pdfjs !== viewer.pdfjs || c.payload.viewer.chromium !== viewer.chromium) throw new Error(`quirks: the control ${name} was read by ${c.payload.viewer.pdfjs} in ${c.payload.viewer.chromium}, not the pair it is generated for`);
    const found = applyQuirks(c.payload, c.findings, CANDIDATES, viewer).quirks.map((q) => q.id).filter((id) => CANDIDATES.find((x) => x.id === id)!.control === name);
    out.controls.push({ name, found });
  }
  for (const cand of CANDIDATES) if (out.controls.some((c) => c.name === cand.control && c.found.includes(cand.id))) out.entries.push({ ...cand });
  return out;
}
