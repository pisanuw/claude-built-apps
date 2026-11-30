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
import { COMPARED_NOTE, diff, hunks, MAX_COMPARED, type Hunk } from './diff';
import { buildIntended, type Element, type Intended, type IntendedWord } from './intended';
import type { Payload, Run } from './payload';
import { pagesOf, renderItem, structureItems, textLines, type StructItem } from './transcript';
import { clip, firstWords, normalise, rtlKey, scriptOf, scriptsOfLanguage, tokens, wordKey, words, type Token } from './words';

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
  /** A reading difference that matches an entry of `quirks.json` (AC-55): listed apart and not counted. */
  quirk: boolean;
  /** The quirk entry it matches, when `quirk` is true. */
  quirkId?: string;
  /** `untagged-content` that is not heard: the text the file draws there, at most 60 characters (D-128). */
  drawn?: string;
  /** `reading-order` only: the two blocks, as heard (first words and page). */
  blocks?: { words: string; page: number }[];
}

export interface Findings {
  intended: Intended;
  /** Null for a PDF with no tags: there is no intended reading to compare (R4.1-4). */
  faults: Fault[] | null;
  /** Sentences about the comparison itself (a cut, a comparison that ran out of steps, no tags). */
  notes: string[];
  /** What this file's check could not cover, for milestone 5's "Not covered" panel (AC-44, AC-56). */
  notCovered: string[];
}

/**
 * The "Not covered" entry when text has no language in force (AC-44, CR-7):
 * the catalog's `/Lang` is not read on payloadVersion 1, so no script is
 * compared with a language the structure tree does not declare.
 */
export const NO_TREE_LANGUAGE = 'The script of the text is not compared with a language: the file declares no language in its structure tree.';

/** The note when there is nothing to compare. */
export const NO_TAGS_TO_COMPARE = 'This PDF has no tags, so there is no intended reading to compare with what is heard.';
/** The note when a text comparison ran out of steps (D-81). */
export const TOO_DIFFERENT = 'The heard text differs too much from the intended text to compare word by word; the rest is one difference.';
/** The note when a structure comparison ran out of steps (R4.1-7). */
export const STRUCTURE_TOO_DIFFERENT = 'The heard structure differs too much from the structure tree to compare element by element; the rest is one difference.';
/** The note when the first page alone has more than 5000 lines (AC-38, D-96). */
export const FIRST_PAGE_TOO_LONG = 'The first page with text has more than 5000 lines; its reading was not compared.';
/** The note when a page's heard text could not be matched to the file's strings within the budget (R4.1-5, D-83). */
export const alignNote = (page: number) => `On page ${page} the heard text could not be matched to the file's text strings, so heard text outside the structure tree may also be counted there as a reading difference.`;

/** Bounds of a file fault's heard-line look-up (R4.2-4): its candidates come from the text's first CANDIDATE_WORDS words, at most LINES_PER_WORD lines each, scored on at most SCORED_WORDS words. */
export const CANDIDATE_WORDS = 8;
export const LINES_PER_WORD = 64;
export const SCORED_WORDS = 64;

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
  // Linear in the two lists, however many faults share a key: the CI job runs this on the hub (AC-66, D-132).
  const left = new Map<string, { list: T[]; used: number }>();
  for (const f of baseline) {
    const same = left.get(f.key);
    if (same) same.list.push(f);
    else left.set(f.key, { list: [f], used: 0 });
  }
  const out = { new: [] as T[], fixed: [] as T[], unchanged: [] as T[] };
  for (const f of run) {
    const same = left.get(f.key);
    if (same && same.used < same.list.length) {
      same.used++;
      out.unchanged.push(f);
    } else out.new.push(f);
  }
  for (const rest of left.values()) for (let i = rest.used; i < rest.list.length; i++) out.fixed.push(rest.list[i]);
  return out;
}

// ---- The heard side ---------------------------------------------------------------

interface HeardWord {
  text: string;
  page: number;
  line: string;
  /** The heard line's index: its segment (D-116). */
  seg: number;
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

const isArtifact = (r: Run) => r.tag === 'Artifact' || r.tags.includes('Artifact');

/** The heard words of a list of text lines, with their page, line and segment. */
function heardWords(lines: { page: number; text: string }[]): HeardWord[] {
  return lines.flatMap((l, k) => words(l.text).map((w) => ({ text: w, page: l.page, line: l.text, seg: k })));
}

/** Characters of tokens' keys, spaces left out, each with its token's index: the alignment compares these (D-99). */
function charsOf(toks: Token[]): { chars: string[]; tok: number[] } {
  const chars: string[] = [];
  const tok: number[] = [];
  toks.forEach((t, k) => {
    for (const c of t.key) {
      // A span key's marker carries no text: it never pairs as a heard character (R4.3-2, fix 1).
      if (c === ' ' || c === '\u0001') continue;
      chars.push(c);
      tok.push(k);
    }
  });
  return { chars, tok };
}

/**
 * Cuts the compared lists at a page that all of them reach in full (AC-38, R4.1-1): the heard lines and
 * the intended blocks are different units, so a cut at 5000 entries each would land on different pages.
 * Returns the last page kept (Infinity when nothing is cut), or 0 when not even the first page fits.
 */
function lastWholePage(lists: readonly (readonly { page: number }[])[]): number {
  let last = Infinity;
  for (const l of lists) if (l.length > MAX_COMPARED) last = Math.min(last, l[MAX_COMPARED].page - 1);
  return last;
}

// ---- The whole check --------------------------------------------------------------

/** Finds every fault of a capture; src/core/quirks.ts then marks the reading differences that are viewer quirks. */
export function findFaults(payload: Pick<Payload, 'heard' | 'structTrees' | 'runs' | 'file' | 'tagged' | 'structCut'>): Findings {
  const intended = buildIntended(payload);
  const notes: string[] = [];
  const notCovered: string[] = [];
  if (!payload.tagged) return { intended, faults: null, notes, notCovered };
  const heard = heardSide(payload);
  const faults: Fault[] = [];

  // AC-38: the compared lists are cut at the last page that every one of them reaches within 5000 lines.
  const iBlocks = blocksOf(intended);
  const lists = { hs: shapesOf(heard.structure), is: shapesOf(intended.structure), hl: heard.lines, ib: iBlocks };
  const keepUpTo = lastWholePage([lists.hs, lists.is, lists.hl, lists.ib]);
  const upTo = <T extends { page: number }>(l: T[]) => (keepUpTo === Infinity ? l : l.filter((x) => x.page <= keepUpTo));
  // Nothing kept on any list (the first page with text is itself over the limit): say so, not "Compared…" (R4.2-3).
  const keptNothing = ([lists.hs, lists.is, lists.hl, lists.ib] as { page: number }[][]).every((l) => upTo(l).length === 0);
  if (keepUpTo !== Infinity) notes.push(keptNothing ? FIRST_PAGE_TOO_LONG : COMPARED_NOTE);
  const sh = { a: upTo(lists.hs), b: upTo(lists.is) };
  const tx = { a: upTo(lists.hl), b: upTo(lists.ib) };

  // ---- Heard text against the file's strings, page by page (D-83, D-99): first against the strings the structure
  // tree owns, then what is left against the other strings (artifacts, untagged text, ids the tree does not reach).
  // Heard words that only the second step pairs leave the comparison, so text outside the tree that is heard is not
  // also a reading difference (it is untagged-content, below). Compared in characters without spaces, so a word
  // split over several strings still pairs.
  // The alignment runs on every page that has heard text, past the cut too: the cut limits the reading comparison,
  // not untagged-content's "Heard" (R4.3-2); each page's diff has its own linear budget.
  const owned = intended.owned;
  const category = (r: Run): Category => (isArtifact(r) ? 'artifact' : r.mcid === null ? 'untagged' : owned.get(r.p)?.has(r.mcid) ? 'owned' : 'orphan');
  const hWords = heardWords(heard.lines);
  const keep = new Array<boolean>(hWords.length).fill(true);
  // Per run: its characters without spaces, and how many of them the second step paired with heard text (R4.3-2).
  const runPaired = new Array<number>(payload.runs.length).fill(0);
  // Pages whose alignment ran out of budget: there nothing is known about which runs are heard.
  const unaligned = new Set<number>();
  const hByPage = new Map<number, number[]>();
  hWords.forEach((w, i) => {
    const list = hByPage.get(w.page);
    if (list) list.push(i);
    else hByPage.set(w.page, [i]);
  });
  const rByPage = new Map<number, number[]>();
  payload.runs.forEach((r, ri) => {
    if (!hByPage.has(r.p)) return;
    const list = rByPage.get(r.p);
    if (list) list.push(ri);
    else rByPage.set(r.p, [ri]);
  });
  for (const [p, hIdx] of hByPage) {
    // Segments: a heard line on the heard side, a show-text string on the file's side (D-116, R4.3-4).
    const hT = tokens(hIdx.map((i) => hWords[i].text), hIdx.map((i) => hWords[i].seg));
    const h = charsOf(hT);
    const side = (want: (c: Category) => boolean) => {
      const ws: string[] = [];
      const run: number[] = [];
      for (const ri of rByPage.get(p) ?? []) {
        if (!want(category(payload.runs[ri]))) continue;
        for (const w of words(payload.runs[ri].text)) {
          ws.push(w);
          run.push(ri);
        }
      }
      const toks = tokens(ws, run);
      return { toks, chars: charsOf(toks), run };
    };
    const ownedSide = side((c) => c === 'owned');
    const first = diff(h.chars, ownedSide.chars.chars);
    const pairedFirst = new Array<boolean>(h.chars.length).fill(false);
    for (const [a] of first.pairs) pairedFirst[a] = true;
    const left: number[] = [];
    pairedFirst.forEach((done, k) => !done && left.push(k));
    const other = side((c) => c !== 'owned');
    const second = diff(left.map((k) => h.chars[k]), other.chars.chars);
    if (!first.exact || !second.exact) {
      unaligned.add(p);
      if (p <= keepUpTo) notes.push(alignNote(p));
    }
    const pairedSecond = new Array<boolean>(h.chars.length).fill(false);
    for (const [a, b] of second.pairs) {
      pairedSecond[left[a]] = true;
      // A token lies inside one run (its segment), so its first word's run is the run.
      runPaired[other.run[other.toks[other.chars.tok[b]].from]]++;
    }
    // A heard token leaves the comparison when every character of it was paired, and more of them in the second step
    // than in the first: a heard line outside the tree can lend a character or two to the first step where it meets
    // an owned line with the same first or last letters (R4.3-4, D-116).
    const total = new Array<number>(hT.length).fill(0);
    const byFirst = new Array<number>(hT.length).fill(0);
    const bySecond = new Array<number>(hT.length).fill(0);
    h.tok.forEach((t, k) => {
      total[t]++;
      if (pairedFirst[k]) byFirst[t]++;
      else if (pairedSecond[k]) bySecond[t]++;
    });
    hT.forEach((t, k) => {
      if (byFirst[k] + bySecond[k] === total[k] && bySecond[k] > byFirst[k]) for (let w = t.from; w <= t.to; w++) keep[hIdx[w]] = false;
    });
  }
  // A run is heard when at least half of its characters without spaces were paired in the second step (R4.3-2, D-118), or,
  // on a page whose alignment ran out of budget, it is not said to be unheard.
  const runHeard = (i: number): boolean => {
    const r = payload.runs[i];
    if (unaligned.has(r.p)) return true;
    const n = [...words(r.text).join('')].length;
    return n > 0 && 2 * runPaired[i] >= n;
  };

  // ---- untagged-content (AC-41): runs outside the structure tree that are not artifacts, from the file alone
  // (D-104: the capture now records an Artifact tag opened by BMC as well as by BDC, so D-83's heard condition is gone).
  let group: { runs: number[]; page: number } | null = null;
  const flush = () => {
    if (!group) return;
    const text = normalise(group.runs.map((i) => payload.runs[i].text).join(' '));
    // "Heard" is the text of the runs that are heard; pdf.js may leave a run out (D-104, D-118).
    const heardText = normalise(group.runs.filter(runHeard).map((i) => payload.runs[i].text).join(' '));
    // Text that is not heard is named by what the file draws, so the fault carries its text (acceptance/m5.md, note 1).
    if (text) faults.push(fault('untagged-content', 'none', text, group.page, heardText, '', heardText ? {} : { drawn: clip(text) }));
    group = null;
  };
  payload.runs.forEach((r, i) => {
    const cat = category(r);
    const counts = cat === 'untagged' || (cat === 'orphan' && !payload.structCut);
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
  // A text's heard line is the heard line of its page that holds the most of its words, each word by its own key (a
  // right-to-left word in either order), ties going to the first line (R4.2-4, D-117). Bounded: the candidates are the
  // first LINES_PER_WORD lines of the page that hold one of the text's first CANDIDATE_WORDS words, each scored on at
  // most SCORED_WORDS of its words.
  const lineKeys = heard.lines.map((l) => new Set(words(l.text).map(wordKey)));
  const linesWith = new Map<string, number[]>();
  heard.lines.forEach((l, k) => {
    for (const key of lineKeys[k]) {
      const id = `${l.page}\u0002${key}`;
      const list = linesWith.get(id);
      if (!list) linesWith.set(id, [k]);
      else if (list.length < LINES_PER_WORD) list.push(k);
    }
  });
  const heardLineFor = (page: number, text: string): string => {
    const keys = [...new Set(words(text).map(wordKey))].slice(0, SCORED_WORDS);
    const cands = new Set<number>();
    for (const key of keys.slice(0, CANDIDATE_WORDS)) for (const k of linesWith.get(`${page}\u0002${key}`) ?? []) cands.add(k);
    let best = -1;
    let most = 0;
    for (const k of [...cands].sort((x, y) => x - y)) {
      let n = 0;
      for (const key of keys) if (lineKeys[k].has(key)) n++;
      if (n > most) {
        most = n;
        best = k;
      }
    }
    return best < 0 ? '' : heard.lines[best].text;
  };
  const ownText = (el: Element) => el.text || captionOf(intended, el) || el.heading || '';
  const replacedAbove = (el: Element): boolean => {
    for (let p = el.parent; p; p = intended.byId.get(p)?.parent ?? null) {
      const a = intended.byId.get(p)!;
      if (a.alt !== null && a.role !== 'Figure') return true;
    }
    return false;
  };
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
    // language (AC-44): the text's script against the language in force, the structure tree's lang (D-85). With none
    // in force nothing is compared, and "Not covered" says so (CR-7, D-120): the catalog's /Lang is not read.
    const direct = normalise(replaced ? (el.alt ?? '') : runsOf(el).map((r) => r.text).join(' '));
    if (direct) {
      const script = scriptOf(direct);
      if (script && !el.langInForce && !notCovered.includes(NO_TREE_LANGUAGE)) notCovered.push(NO_TREE_LANGUAGE);
      const expected = el.langInForce ? scriptsOfLanguage(el.langInForce) : null;
      if (script && expected && !expected.includes(script)) {
        faults.push(fault('language', el.role, ownText(el), el.page, heardLineFor(el.page, direct), direct));
      }
    }
  }

  // ---- Reading differences, page by page: both trees are read page by page, and each page's diff has its own
  // linear budget, so many small differences on a long file do not exhaust one budget (D-81).
  const shH = byPage(sh.a);
  const shI = byPage(sh.b);
  const hKept = byPage(hWords.filter((w, i) => keep[i] && w.page <= keepUpTo));
  const iWords = byPage(tx.b.flatMap((b) => b.words));
  const pages = [...new Set([...shH.keys(), ...shI.keys(), ...hKept.keys(), ...iWords.keys()])].sort((x, y) => x - y);
  for (const p of pages) {
    // The structure.
    const a = shH.get(p) ?? [];
    const b = shI.get(p) ?? [];
    const shapeDiff = diff(a.map((s) => s.key), b.map((s) => s.key));
    if (!shapeDiff.exact) notes.push(STRUCTURE_TOO_DIFFERENT);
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
  return { intended, faults: sorted.map((x) => x.f), notes: [...new Set(notes)], notCovered };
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
function blocksOf(intended: Intended): { page: number; unit: string; words: IntendedWord[] }[] {
  const out: { page: number; unit: string; words: IntendedWord[] }[] = [];
  for (const w of intended.words) {
    const last = out[out.length - 1];
    if (last && last.unit === w.unit && last.page === w.page) last.words.push(w);
    else out.push({ page: w.page, unit: w.unit, words: [w] });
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
  // Presentation forms (often stored for Arabic) read as their base letters, and points and other marks
  // (Hebrew niqqud, Arabic harakat) are dropped, so that they neither hide a word nor split it (R4.1-6).
  const letters = text.normalize('NFKC').replace(/\p{Mn}/gu, '');
  for (const w of letters.match(/[א-ת]{2,}|[ؠ-ي]{2,}/gu) ?? []) {
    const first = w[0];
    const last = w[w.length - 1];
    if (/[ךםןףץ]/u.test(first)) visual++;
    if (/[ךםןףץ]/u.test(last)) logical++;
    if (/[כמנפצ]/u.test(last)) visual++;
    if (/[ةى]/u.test(first)) visual++;
    if (/[ةى]/u.test(last)) logical++;
    if (w.length >= 3 && w.startsWith('ال')) logical++;
  }
  return visual > logical;
}

/**
 * The heard text against the intended text, one page at a time (every word
 * here is on `page`). A block of the intended text that is heard elsewhere,
 * word for word, is one `reading-order` fault naming the first words of the
 * two blocks and their pages (AC-39). Every other changed block is compared
 * again in characters without spaces, and only the words whose characters
 * differ make a `heard-differs` fault: a change only in spacing is none, and a
 * page whose strings split words (a glyph per string) still shows only what
 * differs (D-81, D-99).
 */
export function textDifferences(heard: HeardWord[], intended: IntendedWord[], notes: string[], page: number): Fault[] {
  const hT = tokens(heard.map((w) => w.text), heard.map((w) => w.seg));
  const iT = tokens(intended.map((w) => w.text), intended.map((w) => w.seg));
  const d = diff(hT.map((t) => t.key), iT.map((t) => t.key));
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
  const differs = (hs: Token[], is: Token[]) => {
    if (hs.some(isSpan) || is.some(isSpan)) {
      const r = spanDifference(hs, is);
      if (r) out.push(fault('heard-differs', 'text', r.intended || r.heard, page, r.heard, r.intended));
      return;
    }
    for (const r of refine(hs, is, notes)) out.push(fault('heard-differs', 'text', text(r.is) || text(r.hs), page, text(r.hs), text(r.is)));
  };
  all.forEach((h, i) => {
    const move = moves.get(i);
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
      if (hs.length) differs(hs, []);
      return;
    }
    if (insOf.has(i)) {
      if (is.length) differs([], is);
      return;
    }
    differs(hs, is);
  });
  return out;
}

const isSpan = (t: Token) => t.key.startsWith('\u0001');

/** Groups of digits and Latin letters in a list of words, spaces left out, as a sorted list: what bidi keeps in order. */
const ltrGroups = (ws: string[]) => (ws.join('').match(/[\p{N}\p{Script=Latin}]+/gu) ?? []).sort().join('\u0002');
const sortedChars = (ws: string[]) => [...ws.join('')].sort().join('');
/** A side drawn one glyph per string (D-100): more than one word, each a single character. */
const glyphSplit = (ws: string[]) => ws.length > 1 && ws.every((w) => [...w].length === 1);

/** What is left of `a` after taking out, once each, the items of `b` (by `key`), in `a`'s order. */
function minus(a: string[], b: string[], key: (x: string) => string): string[] {
  const left = new Map<string, number>();
  for (const x of b) left.set(key(x), (left.get(key(x)) ?? 0) + 1);
  const out: string[] = [];
  for (const x of a) {
    const n = left.get(key(x)) ?? 0;
    if (n > 0) left.set(key(x), n - 1);
    else out.push(x);
  }
  return out;
}

/**
 * A changed block that holds a right-to-left span (D-116): the two sides may
 * cut a line differently (a text-layer line against several show-text
 * strings, a string cut inside a word, one glyph per string), so the block is
 * compared as a multiset of words, each by its own key (`rtlKey` for a
 * right-to-left word). What is left on the two sides, when it holds the same
 * characters, is:
 * - no difference when the leftover words that hold a digit or a Latin letter
 *   differ in number on the two sides (a side drawn or heard one glyph per
 *   string lands here, or in the word count of rearranged()): there is no word
 *   edge to tell a group pdf.js moved from digits exchanged (R4.1-2, fix 1;
 *   narrowed by R4.F2-1, D-126; R5.1-8, D-128);
 * - a difference when the groups of digits and Latin letters differ ("15"
 *   heard as "51");
 * - otherwise, when the leftover words pair one to one with the same letters
 *   (the same cut), a difference for each pair whose right-to-left letters are
 *   in another order and whose digit and Latin groups are the same in neither
 *   order ("שולם" heard for "שלום", R4.F-1, D-126), and no difference when
 *   they do not pair (a different cut).
 * When the characters differ, the difference is the heard words the file does
 * not hold and the file's words not heard; when a side is drawn one glyph per
 * string, each side names what is not paired in it: a whole word when none of
 * its letters is paired, else its unpaired letters, in stored order (R4.3-3,
 * D-119; R4.F-2, D-126). So a lost word is named alone, and "15" heard as "51"
 * is a difference where the sides are whole words cut alike (D-116's limit).
 */
function spanDifference(hs: Token[], is: Token[]): { heard: string; intended: string } | null {
  const ws = (toks: Token[]) => toks.flatMap((t) => t.text.split(' '));
  const hw = ws(hs);
  const iw = ws(is);
  const extra = minus(hw, iw, wordKey);
  const missing = minus(iw, hw, wordKey);
  if (!extra.length && !missing.length) return null;
  const glyphs = glyphSplit(hw) || glyphSplit(iw);
  if (sortedChars(extra) === sortedChars(missing)) {
    // The leftover words that hold a digit or a Latin letter differ in number: no word edge to compare groups by. A side
    // drawn one glyph per string always lands here or in rearranged()'s count, so it needs no clause of its own (R5.1-8, D-128).
    if (ltrWords(extra) !== ltrWords(missing)) return null;
    if (ltrGroups(extra) === ltrGroups(missing)) return rearranged(extra, missing);
  } else if (glyphs) {
    return { heard: unpaired(extra, [...missing.join('')]).join(' '), intended: unpaired(missing, [...extra.join('')]).join(' ') };
  }
  return { heard: extra.join(' '), intended: missing.join(' ') };
}

/** The number of words that hold a digit or a Latin letter: the words whose groups pdf.js's bidi step can move (R4.F2-1). */
const ltrWords = (ws: string[]) => ws.filter((w) => /[\p{N}\p{Script=Latin}]/u.test(w)).length;
/** A word's letters in sorted order: two words cut alike hold the same. */
const lettersOf = (w: string) => [...w].sort().join('');
/** A word by its right-to-left letters in either order and its digit and Latin groups: "ב-2024" and "2024-ב" are one word (R4.F-1). */
const pairKey = (w: string) => `${rtlKey((w.match(/[^\p{N}\p{Script=Latin}\s\p{P}]/gu) ?? []).join(''))}\u0002${ltrGroups([w])}`;

/**
 * Leftovers with the same characters and the same digit and Latin groups
 * (R4.F-1): when each heard word has a file word with the same letters, the
 * cut is the same, and a pair whose letters are in another order is a
 * difference; when the words do not pair so, the cut differs and nothing is
 * said.
 */
function rearranged(extra: string[], missing: string[]): { heard: string; intended: string } | null {
  if (extra.length !== missing.length || minus(extra, missing, lettersOf).length) return null;
  const heard = minus(extra, missing, pairKey);
  const intended = minus(missing, extra, pairKey);
  return heard.length || intended.length ? { heard: heard.join(' '), intended: intended.join(' ') } : null;
}

/**
 * What of one side's leftover words is not paired with the other side's
 * characters (R4.F-2): the characters are paired by a longest common
 * subsequence with the other side read either way (a visual-order side runs
 * backwards), so a lost word's own letters stay together and none is borrowed
 * from another word; a word none of whose letters is paired is named whole,
 * otherwise its unpaired letters are, in stored order.
 */
function unpaired(words: string[], other: string[]): string[] {
  const mine = words.flatMap((w) => [...w]);
  const used = new Set<number>();
  // Digits and Latin letters keep their order in a visual-order line, so they pair as a multiset; only the right-to-left
  // letters pair by a longest common subsequence, read either way (R4.F-2 reopened, D-128).
  const ltr = (c: string) => /[\p{N}\p{Script=Latin}]/u.test(c);
  const left = new Map<string, number>();
  for (const c of other) if (ltr(c)) left.set(c, (left.get(c) ?? 0) + 1);
  mine.forEach((c, k) => {
    if (ltr(c) && (left.get(c) ?? 0) > 0) {
      left.set(c, left.get(c)! - 1);
      used.add(k);
    }
  });
  const idx = mine.map((c, k) => [c, k] as const).filter(([c]) => !ltr(c));
  const mc = idx.map(([c]) => c);
  const oc = other.filter((c) => !ltr(c));
  const a = diff(mc, oc);
  const b = diff(mc, [...oc].reverse());
  for (const [k] of (b.pairs.length > a.pairs.length ? b : a).pairs) used.add(idx[k][1]);
  const out: string[] = [];
  let k = 0;
  for (const w of words) {
    const cs = [...w];
    const left = cs.filter((_, j) => !used.has(k + j));
    k += cs.length;
    if (left.length === cs.length) out.push(w);
    else out.push(...left);
  }
  return out;
}

/**
 * The parts of a changed block whose characters differ, each widened to whole
 * tokens on both sides. When even this comparison runs out of steps, the
 * block is one difference and the result says so.
 */
function refine(hs: Token[], is: Token[], notes: string[]): { hs: Token[]; is: Token[] }[] {
  if (!hs.length || !is.length) return [{ hs, is }];
  const a = charsOf(hs);
  const b = charsOf(is);
  const d = diff(a.chars, b.chars);
  if (!d.exact) {
    notes.push(TOO_DIFFERENT);
    return [{ hs, is }];
  }
  // A side's token range for a character range; an empty range inside a token takes that token.
  const range = (from: number, to: number, tok: number[], n: number): [number, number] => {
    if (to > from) return [tok[from], tok[to - 1] + 1];
    if (from > 0 && from < tok.length && tok[from - 1] === tok[from]) return [tok[from], tok[from] + 1];
    const at = from < tok.length ? tok[from] : n;
    return [at, at];
  };
  const parts: { h: [number, number]; i: [number, number] }[] = [];
  for (const c of hunks(d.pairs, a.chars.length, b.chars.length)) {
    const part = { h: range(c.aFrom, c.aTo, a.tok, hs.length), i: range(c.bFrom, c.bTo, b.tok, is.length) };
    const last = parts[parts.length - 1];
    if (last && (last.h[1] > part.h[0] || last.i[1] > part.i[0])) {
      last.h[1] = Math.max(last.h[1], part.h[1]);
      last.i[1] = Math.max(last.i[1], part.i[1]);
    } else parts.push(part);
  }
  return parts.map((x) => ({ hs: hs.slice(x.h[0], x.h[1]), is: is.slice(x.i[0], x.i[1]) })).filter((x) => x.hs.length || x.is.length);
}

/** A hunk whose two sides are the same text once spaces are taken out (words split or joined differently). */
function spacingOnly(h: Hunk, a: Token[], b: Token[]): boolean {
  const join = (toks: Token[]) => toks.map((t) => (t.key.startsWith('\u0001') ? t.key : t.text)).join('');
  return h.aTo > h.aFrom && h.bTo > h.bFrom && join(a.slice(h.aFrom, h.aTo)) === join(b.slice(h.bFrom, h.bTo));
}

