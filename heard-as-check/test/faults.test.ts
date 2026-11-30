/**
 * Milestone 4: the intended reading, the bounded diff and the eight fault
 * classes (AC-37 to AC-48, AC-50), on the committed captures of the pinned
 * viewer pair (test/captures/, DECISIONS.md D-61) and on committed tree pairs
 * derived from basic.json (test/cases/).
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import classes from '../src/core/data/fault-classes.json';
import quirks from '../src/core/data/quirks.json';
import { COMPARED_NOTE, diff, hunks, STEP_FACTOR } from '../src/core/diff';
import { CLASS_ORDER, compareFaults, FAULT_CLASSES, faultKey, findFaults, FIRST_PAGE_TOO_LONG, alignNote, MARKED_CONTENT_READ, NO_TAGS_TO_COMPARE, NO_TREE_LANGUAGE, storedVisually, STRUCTURE_TOO_DIFFERENT, tableProblem, TOO_DIFFERENT, type Fault } from '../src/core/faults';
import { ariaRole, buildIntended, headingLevel } from '../src/core/intended';
import { buildResult } from '../src/core/report';
import { checkPayload, type HeardRecord, type Payload, type Run, type StructNode } from '../src/core/payload';
import { buildTranscript, pagesOf, renderItem, structureItems, transcriptText } from '../src/core/transcript';
import { clip, firstWords, rtlKey, scriptOf, scriptsOfLanguage, tokens, wordKey, words } from '../src/core/words';

const load = (file: string): Payload => checkPayload(JSON.parse(fs.readFileSync(file, 'utf8')));
const cap = (name: string) => load(`test/captures/${name}.json`);
const caseOf = (name: string) => load(`test/cases/${name}.json`);
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const only = (p: Payload) => findFaults(p).faults ?? [];
const classesOf = (fs_: Fault[]) => fs_.map((f) => f.class);

describe('AC-37: the intended reading', () => {
  it('follows the structure tree in order, each element joined to its text', () => {
    const r = buildIntended(cap('basic'));
    expect(r.lines.map((l) => l.text)).toEqual([
      'Language in the structure tree: none',
      'heading level 1: Quarterly sales',
      'paragraph: Sales by region for the third quarter.',
      'table, 3 rows, 2 columns',
      'column header, row 1 column 1: Region',
      'column header, row 1 column 2: Sales',
      'row 2 column 1: North',
      'row 2 column 2: 120',
      'row 3 column 1: South',
      'row 3 column 2: 95',
      'end of table',
      'figure: Chart of sales',
    ]);
  });

  it('gives the structure without text, in the grammar of the heard structure, and the text in order from the owned show-text strings', () => {
    const p = cap('roles');
    const r = buildIntended(p);
    // The structure projection, rendered without names (but a figure's), is the heard structure line for line.
    const bare = (items: ReturnType<typeof structureItems>) => items.map((it) => renderItem('name' in it && it.kind !== 'figure' ? { ...it, name: '' } : it));
    const pg = pagesOf(p.heard).get(1)!;
    const heard = bare(structureItems(pg.nodes, pg.root!));
    expect(bare(r.structure[0].items)).toEqual(heard);
    expect(heard).toHaveLength(23);
    expect(heard).toContain('figure, no description');
    expect(r.words.map((w) => w.text).join(' ')).toBe('Roles in a tagged PDF This file has one of each structure the transcript names. Lists and links • First item • Second item • Third item Read more on the project page A table Name Value Alpha 1 Beta 2 Figures End of the document.');
  });

  it('reads `alt` as the text of an element that is not a Figure, and not of a Figure; uses the tree\'s lang', () => {
    const ls = buildIntended(cap('lang-span'));
    const span = ls.elements.find((e) => e.role === 'Span')!;
    expect(span).toMatchObject({ alt: 'سلام', text: 'سلام', stored: 'مالس', lang: 'ar', langInForce: 'ar' });
    expect(ls.words.map((w) => w.text)).toContain('سلام');
    expect(ls.words.map((w) => w.text)).not.toContain('مالس');
    const fig = buildIntended(cap('basic')).elements.find((e) => e.role === 'Figure')!;
    expect(fig.alt).toBe('Chart of sales');
    expect(fig.text).toBe('');
    expect(buildIntended(cap('basic')).words.map((w) => w.text)).not.toContain('Chart');
  });

  it('leaves out text tagged Artifact, and is built from the structure tree alone, never the heard tree', () => {
    const p = cap('basic');
    const art = clone(p);
    art.runs[1] = { ...art.runs[1], tags: ['Artifact'] };
    expect(buildIntended(art).words.map((w) => w.text).join(' ')).not.toContain('Sales by region');
    const noHeard = { ...clone(p), heard: [] as HeardRecord[] };
    expect(findFaults(noHeard).intended.lines).toEqual(findFaults(p).intended.lines);
    expect(findFaults(noHeard).intended.words).toEqual(findFaults(p).intended.words);
  });

  it('gives two different lists for a committed pair of trees that differ', () => {
    const a = buildIntended(cap('basic'));
    const b = buildIntended(caseOf('basic-tree-p-as-h2'));
    expect(b.lines.map((l) => l.text)).not.toEqual(a.lines.map((l) => l.text));
    expect(b.lines[2].text).toBe('heading level 2: Sales by region for the third quarter.');
  });

  it('gives each structure type the role pdf.js 6.5.438 gives it', () => {
    const n = (r: string, extra: Partial<StructNode> = {}): StructNode => ({ r, k: [], ...extra });
    expect(ariaRole(n('H3'), [])).toBe('heading');
    expect(ariaRole(n('TH', { scope: 'Row' }), [])).toBe('rowheader');
    expect(ariaRole(n('TH', { scope: 'Column' }), [])).toBe('columnheader');
    expect(ariaRole(n('TH'), [n('TBody'), n('TR')])).toBe('rowheader');
    expect(ariaRole(n('TH'), [n('Table'), n('TR')])).toBe('columnheader');
    expect(ariaRole(n('Caption'), [n('Table')])).toBe('caption');
    expect(ariaRole(n('Caption'), [n('Sect')])).toBeNull();
    expect(ariaRole(n('Span'), [])).toBeNull();
    expect(ariaRole(n('Art'), [])).toBe('article');
  });
});

describe('AC-38: the bounded diff', () => {
  const a = Array.from({ length: 5000 }, (_, i) => `a${i}`);
  const b = Array.from({ length: 5000 }, (_, i) => `b${i}`);

  it('takes at most 64 times 5000 steps on two lists of 5000 lines that share no line', () => {
    const d = diff(a, b);
    expect(d.steps).toBeLessThanOrEqual(64 * 5000);
    expect(STEP_FACTOR).toBe(64);
    expect(d.pairs).toEqual([]);
    expect(hunks(d.pairs, a.length, b.length)).toEqual([{ aFrom: 0, aTo: 5000, bFrom: 0, bTo: 5000 }]);
  });

  it('finds a longest common subsequence when the budget allows (checked against a quadratic one on 500 random pairs)', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % 4);
    const lcs = (x: string[], y: string[]) => {
      const t = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0));
      for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) t[i][j] = x[i] === y[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
      return t[0][0];
    };
    for (let k = 0; k < 500; k++) {
      const x = Array.from({ length: rnd() * 3 + rnd() }, () => 'abcd'[rnd()]);
      const y = Array.from({ length: rnd() * 3 + rnd() }, () => 'abcd'[rnd()]);
      const d = diff(x, y);
      expect(d.exact).toBe(true);
      expect(d.pairs.length).toBe(lcs(x, y));
      for (const [i, j] of d.pairs) expect(x[i]).toBe(y[j]);
    }
  });

  it('matches a common prefix and suffix around a changed middle, and stops at its budget', () => {
    const d = diff(['x', 'a', 'b', 'y'], ['x', 'c', 'y']);
    expect(d.pairs).toEqual([[0, 0], [3, 2]]);
    const tight = diff(['p', ...a.slice(0, 50), 'q'], ['p', ...b.slice(0, 50), 'q'], 60);
    expect(tight.exact).toBe(false);
    expect(tight.steps).toBeLessThanOrEqual(60);
  });

  it('cuts lists over 5000 lines with "Compared the first 5000 lines.", at the last page every list reaches in full (D-96)', () => {
    expect(COMPARED_NOTE).toBe('Compared the first 5000 lines.');
    // The case the old cut by entries got right: one heard line per block, both sides cut at the same place.
    const big = synthetic(5001, (i) => `w${i}`, undefined, 1000);
    const f = findFaults(big);
    expect(f.notes).toContain(COMPARED_NOTE);
    expect(f.faults).toEqual([]);
    expect(findFaults(synthetic(5000, (i) => `w${i}`, undefined, 1000)).notes).not.toContain(COMPARED_NOTE);
  });

  it('R4.1-1: a correct file whose paragraphs are each heard as two lines gives no fault past the cut, since both sides are cut at one page', () => {
    const para = (i: number) => `alpha${i} beta${i} gamma${i} delta${i}`;
    const probe = twoLinesEach(synthetic(3000, para, undefined, 50));
    expect(probe.heard.filter((h) => h.r === 'StaticText')).toHaveLength(6000);
    const f = findFaults(probe);
    expect(f.notes).toContain(COMPARED_NOTE);
    expect(f.faults).toEqual([]);
    // Under the cut, 2400 paragraphs heard as 4800 lines: compared in full, no note.
    expect(findFaults(twoLinesEach(synthetic(2400, para, undefined, 50)))).toMatchObject({ faults: [], notes: [] });
  });

  it('R4.1-1: a word lost before the cut is still one heard-differs; one lost after it is not compared', () => {
    const para = (i: number) => `alpha${i} beta${i} gamma${i} delta${i}`;
    const lost = (k: number) => (i: number) => (i === k ? `alpha${i} gamma${i} delta${i}` : para(i));
    const before = findFaults(twoLinesEach(synthetic(3000, para, lost(10), 50))).faults!;
    expect(before.map((x) => [x.class, x.heard, x.intended])).toEqual([['heard-differs', '', 'beta10']]);
    expect(findFaults(twoLinesEach(synthetic(3000, para, lost(2900), 50))).faults).toEqual([]);
  });

  it('a first page of more than 5000 lines is not compared, and says so, rather than cut part way (D-96)', () => {
    const f = findFaults(synthetic(5001, (i) => `w${i}`));
    expect(f).toMatchObject({ faults: [], notes: [FIRST_PAGE_TOO_LONG] });
    expect(FIRST_PAGE_TOO_LONG).toBe('The first page with text has more than 5000 lines; its reading was not compared.');
  });

  it('R4.2-3: when the pages before the long one hold nothing, nothing is compared and the note says so, not "Compared the first 5000 lines."', () => {
    const p = synthetic(5001, (i) => `w${i}`);
    for (const x of [...p.heard, ...p.runs, ...p.structTrees]) x.p = 3;
    p.structTrees.unshift({ p: 1, tree: null }, { p: 2, tree: null });
    p.file = { ...p.file, pages: 3, pagesRead: 3 };
    expect(findFaults(p)).toMatchObject({ faults: [], notes: [FIRST_PAGE_TOO_LONG] });
    // Beside it, D-96's case with something before the cut keeps "Compared the first 5000 lines.".
    expect(findFaults(synthetic(5001, (i) => `w${i}`, undefined, 1000)).notes).toEqual([COMPARED_NOTE]);
  });

  it('reports two 5000-line texts that share nothing as one difference, within the budget', () => {
    const p = synthetic(5000, (i) => `w${i}`, (i) => `h${i}`);
    const f = findFaults(p);
    expect(f.notes).toContain(TOO_DIFFERENT);
    expect(f.faults!.filter((x) => x.class === 'heard-differs')).toHaveLength(1);
  });
});

describe('AC-39: reading-order', () => {
  it('order-swap.pdf, as captured: one reading-order fault naming the first words of the two blocks and their pages', () => {
    const f = only(cap('order-swap'));
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ class: 'reading-order', kind: 'reading', severity: 'error', page: 1, blocks: [{ words: 'Then, take out the', page: 1 }, { words: 'First, open the box.', page: 1 }] });
    expect(f[0].heard).toBe('Then, take out the … First, open the box.');
    expect(f[0].intended).toBe('First, open the box. … Then, take out the');
  });

  it('keeps the heard order of order-swap.pdf as its golden file: this viewer pair reads the content order, not the structure order', () => {
    const golden = fs.readFileSync('test/golden/order-swap.transcript.txt', 'utf8');
    expect(transcriptText(buildTranscript(cap('order-swap')).lines)).toBe(golden);
    expect(golden.indexOf('Then, take out the kettle.')).toBeLessThan(golden.indexOf('First, open the box.'));
  });

  it('names the blocks the same way when the diff keeps the other block (a block heard earlier than intended)', () => {
    const p = clone(cap('order-swap'));
    // Make the moved block the longer one, so the diff keeps it and reports the shorter block as moved.
    for (const h of p.heard) if (h.n === 'the box.') h.n = 'the big brown box now.';
    for (const r of p.runs) if (r.text === 'First, open the box.') r.text = 'First, open the big brown box now.';
    const f = only(p);
    expect(f).toHaveLength(1);
    expect(f[0].class).toBe('reading-order');
    expect(f[0].blocks!.map((b) => b.words)).toEqual(['Then, take out the', 'First, open the big']);
  });
});

describe('R4.3-1: reading order on right-to-left pages (D-116; D-111 withdrawn)', () => {
  /** Paragraphs one string each, heard one line each in `order`; the document's language `lang`. Language faults left out. */
  const page = (paras: string[], order: number[], lang = 'he') => {
    const p = synthetic(paras.length, (i) => paras[i], (i) => paras[order[i]]);
    (p.structTrees[0].tree!.k[0] as StructNode).lang = lang;
    return only(p).filter((x) => x.class !== 'language').map((x) => [x.class, x.heard, x.intended]);
  };
  const he = ['שלום עולם טוב', 'אחד שתיים שלוש ארבע'];
  const ar = ['مرحبا بالعالم الجميل', 'واحد اثنان ثلاثة أربعة'];

  it('two Hebrew or Arabic paragraphs heard swapped, or three with the first heard last: one reading-order fault', () => {
    expect(page(he, [1, 0]).map((x) => x[0])).toEqual(['reading-order']);
    expect(page(ar, [1, 0], 'ar').map((x) => x[0])).toEqual(['reading-order']);
    expect(page([...he, 'חמש שש שבע'], [1, 2, 0]).map((x) => x[0])).toEqual(['reading-order']);
    expect(page(he, [1, 0])[0]).toEqual(['reading-order', 'אחד שתיים שלוש ארבע … שלום עולם טוב', 'שלום עולם טוב … אחד שתיים שלוש ארבע']);
    // With "Step 2" between, as b25c33f gave it: the move, and the other block's two sides.
    expect(page([he[0], 'Step 2', he[1]], [2, 1, 0]).map((x) => x[0])).toEqual(['reading-order', 'heard-differs', 'heard-differs']);
    // Unchanged order: none.
    expect(page(he, [0, 1])).toEqual([]);
    expect(page(ar, [0, 1], 'ar')).toEqual([]);
  });

  it('two Hebrew paragraphs of two lines each (a string a line), heard swapped: one reading-order fault', () => {
    const paras = ['שלום עולם טוב מאוד', 'אחד שתיים שלוש ארבע'];
    const p = synthetic(2, (i) => paras[i], (i) => paras[1 - i]);
    (p.structTrees[0].tree!.k[0] as StructNode).lang = 'he';
    p.runs = p.runs.flatMap((r) => {
      const ws = r.text.split(' ');
      return [{ ...r, text: ws.slice(0, 2).join(' ') }, { ...r, text: ws.slice(2).join(' ') }];
    });
    expect(only(twoLinesEach(p)).map((x) => x.class)).toEqual(['reading-order']);
    // In order: none.
    const q = synthetic(2, (i) => paras[i]);
    (q.structTrees[0].tree!.k[0] as StructNode).lang = 'he';
    q.runs = clone(p.runs);
    expect(only(twoLinesEach(q))).toEqual([]);
  });

  it('a number with its digits exchanged in a Hebrew line is a heard-differs fault', () => {
    expect(page(['מחיר 15 שקל'], [0].map(() => 0))).toEqual([]);
    const p = synthetic(1, () => 'מחיר 15 שקל', () => 'מחיר 51 שקל');
    (p.structTrees[0].tree!.k[0] as StructNode).lang = 'he';
    expect(only(p).map((x) => [x.class, x.heard, x.intended])).toEqual([['heard-differs', '51', '15']]);
  });

  it('controls: a Hebrew paragraph and a seven-word English one swapped, and the English order-swap shape, are still reading-order', () => {
    expect(page([he[0], 'The quick brown fox jumps over it'], [1, 0]).map((x) => x[0])).toEqual(['reading-order']);
    expect(page(['First, open the box.', 'Then, take out the kettle.'], [1, 0], 'en').map((x) => x[0])).toEqual(['reading-order']);
  });

  it('the recorded limit: a paragraph moved between right-to-left lines that all differ from the strings is not found', () => {
    // One string per paragraph, heard as two lines each and swapped: no heard line equals a string, so the page is one
    // changed block whose words are the same, and nothing is reported (D-116). If this ever changes, so does the limit.
    const paras = ['שלום עולם טוב מאוד', 'אחד שתיים שלוש ארבע'];
    const p = synthetic(2, (i) => paras[i], (i) => paras[1 - i]);
    (p.structTrees[0].tree!.k[0] as StructNode).lang = 'he';
    expect(only(twoLinesEach(p))).toEqual([]);
  });

  it('R4.3-4: heard untagged Hebrew text between two owned Hebrew paragraphs is untagged-content only', () => {
    const between = (paras: string[], untagged: string, lang: string, heard = paras) => {
      const p = synthetic(2, (i) => paras[i], (i) => heard[i]);
      (p.structTrees[0].tree!.k[0] as StructNode).lang = lang;
      p.runs.splice(1, 0, { p: 1, mcid: null, tag: null, tags: [], text: untagged });
      const root = p.heard.find((h) => h.r === 'RootWebArea')!;
      p.heard.push({ p: 1, i: 'xg', r: 'generic', c: ['xt'] }, { p: 1, i: 'xt', r: 'StaticText', n: untagged, c: [] });
      root.c.splice(root.c.indexOf('g0') + 1, 0, 'xg');
      return only(p).filter((x) => x.class !== 'language').map((x) => [x.class, x.heard, x.intended]);
    };
    expect(between(he, 'טקסט ללא תג', 'he')).toEqual([['untagged-content', 'טקסט ללא תג', '']]);
    expect(between(['Hello there friend', 'One two three'], 'Text with no tag', 'en')).toEqual([['untagged-content', 'Text with no tag', '']]);
    // An owned Hebrew paragraph with a lost word is still one heard-differs.
    expect(between(he, 'טקסט ללא תג', 'he', ['שלום עולם', he[1]])).toEqual([['untagged-content', 'טקסט ללא תג', ''], ['heard-differs', '', 'טוב']]);
  });
});

describe('AC-40: heard-differs', () => {
  it('a heard table of 2 rows where the structure tree has 3: one heard-differs fault, with the heard and the intended text', () => {
    const f = only(caseOf('basic-heard-table-two-rows'));
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ class: 'heard-differs', kind: 'reading', severity: 'error', page: 1, heard: 'table, 2 rows, 2 columns, 2 column headers', intended: 'table, 3 rows, 2 columns, 2 column headers' });
  });

  it('a word missing from the heard text layer: one heard-differs fault naming it', () => {
    const f = only(caseOf('basic-heard-word-missing'));
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ class: 'heard-differs', heard: '', intended: 'third', page: 1 });
  });

  it('the same capture unchanged gives none: an element heard without a name or without its text is no difference', () => {
    const p = cap('basic');
    expect(p.heard.some((h) => h.owns?.length && !h.n)).toBe(true);
    expect(only(p)).toEqual([]);
  });

  it('a word heard in another place, with other spacing, or a right-to-left run in the other order is no difference (D-81, D-82)', () => {
    const split = clone(cap('basic'));
    for (const h of split.heard) if (h.n === 'Quarterly sales') h.n = 'Quarter ly sales';
    expect(only(split)).toEqual([]);
    // rtl-reversed: stored "םלוע םולש", heard "שלום עולם": not a reading difference (the file fault is reversed-rtl's).
    expect(classesOf(only(cap('rtl-reversed')))).toEqual(['reversed-rtl']);
  });

  it('a word added to the heard text, and a word changed, are differences too', () => {
    const add = clone(cap('basic'));
    for (const h of add.heard) if (h.n === 'Quarterly sales') h.n = 'Quarterly sales report';
    expect(only(add)).toMatchObject([{ class: 'heard-differs', heard: 'report', intended: '' }]);
    const change = clone(cap('basic'));
    for (const h of change.heard) if (h.n === '120') h.n = '210';
    expect(only(change)).toMatchObject([{ class: 'heard-differs', heard: '210', intended: '120' }]);
  });

  it('a role heard as another is one heard-differs fault', () => {
    const p = clone(cap('basic'));
    for (const h of p.heard) if (h.r === 'paragraph') h.r = 'heading';
    expect(only(p)).toMatchObject([{ class: 'heard-differs', heard: 'heading', intended: 'paragraph' }]);
  });
});

describe('AC-40 and D-83: artifacts and untagged text that repeat the page\'s words (D-99)', () => {
  /** A capture with a run that is not owned added at the start or the end of page 1, as the Manager's probe does. */
  const withRun = (fixture: string, text: string, where: 'start' | 'end', tag: 'BDC' | 'BMC' | 'untagged') => {
    const p = clone(cap(fixture));
    // As the capture records them since SI-7's fix (D-95): BDC gives the tag and its list, BMC the list only.
    const r: Run = tag === 'BDC' ? { p: 1, mcid: null, tag: 'Artifact', tags: ['Artifact'], text } : tag === 'BMC' ? { p: 1, mcid: null, tag: null, tags: ['Artifact'], text } : { p: 1, mcid: null, tag: null, tags: [], text };
    if (where === 'start') p.runs.unshift(r);
    else p.runs.push(r);
    return p;
  };
  const cases: [string, string, 'start' | 'end'][] = [
    ['good-lists', 'A packing list', 'start'],
    ['good-lists', 'A', 'start'],
    ['good-lists', 'Acme Ltd', 'start'],
    ['good-table', 'Opening hours', 'start'],
    ['repeated-title', 'Annual report 2026', 'start'],
    ['basic', 'Quarterly sales', 'start'],
    ['basic', 'Quarterly sales report, page 1', 'start'],
    ['basic', 'Page 1', 'end'],
  ];

  it('a hidden running header (BDC or BMC) that repeats the first words gives no fault, in all sixteen of the Manager\'s cases', () => {
    for (const tag of ['BDC', 'BMC'] as const) {
      for (const [fixture, text, where] of cases) {
        const own = classesOf(only(cap(fixture)));
        expect(classesOf(only(withRun(fixture, text, where, tag))), `${fixture} + ${tag} ${text} at ${where}`).toEqual(own);
      }
    }
    expect(classesOf(only(cap('repeated-title')))).toEqual(['repeated-text']);
  });

  it('the committed header-bdc and header-bmc captures (the Manager\'s probe files, captured on the pinned pair) give no fault', () => {
    for (const n of ['header-bdc', 'header-bmc']) {
      const p = cap(n);
      expect(p.runs[0].text, n).toBe('A packing list');
      expect(p.runs.filter((r) => r.text === 'A packing list'), n).toHaveLength(2);
      expect(only(p), n).toEqual([]);
    }
    expect(cap('header-bdc').runs[0].tags).toContain('Artifact');
    expect(cap('header-bmc').runs[0]).toMatchObject({ mcid: null, tag: null, tags: ['Artifact'] });
  });

  it('what the one-step alignment got right, kept: untagged "9 to 5" is found once; good-lists\' footer gives no fault', () => {
    expect(only(cap('untagged-text')).map((f) => [f.class, f.heard])).toEqual([['untagged-content', '9 to 5']]);
    expect(only(cap('good-lists'))).toEqual([]);
  });

  it('an untagged run that is heard and repeats owned text is still found once, wherever it is on the page', () => {
    for (const where of ['start', 'end'] as const) {
      const p = withRun('good-lists', 'A packing list', where, 'untagged');
      // Heard as its own line, beside the heading's.
      addHeardText(p, 'A packing list');
      expect(only(p).map((f) => [f.class, f.heard]), where).toEqual([['untagged-content', 'A packing list']]);
    }
  });

  it('a heard word that no string of the page holds is still a difference beside a header that repeats the heading', () => {
    const p = withRun('basic', 'Quarterly sales report, page 1', 'start', 'BDC');
    p.heard.find((h) => h.r === 'StaticText' && h.n === 'Quarterly sales')!.n = 'Quarterly sales summary';
    expect(only(p).map((f) => [f.class, f.heard, f.intended])).toEqual([['heard-differs', 'summary', '']]);
    // A heard word that only an artifact or untagged string holds leaves the comparison (D-83's limit, D-99).
    p.heard.find((h) => h.r === 'StaticText' && h.n === 'Quarterly sales summary')!.n = 'Quarterly sales report';
    expect(only(p)).toEqual([]);
  });
});

describe('R4.1-5: a page whose show-text strings hold one glyph each (D-99, D-100)', () => {
  /** n paragraphs, each "word<i> other<i>" drawn one glyph per string, with untagged "Open 9 to 5" heard after paragraph `at`. */
  const glyphPage = (n: number, at: number, heardText = (i: number) => `word${i} other${i}`) => {
    const p = synthetic(n, (i) => `word${i} other${i}`, heardText);
    const runs: Run[] = [];
    for (const r of p.runs) {
      for (const ch of [...r.text]) if (ch !== ' ') runs.push({ ...r, text: ch });
      if (r.mcid === at) runs.push({ p: 1, mcid: null, tag: null, tags: [], text: 'Open 9 to 5' });
    }
    const root = p.heard.find((h) => h.r === 'RootWebArea')!;
    p.heard.push({ p: 1, i: 'xg', r: 'generic', c: ['xt'] }, { p: 1, i: 'xt', r: 'StaticText', n: 'Open 9 to 5', c: [] });
    root.c.splice(root.c.indexOf(`g${at}`) + 1, 0, 'xg');
    return { ...p, runs };
  };

  it('untagged text in the middle is found as untagged-content, with no heard-differs and no note', () => {
    for (const n of [10, 200]) {
      const f = findFaults(glyphPage(n, Math.floor(n / 2)));
      expect(f.faults!.map((x) => [x.class, x.heard]), `n=${n}`).toEqual([['untagged-content', 'Open 9 to 5']]);
      expect(f.notes, `n=${n}`).toEqual([]);
    }
  });

  it('what the old alignment got right, kept: untagged text last in content order is found too, and so it is with whole-word strings', () => {
    expect(only(glyphPage(10, 9)).map((x) => x.class)).toEqual(['untagged-content']);
    const whole = synthetic(10, (i) => `word${i} other${i}`);
    whole.runs.splice(5, 0, { p: 1, mcid: null, tag: null, tags: [], text: 'Open 9 to 5' });
    addHeardText(whole, 'Open 9 to 5');
    expect(only(whole).map((x) => x.class)).toEqual(['untagged-content']);
  });

  it('a real difference on such a page is that word alone, not a page-wide block', () => {
    const f = findFaults(glyphPage(200, 100, (i) => (i === 40 ? 'word40' : `word${i} other${i}`)));
    expect(f.faults!.map((x) => [x.class, x.heard, x.intended])).toEqual([
      ['untagged-content', 'Open 9 to 5', ''],
      ['heard-differs', '', 'o t h e r 4 0'],
    ]);
    expect(f.notes).toEqual([]);
  });

  it('says so when the heard text cannot be matched to the page\'s strings within the budget', () => {
    const p = synthetic(300, (i) => `w${i}`, (i) => `h${i}`);
    p.runs.push({ p: 1, mcid: null, tag: null, tags: [], text: 'Open 9 to 5' });
    const f = findFaults(p);
    expect(f.notes).toContain(alignNote(1));
    // There nothing is known about which runs are heard, so the run keeps its text (R4.3-2).
    expect(f.faults!.filter((x) => x.class === 'untagged-content').map((x) => x.heard)).toEqual(['Open 9 to 5']);
    expect(alignNote(1)).toBe('On page 1 the heard text could not be matched to the file\'s text strings, so heard text outside the structure tree may also be counted there as a reading difference.');
  });
});

describe('R4.2-1: headings pdf.js gives no valid aria-level (D-112)', () => {
  it('heading-h (structure type H) and heading-deep (H1 to H11), captured on the pinned pair, are heard at level 2 where pdf.js gives no valid level, and give no fault', () => {
    const levels = (n: string) => cap(n).heard.filter((h) => h.r === 'heading').map((h) => h.pr?.level);
    expect(levels('heading-h')).toEqual([2, 2]);
    expect(levels('heading-deep')).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 2, 2]);
    expect(only(cap('heading-h'))).toEqual([]);
    expect(only(cap('heading-deep'))).toEqual([]);
    expect([headingLevel('H'), headingLevel('H0'), headingLevel('H1'), headingLevel('H9'), headingLevel('H10'), headingLevel('H42')]).toEqual([2, 2, 1, 9, 2, 2]);
  });

  it('what the old code got right, kept: H1 heard at level 1 gives none, and a heading heard at another level is still one difference', () => {
    expect(only(cap('basic'))).toEqual([]);
    const p = clone(cap('heading-deep'));
    p.heard.filter((h) => h.r === 'heading')[2].pr = { level: 4 };
    expect(only(p).map((f) => [f.class, f.heard, f.intended])).toEqual([['heard-differs', 'heading level 4', 'heading level 3']]);
    const q = clone(cap('heading-h'));
    q.heard.filter((h) => h.r === 'heading')[0].pr = { level: 1 };
    expect(only(q).map((f) => [f.class, f.heard, f.intended])).toEqual([['heard-differs', 'heading level 1', 'heading level 2']]);
  });
});

describe('AC-41: untagged-content', () => {
  it('untagged-text.pdf: one untagged-content fault with that text and its page', () => {
    const f = only(cap('untagged-text'));
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ class: 'untagged-content', kind: 'file', severity: 'error', page: 1, heard: '9 to 5' });
  });

  it('D-104: untagged text is found from the file alone, whether or not it is heard (D-83\'s heard condition dropped)', () => {
    // Heard (the case D-83 found too).
    expect(only(cap('untagged-text')).map((f) => [f.class, f.heard])).toEqual([['untagged-content', '9 to 5']]);
    // Not heard: pdf.js left it out of its text layer (drawn off the page, say). Before D-104 this was missed. Its
    // "Heard" is empty, so the page says "Nothing is heard here." rather than claim it is heard (Manager's note 1, D-115).
    const p = clone(cap('untagged-text'));
    for (const h of p.heard) if (['47', '51', '55'].includes(h.i)) h.n = '';
    expect(only(p).filter((f) => f.class === 'untagged-content').map((f) => [f.key, f.heard])).toEqual([['untagged-content|none|9 to 5', '']]);
    // A capture made before SI-7's fix, with a BMC footer's tag lost, now reports it: such captures must be recorded again.
    const old = clone(cap('good-lists'));
    old.runs.find((r) => r.text === 'Page 1 of 1')!.tags = [];
    expect(only(old).map((f) => [f.key, f.heard])).toEqual([['untagged-content|none|Page 1 of 1', '']]);
  });

  it('R4.3-2: an untagged run is heard only when at least half of its characters are matched; past the cut it keeps its text (D-118)', () => {
    const untaggedHeard = (owned: string, heard: string, untagged: string) => {
      const p = synthetic(1, () => owned, () => heard);
      p.runs.push({ p: 1, mcid: null, tag: null, tags: [], text: untagged });
      return only(p).filter((x) => x.class === 'untagged-content').map((x) => [x.key, x.heard]);
    };
    // The Reviewer's probes: a stray "t" and "a" from "Total", or the "x" of "hellx", no longer make the run heard.
    expect(untaggedHeard('hello world', 'hello world Total', 'Draft')).toEqual([['untagged-content|none|Draft', '']]);
    expect(untaggedHeard('hello world', 'hellx world', 'Draft x')).toEqual([['untagged-content|none|Draft x', '']]);
    // The span marker is not a character: an untagged Hebrew run that shares no letter (or one of four) with a heard
    // line the file does not hold is not heard (R4.3-2 after the diff check).
    const besideTov = (untagged: string) => {
      const p = synthetic(1, () => 'hello world');
      p.runs.push({ p: 1, mcid: null, tag: null, tags: [], text: untagged });
      addHeardText(p, 'טוב');
      return only(p).filter((x) => x.class === 'untagged-content').map((x) => [x.key, x.heard]);
    };
    expect(besideTov('על')).toEqual([['untagged-content|none|על', '']]);
    expect(besideTov('אבגד')).toEqual([['untagged-content|none|אבגד', '']]);
    // And heard, it still shows its text.
    expect(besideTov('טוב')).toEqual([['untagged-content|none|טוב', 'טוב']]);
    // Kept: heard, it shows its text.
    expect(untaggedHeard('hello world', 'hello world Draft', 'Draft')).toEqual([['untagged-content|none|Draft', 'Draft']]);
    // Past a 5000-line cut: the run on page 2 is heard, and says so.
    const p = synthetic(5002, (i) => `w${i}`, undefined, 2600);
    p.runs.push({ p: 2, mcid: null, tag: null, tags: [], text: 'Open 9 to 5' });
    const root2 = p.heard.find((h) => h.r === 'RootWebArea' && h.p === 2)!;
    p.heard.push({ p: 2, i: 'xg', r: 'generic', c: ['xt'] }, { p: 2, i: 'xt', r: 'StaticText', n: 'Open 9 to 5', c: [] });
    root2.c.push('xg');
    const f = findFaults(p);
    expect(f.notes).toEqual([COMPARED_NOTE]);
    expect(f.faults!.map((x) => [x.class, x.page, x.heard])).toEqual([['untagged-content', 2, 'Open 9 to 5']]);
    // And not heard there: empty.
    root2.c.pop();
    expect(only(p).map((x) => [x.class, x.page, x.heard])).toEqual([['untagged-content', 2, '']]);
  });

  it('clips the text at 60 characters', () => {
    const p = clone(cap('untagged-text'));
    const long = 'x'.repeat(30) + ' ' + 'y'.repeat(40);
    for (const r of p.runs) if (r.text === '9 to 5') r.text = long;
    // The cell's words are heard as three pieces ("9", "to", "5").
    for (const h of p.heard) if (['47', '51', '55'].includes(h.i)) h.n = h.n === '9' ? long : '';
    const f = only(p).find((x) => x.class === 'untagged-content')!;
    expect([...f.heard].length).toBe(60);
    expect(f.heard.endsWith('…')).toBe(true);
  });

  it('reports no untagged-content below a tree pdf.js cut at 40 levels', () => {
    const p = clone(cap('basic'));
    // A marked-content sequence the cut tree does not reach: its id is not in the tree.
    p.runs.push({ p: 1, mcid: 40, tag: 'P', tags: [], text: 'Deep down' });
    addHeardText(p, 'Deep down');
    expect(classesOf(only(p))).toContain('untagged-content');
    expect(classesOf(only({ ...p, structCut: true }))).not.toContain('untagged-content');
  });

  it('a link\'s appearance stream is not the page\'s own content: good-figures.pdf gives no fault (S3-5)', () => {
    const p = cap('good-figures');
    expect(p.runs.map((r) => r.text).join(' ')).not.toContain('appearance');
    expect(only(p)).toEqual([]);
  });

  it('an /Artifact BMC footer is an artifact by its tag, recorded since SI-7\'s fix (D-95, D-104)', () => {
    const p = cap('good-lists');
    const footer = p.runs.find((r) => r.text === 'Page 1 of 1')!;
    expect(footer).toMatchObject({ mcid: null, tag: null, tags: ['Artifact'] });
    expect(only(p)).toEqual([]);
    // A tagged artifact (BDC) is left out by its tag.
    const q = clone(cap('untagged-text'));
    for (const r of q.runs) if (r.text === '9 to 5') r.tags = ['Artifact'];
    expect(only(q)).toEqual([]);
  });
});

describe('AC-42: missing-alt', () => {
  it('no-alt.pdf: one missing-alt fault, from the structure tree alone; the heard line is "figure, no description"', () => {
    const f = only(cap('no-alt'));
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ class: 'missing-alt', kind: 'file', severity: 'error', heard: 'figure, no description', page: 1 });
    const noHeard = { ...clone(cap('no-alt')), heard: [] as HeardRecord[] };
    expect(classesOf(findFaults(noHeard).faults ?? [])).toContain('missing-alt');
  });
});

describe('R4.1-7: a figure inside replaced content, and the structure\'s own note', () => {
  it('a Figure with no alternative under an element whose ActualText replaces its content still gets missing-alt (D-103)', () => {
    const p = clone(cap('no-alt'));
    const doc = p.structTrees[0].tree!.k[0] as StructNode;
    const fig = doc.k[2] as StructNode;
    doc.k[2] = { r: 'Span', alt: 'A chart of sales', k: [fig] } as StructNode;
    expect(classesOf(only(p))).toContain('missing-alt');
    // The other classes stay skipped under replaced content: a reversed run inside it is not judged.
    const q = clone(cap('rtl-reversed'));
    const qd = q.structTrees[0].tree!.k[0] as StructNode;
    const i = qd.k.findIndex((k) => (k as StructNode).r === 'P' && JSON.stringify(k).includes('mc2'));
    qd.k[i] = { r: 'Div', alt: 'Hello world', k: [qd.k[i]] } as StructNode;
    expect(classesOf(only(q))).not.toContain('reversed-rtl');
  });

  it('a structure diff that runs out of steps says so in a sentence about the structure, not the text', () => {
    const p = synthetic(400, (i) => `w${i}`);
    for (const h of p.heard) if (h.r === 'paragraph') h.r = 'heading';
    const f = findFaults(p);
    expect(f.notes).toContain(STRUCTURE_TOO_DIFFERENT);
    expect(f.notes).not.toContain(TOO_DIFFERENT);
    expect(STRUCTURE_TOO_DIFFERENT).toMatch(/structure/);
    expect(findFaults(synthetic(400, (i) => `w${i}`)).notes).toEqual([]);
  });
});

describe('AC-43: reversed-rtl', () => {
  it('rtl-reversed.pdf: one reversed-rtl fault, a warning since the marked-content properties are not read; good-rtl.pdf: none', () => {
    expect(MARKED_CONTENT_READ).toBe(false);
    const f = only(cap('rtl-reversed'));
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ class: 'reversed-rtl', kind: 'file', severity: 'warning', intended: 'םלוע םולש', heard: 'שלום עולם' });
    expect(FAULT_CLASSES['reversed-rtl'].severity).toBe('error');
    expect(only(cap('good-rtl'))).toEqual([]);
  });

  it('R4.1-2: a visual-order line that holds a number or a Latin word gives only the warning; a word lost from it is still one heard-differs (D-97)', () => {
    const mixed = (stored: string, heard: string) => {
      const p = clone(cap('rtl-reversed'));
      p.runs.find((r) => r.text === 'םלוע םולש')!.text = stored;
      p.heard.find((h) => h.n === 'שלום עולם')!.n = heard;
      return only(p).map((x) => [x.class, x.severity, x.heard, x.intended]);
    };
    expect(mixed('םלוע 2024 םולש', 'שלום 2024 עולם')).toEqual([['reversed-rtl', 'warning', 'שלום 2024 עולם', 'םלוע 2024 םולש']]);
    expect(mixed('םלוע Acme םולש', 'שלום Acme עולם')).toEqual([['reversed-rtl', 'warning', 'שלום Acme עולם', 'םלוע Acme םולש']]);
    expect(mixed('םלוע 2024 ₪ םולש', 'שלום ₪ 2024 עולם')).toEqual([['reversed-rtl', 'warning', 'שלום ₪ 2024 עולם', 'םלוע 2024 ₪ םולש']]);
    // What the old code got right, kept: a word lost from such a line is one counted difference, beside the warning,
    // naming the lost word (D-116); the warning's "Heard" is the line that is heard (R4.2-4).
    expect(mixed('םלוע 2024 םולש', 'שלום 2024')).toEqual([
      ['reversed-rtl', 'warning', 'שלום 2024', 'םלוע 2024 םולש'],
      ['heard-differs', 'error', '', 'םלוע'],
    ]);
    expect(mixed('םלוע 2024 םולש', 'שלום 2025 עולם')).toEqual([
      ['reversed-rtl', 'warning', 'שלום 2025 עולם', 'םלוע 2024 םולש'],
      ['heard-differs', 'error', '2025', '2024'],
    ]);
    expect(mixed('םלוע Acme םולש', 'שלום Acme')).toHaveLength(2);
    // A number heard where the file has another is a difference too: digits are kept as they are in the key.
    expect(mixed('םלוע 2024 םולש', 'שלום 2025 עולם').map((x) => x[0])).toEqual(['reversed-rtl', 'heard-differs']);
    for (const n of ['good-rtl', 'lang-span', 'good-multilang']) expect(only(cap(n)), n).toEqual([]);
    expect(classesOf(only(cap('rtl-reversed')))).toEqual(['reversed-rtl']);
  });

  it('judges order inside one show-text string from the letters that only end (or only start) a word', () => {
    expect(storedVisually('םלוע םולש')).toBe(true);
    expect(storedVisually('שלום עולם')).toBe(false);
    expect(storedVisually('כלמ')).toBe(true); // מלך stored reversed: a non-final kaf ends it
    expect(storedVisually('ةسردم')).toBe(true); // مدرسة reversed
    expect(storedVisually('مدرسة')).toBe(false);
    expect(storedVisually('باتكلا')).toBe(false); // الكتاب reversed: its only sign was the لا ending, dropped (R4.2-2, D-113)
    expect(storedVisually('الكتاب')).toBe(false);
    expect(storedVisually('Hello')).toBe(false);
  });

  it('R4.1-2 reopened: right-to-left text drawn as several show-text strings in one element, heard as one line, gives no fault (D-111, now D-116)', () => {
    /** One paragraph whose marked content is drawn as `strings`, heard as `heard` (one line, or several). */
    const drawn = (strings: string[], heard: string | string[]) => {
      const lines = typeof heard === 'string' ? [heard] : heard;
      const p = synthetic(1, () => strings.join(''), () => lines[0]);
      p.runs = strings.map((text) => ({ p: 1, mcid: 0, tag: 'P', tags: [], text }));
      const root = p.heard.find((h) => h.r === 'RootWebArea')!;
      lines.slice(1).forEach((n, k) => {
        p.heard.push({ p: 1, i: `xg${k}`, r: 'generic', c: [`xt${k}`] }, { p: 1, i: `xt${k}`, r: 'StaticText', n, c: [] });
        root.c.push(`xg${k}`);
      });
      // synthetic() declares English, so the language warning is beside the point here.
      return only(p).filter((x) => x.class !== 'language').map((x) => [x.class, x.severity, x.heard, x.intended]);
    };
    // The Reviewer's rows: no fault, or only the warning for the visual-order row.
    expect(drawn(['שלום עולם'], 'שלום עולם')).toEqual([]);
    expect(drawn(['שלום', 'עולם'], 'שלום עולם')).toEqual([]);
    expect(drawn(['שלום ', '2024', ' עולם'], 'שלום 2024 עולם')).toEqual([]);
    expect(drawn(['אחד', 'שתיים', 'שלוש'], 'אחד שתיים שלוש')).toEqual([]);
    expect(drawn(['مرحبا', 'بالعالم'], 'مرحبا بالعالم')).toEqual([]);
    expect(drawn(['Version ', 'שלום ', 'עולם'], 'Version שלום עולם')).toEqual([]);
    expect(drawn(['םלוע', 'םולש'], 'שלום עולם').map((x) => x[0])).toEqual(['reversed-rtl']);
    expect(drawn([...'שלוםעולם'], 'שלום עולם')).toEqual([]);
    // The opposite cases, which the round-2 code got right and must keep.
    expect(drawn(['שלום עולם', 'אחד שתיים'], ['שלום עולם', 'אחד שתיים'])).toEqual([]);
    expect(drawn(['שלום', 'עולם'], 'שלום')).toEqual([['heard-differs', 'error', '', 'עולם']]);
    expect(drawn(['שלום 2024 עולם'], 'שלום 2025 עולם')).toEqual([['heard-differs', 'error', '2025', '2024']]);
    // And a Latin word lost beside a right-to-left span is still that word.
    expect(drawn(['Version ', 'שלום ', 'עולם'], 'שלום עולם')).toEqual([['heard-differs', 'error', '', 'Version']]);
  });

  it('R4.1-2 reopened in round 3: visual-order lines with a number or Latin word at an edge, or five or more in a row, give only the warning (D-116)', () => {
    /** rtl-reversed with its Hebrew line stored as `stored` and heard as `heard` (what pdf.js 6.5.438 gives, the Reviewer's table). */
    const line = (stored: string, heard: string) => {
      const p = clone(cap('rtl-reversed'));
      p.runs.find((r) => r.text === 'םלוע םולש')!.text = stored;
      p.heard.find((h) => h.n === 'שלום עולם')!.n = heard;
      // The document is English, so a line mostly in Latin letters may also get its language warning; beside the point here.
      return only(p).filter((x) => x.class !== 'language').map((x) => [x.class, x.severity, x.heard, x.intended]);
    };
    const rows: [string, string][] = [
      ['2024 םלוע םולש', 'שלום עולם 2024'],
      ['50 ₪ םלוע םולש', 'שלום עולם ₪ 50'],
      ['םלוע םולש Acme', 'Acme שלום עולם'],
      ['ןיינבה לש ישארה םלואב 29 November 2026, at 14:00 CET ב םייקתת השיגפה', 'הפגישה תתקיים ב November 2026, at 14:00 CET 29 באולם הראשי של הבניין'],
      ['תונחב וישכע ןימז Microsoft Office 365 for Business םלוע םולש', 'שלום עולם Microsoft Office 365 for Business זמין עכשיו בחנות'],
      ['םלוע 2024 םולש', 'שלום 2024 עולם'],
      ['םלוע a b c d e f g h םולש', 'שלום a b c d e f g h עולם'],
    ];
    for (const [stored, heard] of rows) expect(line(stored, heard), stored).toEqual([['reversed-rtl', 'warning', clip(heard), clip(stored)]]);
    // The Arabic row: no counted error (and, since D-113, no warning either: its only signs were words ending in لا).
    const arabic = line('انرجتم يف نآلا حاتم Microsoft Office 365 for Business جتنملا', 'المنتج Microsoft Office 365 for Business متاح الآن في متجرنا');
    expect(arabic.filter((x) => x[1] === 'error')).toEqual([]);
    // The opposite cases: a lost word and a changed number in such a line are each one heard-differs.
    expect(line('2024 םלוע םולש', 'שלום 2024').map((x) => [x[0], x[2], x[3]])).toEqual([
      ['reversed-rtl', 'שלום 2024', '2024 םלוע םולש'],
      ['heard-differs', '', 'םלוע'],
    ]);
    expect(line('םלוע a b c d e f g h םולש', 'שלום a b c d e f g x עולם').map((x) => [x[0], x[2], x[3]])).toEqual([
      ['reversed-rtl', 'שלום a b c d e f g x עולם', 'םלוע a b c d e f g h םולש'],
      ['heard-differs', 'x', 'h'],
    ]);
  });

  it('R4.1-2 after the diff check: a visual-order line drawn one glyph per string, whose digit groups pdf.js reorders, gives no counted error (D-116, fix 1)', () => {
    /** rtl-reversed with its Hebrew line stored as `stored`, one string or one glyph per string, and heard as `heard`. */
    const drawn = (stored: string, heard: string, glyphs: boolean) => {
      const p = clone(cap('rtl-reversed'));
      const i = p.runs.findIndex((r) => r.text === 'םלוע םולש');
      const r = p.runs[i];
      p.runs.splice(i, 1, ...(glyphs ? [...stored].filter((c) => c !== ' ').map((c) => ({ ...r, text: c })) : [{ ...r, text: stored }]));
      p.heard.find((h) => h.n === 'שלום עולם')!.n = heard;
      return only(p).filter((x) => x.class !== 'language').map((x) => [x.class, x.severity, x.heard, x.intended]);
    };
    // The Reviewer's rows, with pdf.js 6.5.438's heard strings: a single glyph shows no order, so no warning either.
    const date = ['ןיינבה לש ישארה םלואב 29 November 2026, at 14:00 CET ב םייקתת השיגפה', 'הפגישה תתקיים ב November 2026, at 14:00 CET 29 באולם הראשי של הבניין'];
    for (const [stored, heard] of [['34 12 םולש', 'שלום 12 34'], date]) {
      expect(drawn(stored, heard, true), stored).toEqual([]);
      expect(drawn(stored, heard, false).map((x) => x[0]), stored).toEqual(['reversed-rtl']);
    }
    // The controls: a number at the edge, and a logical line, drawn one glyph per string.
    expect(drawn('2024 םלוע םולש', 'שלום עולם 2024', true)).toEqual([]);
    expect(drawn('שלום 12 34', 'שלום 12 34', true)).toEqual([]);
    // The recorded limit: on a glyph-drawn line, "15" heard as "51" is not found (in one string it is, under R4.3-1).
    expect(drawn('מחיר 15 שקל', 'מחיר 51 שקל', true)).toEqual([]);
    expect(drawn('מחיר 15 שקל', 'מחיר 51 שקל', false)).toEqual([['heard-differs', 'error', '51', '15']]);
    // Kept: a lost word, and a changed number, on a glyph-drawn line are still one difference.
    expect(drawn('שלום עולם', 'שלום', true)).toEqual([['heard-differs', 'error', '', 'ע ו ל ם']]);
    expect(drawn('מחיר 15 שקל', 'מחיר 16 שקל', true)).toEqual([['heard-differs', 'error', '6', '5']]);
    expect(drawn('34 12 םולש', 'שלום 12 35', false).map((x) => [x[0], x[2], x[3]])).toEqual([
      ['reversed-rtl', 'שלום 12 35', '34 12 םולש'],
      ['heard-differs', '35', '34'],
    ]);
  });

  it('R4.F-1, R4.F-2 and R4.F2-1 (milestone 5): letters rearranged inside a right-to-left word, the spelling of a glyph-drawn difference, and a number cut alike beside another word cut otherwise (D-126)', () => {
    /** rtl-reversed with its Hebrew line drawn as the given strings and heard as `heard`. */
    const strings = (stored: string[], heard: string) => {
      const p = clone(cap('rtl-reversed'));
      const i = p.runs.findIndex((r) => r.text === 'םלוע םולש');
      const r = p.runs[i];
      p.runs.splice(i, 1, ...stored.map((text) => ({ ...r, text })));
      p.heard.find((h) => h.n === 'שלום עולם')!.n = heard;
      return only(p).filter((x) => x.class === 'heard-differs').map((x) => [x.heard, x.intended]);
    };
    const glyphs = (s: string) => [...s].filter((c) => c !== ' ');
    // R4.F-1: the same cut, letters rearranged inside a word: found, in one string (logical or visual order).
    expect(strings(['שלום עולם'], 'שולם עולם')).toEqual([['שולם', 'שלום']]);
    expect(strings(['םלוע םולש'], 'שולם עולם')).toEqual([['שולם', 'םולש']]);
    // Kept: the word in either order is the same word; a mixed word with its parts in either order is the same word.
    expect(strings(['םלוע םולש'], 'שלום עולם')).toEqual([]);
    expect(strings(['ב-2024 שלום'], '2024-ב שלום')).toEqual([]);
    // Another cut with the same letters is no difference.
    expect(strings(['שלום עולם'], 'שלו םעולם')).toEqual([]);
    // R4.F-2: the side that is whole words names a word whole when none of its letters pairs ...
    expect(strings(glyphs('םולש'), 'שלום abc')).toEqual([['abc', '']]);
    // ... and the glyph side keeps the lost word's own letters together, borrowing none from another word.
    // (A letter the lost word shares with its neighbour may be the neighbour's copy: the letters are the lost word's, D-126.)
    const lost = strings(glyphs('בוט םלוע םולש'), 'שלום טוב');
    expect(lost.map(([h, i]) => [h, i.split(' ').sort().join('')])).toEqual([['', [...'עולם'].sort().join('')]]);
    expect(strings(glyphs('שלום עולם טוב'), 'שלום טוב')).toEqual([['', 'ע ו ל ם']]);
    // R4.F2-1: a digit exchange is found where another word of the block is cut differently ...
    expect(strings(['מחיר 15 ש', 'קל'], 'מחיר 51 שקל')).toEqual([['51 שקל', '15 ש קל']]);
    expect(strings(['שלום עו', 'לם', 'מחיר 15 שקל'], 'שלום עולם מחיר 51 שקל')).toEqual([['עולם 51', 'עו לם 15']]);
    expect(strings(['מחיר', '15', 'שקל'], 'מחיר 51 שקל')).toEqual([['51', '15']]);
    // ... and each half of the condition holds on its own: a number cut differently (the count half) and a glyph-drawn side.
    expect(strings(['מחיר 1', '5 שקל'], 'מחיר 51 שקל')).toEqual([]);
    expect(strings(glyphs('מחיר 15 שקל'), 'מחיר 51 שקל')).toEqual([]);
    // Kept: a changed digit is found either way.
    expect(strings(['מחיר 1', '5 שקל'], 'מחיר 16 שקל')).toHaveLength(1);
  });

  it('R5.1-1: pointed Hebrew and vowelled Arabic, in either order, are no heard-differs', () => {
    const line = (stored: string, heard: string) => {
      const p = clone(cap('rtl-reversed'));
      p.runs.find((r) => r.text === 'םלוע םולש')!.text = stored;
      p.heard.find((h) => h.n === 'שלום עולם')!.n = heard;
      return only(p).filter((x) => x.class === 'heard-differs');
    };
    // pdf.js 6.5.438's heard strings (build/review-m5-r1.md).
    expect(line('שָׁלוֹם עוֹלָם', 'םָלֹוע םֹולָׁש')).toEqual([]); // logical, as pdf.js hears it
    expect(line([...'שָׁלוֹם עוֹלָם'].reverse().join(''), 'שָׁלוֹם עוֹלָם')).toEqual([]); // visual
    expect(line('مُحَمَّدٌ رَسُولُ', 'ُلوُسَر ٌدَّمَحُم')).toEqual([]);
    expect(rtlKey('שָׁלוֹם')).toBe(rtlKey([...'שָׁלוֹם'].reverse().join('').normalize('NFC')));
    // Kept: letters rearranged in a pointed word, and a pointed word with a letter lost, are still found.
    expect(line('שָׁלוֹם עוֹלָם', 'שָׁלוֹ עוֹלָם')).toHaveLength(1);
    expect(line('שלום עולם', 'שולם עולם')).toHaveLength(1);
  });

  it('R4.F-2 reopened: on a glyph-drawn visual line with digits, digits both sides hold are not named (D-128)', () => {
    const strings = (stored: string[], heard: string) => {
      const p = clone(cap('rtl-reversed'));
      const i = p.runs.findIndex((r) => r.text === 'םלוע םולש');
      const r = p.runs[i];
      p.runs.splice(i, 1, ...stored.map((text) => ({ ...r, text })));
      p.heard.find((h) => h.n === 'שלום עולם')!.n = heard;
      return only(p).filter((x) => x.class === 'heard-differs').map((x) => [x.heard, x.intended]);
    };
    const glyphs = (s: string) => [...s].filter((c) => c !== ' ');
    expect(strings(glyphs('15 םולש X'), 'שלום 15')).toEqual([['', 'X']]);
    expect(strings(glyphs('X 15 םולש'), 'שלום 15')).toEqual([['', 'X']]);
    expect(strings(glyphs('15 םולש'), 'שלום 15 7')).toEqual([['7', '']]);
    expect(strings(glyphs('5 34 12 םולש'), 'שלום 12 34')).toEqual([['', '5']]);
    const lost = strings(glyphs('2024 םלוע םולש'), 'שלום 2024');
    expect(lost.map(([h, i]) => [h, i.split(' ').sort().join('')])).toEqual([['', [...'עולם'].sort().join('')]]);
  });

  it('R5.1-8: a side drawn one glyph per string with the same characters is no difference, by the word counts alone (D-128)', () => {
    const strings = (stored: string[], heard: string) => {
      const p = clone(cap('rtl-reversed'));
      const i = p.runs.findIndex((r) => r.text === 'םלוע םולש');
      const r = p.runs[i];
      p.runs.splice(i, 1, ...stored.map((text) => ({ ...r, text })));
      p.heard.find((h) => h.n === 'שלום עולם')!.n = heard;
      return only(p).filter((x) => x.class === 'heard-differs').map((x) => [x.heard, x.intended]);
    };
    const glyphs = (s: string) => [...s].filter((c) => c !== ' ');
    // No digit: rearranged()'s word count (letters against words) gives none.
    expect(strings(glyphs('םלוע םולש'), 'שלום עולם')).toEqual([]);
    expect(strings(glyphs('שלום עולם'), 'שלום עולם')).toEqual([]);
    // Digits: the count of words with digits gives none, whichever side is glyph-drawn.
    expect(strings(glyphs('מחיר 15 שקל'), 'מחיר 51 שקל')).toEqual([]);
    expect(strings(['מחיר 15 שקל'], 'מ ח י ר 5 1 ש ק ל')).toEqual([]);
  });

  it('R4.2-4 reopened: a warning\'s "Heard" is the heard line that holds the most of its words, not the first that holds one (D-117)', () => {
    const p = synthetic(2, (i) => ['עולם קטן', 'םלוע םולש'][i], (i) => ['עולם קטן', 'שלום עולם'][i]);
    (p.structTrees[0].tree!.k[0] as StructNode).lang = 'he';
    expect(only(p).map((x) => [x.class, x.heard, x.intended])).toEqual([['reversed-rtl', 'שלום עולם', 'םלוע םולש']]);
    // A language fault whose first word is a common one: the line that holds more of its words wins.
    const q = synthetic(2, (i) => ['the cat sat on the mat', 'the שלום עולם טוב'][i]);
    expect(only(q).map((x) => [x.class, x.heard])).toEqual([['language', 'the שלום עולם טוב']]);
    // Ties go to the first line; a one-word text needs that word.
    const r = synthetic(3, (i) => ['שלום עולם', 'Hello there', 'שלום עולם'][i]);
    expect(only(r).map((x) => [x.class, x.page, x.heard])).toEqual([['language', 1, 'שלום עולם'], ['language', 1, 'שלום עולם']]);
    const one = synthetic(2, (i) => ['Hello there', 'שלום'][i], (i) => ['Hello there', 'עולם'][i]);
    expect(only(one).filter((x) => x.class === 'language').map((x) => x.heard)).toEqual(['']);
  });

  it('R4.3-3: on a page drawn one glyph per string, one wrong letter names that letter, not the whole span (D-119)', () => {
    const text = 'שלום עולם טוב מאוד היום אחד שניים';
    const glyphs = (heard: string) => {
      const p = synthetic(1, () => text, () => heard);
      (p.structTrees[0].tree!.k[0] as StructNode).lang = 'he';
      p.runs = [...text].filter((c) => c !== ' ').map((c) => ({ p: 1, mcid: 0, tag: 'P', tags: [], text: c }));
      return only(p).map((x) => [x.class, x.heard, x.intended]);
    };
    expect(glyphs('שלום עולם טוב מאוד היום אחד שנייה')).toEqual([['heard-differs', 'ה', 'ם']]);
    // Kept: the exact glyph page gives no fault, and a lost whole word on a page drawn a word per string names the word.
    expect(glyphs(text)).toEqual([]);
    const p = synthetic(1, () => text, () => 'שלום טוב מאוד היום אחד שניים');
    (p.structTrees[0].tree!.k[0] as StructNode).lang = 'he';
    p.runs = text.split(' ').map((w) => ({ p: 1, mcid: 0, tag: 'P', tags: [], text: w }));
    expect(only(p).map((x) => [x.class, x.heard, x.intended])).toEqual([['heard-differs', '', 'עולם']]);
  });

  it('R4.2-2: correct Arabic with a common word ending in لا is not taken for visual order (D-113)', () => {
    for (const w of ['مثلا', 'مثلاً', 'أولا', 'قليلا', 'فعلا', 'كاملا', 'هذا مثلا', 'جميلا جدا', 'شكرا جزيلا']) expect(storedVisually(w), w).toBe(false);
    // The other visual-order signs still count.
    expect(storedVisually('ةبتكملا')).toBe(true);
    expect(storedVisually('ةسردم')).toBe(true);
    expect(storedVisually('םלוע םולש')).toBe(true);
    const p = clone(cap('rtl-reversed'));
    p.runs.find((r) => r.text === 'םלוע םולש')!.text = 'أولا،';
    p.heard.find((h) => h.n === 'שלום עולם')!.n = 'أولا،';
    expect(classesOf(only(p))).not.toContain('reversed-rtl');
  });

  it('R4.1-6: judges Arabic stored as presentation forms and Hebrew with points, in both orders, as their plain letters', () => {
    // المكتبة (the library) as presentation forms (U+FE8D … U+FE94), and שלום (peace) with points.
    expect(storedVisually('ﺔﺒﺘﻜﻤﻟﺍ')).toBe(true);
    expect(storedVisually('ﺍﻟﻤﻜﺘﺒﺔ')).toBe(false);
    expect(storedVisually('םוֹלשָׁ')).toBe(true);
    expect(storedVisually('שָׁלוֹם')).toBe(false);
    expect(storedVisually('ﺔﺒﺘﻜﻤﻟﺍ'.normalize('NFKC'))).toBe(true);
  });

  it('skips runs inside ReversedChars and runs under an element with alt (ActualText) that is not a Figure', () => {
    const p = clone(cap('rtl-reversed'));
    for (const r of p.runs) if (/[א-ת]/.test(r.text)) r.tags = ['ReversedChars'];
    expect(only(p)).toEqual([]);
    expect(classesOf(only(cap('lang-span')))).toEqual([]);
  });
});

describe('AC-44: language', () => {
  it('lang-missing.pdf: one language fault, a warning, from the text\'s script and the language in force', () => {
    const f = only(cap('lang-missing'));
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ class: 'language', kind: 'file', severity: 'warning', intended: 'سلام' });
    expect(only(cap('lang-span'))).toEqual([]);
    expect(only(cap('good-multilang'))).toEqual([]);
  });

  it('CR-7: with no language in the structure tree there is none in force: no script is compared, no language fault, and "Not covered" says so (D-120); an unknown language is not judged', () => {
    // lang-missing declares en in its catalog as well, which payloadVersion 1 does not carry: only the tree's lang counts.
    expect(findFaults(cap('lang-missing')).notCovered).toEqual([]);
    const p = clone(cap('lang-missing'));
    const doc = p.structTrees[0].tree!.k[0] as StructNode;
    delete doc.lang;
    const f = findFaults(p);
    expect(f.faults).toEqual([]);
    expect(f.notCovered).toEqual([NO_TREE_LANGUAGE]);
    expect(NO_TREE_LANGUAGE).toContain('the file declares no language in its structure tree');
    // A span with its own lang under a tree that declares none is still judged against that lang.
    const q = clone(cap('rtl-reversed'));
    expect(findFaults(q).notCovered).toEqual([NO_TREE_LANGUAGE]);
    q.runs.find((r) => r.text === 'םלוע םולש')!.text = 'Hello world';
    expect(classesOf(only(q))).toContain('language');
    // basic, roles and the untagged file: the same entry, and no language fault.
    expect(findFaults(cap('basic')).notCovered).toEqual([NO_TREE_LANGUAGE]);
    expect(classesOf(only(cap('roles')))).not.toContain('language');
    expect(findFaults({ ...cap('basic'), tagged: false }).notCovered).toEqual([]);
    doc.lang = 'xx';
    expect(only(p)).toEqual([]);
    expect(findFaults(p).notCovered).toEqual([]);
    expect(scriptsOfLanguage('sr-Latn')).toEqual(['Latin']);
    expect(scriptsOfLanguage('he')).toEqual(['Hebrew']);
    expect(scriptsOfLanguage('zz-Qaaa')).toBeNull();
    expect(scriptOf('Hello world שלום')).toBe('Latin');
    expect(scriptOf('123')).toBeNull();
  });
});

describe('AC-45: table', () => {
  it('table-shape.pdf: one table fault, an error, "no header cell"; good-table.pdf: none', () => {
    const f = only(cap('table-shape'));
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ class: 'table', kind: 'file', severity: 'error', heard: 'table, 3 rows, 2 columns', intended: 'table, 3 rows, 2 columns, no header cell' });
    expect(only(cap('good-table'))).toEqual([]);
  });

  it('headers that do not fit the cells: a cell naming no header cell, a header row narrower than the table', () => {
    const p = clone(cap('basic'));
    const table = (p.structTrees[0].tree!.k[0] as StructNode).k[2] as StructNode;
    const rows = table.k as StructNode[];
    (rows[1].k[0] as StructNode).headers = ['nope'];
    const intended = buildIntended(p);
    expect(tableProblem(intended, intended.elements.find((e) => e.role === 'Table')!)).toMatch(/names a header/);
    const q = clone(cap('basic'));
    const rowsQ = ((q.structTrees[0].tree!.k[0] as StructNode).k[2] as StructNode).k as StructNode[];
    rowsQ[0].k = [rowsQ[0].k[0]];
    const iq = buildIntended(q);
    expect(tableProblem(iq, iq.elements.find((e) => e.role === 'Table')!)).toBe('the header row covers 1 of 2 columns');
    // Spans count: a header spanning two columns fits.
    ((rowsQ[0].k[0]) as StructNode).colSpan = 2;
    const ir = buildIntended(q);
    expect(tableProblem(ir, ir.elements.find((e) => e.role === 'Table')!)).toBeNull();
  });
});

describe('AC-46: repeated-text', () => {
  it('repeated-title.pdf: one repeated-text fault, a warning, with the repeated text; the capture shows it heard twice', () => {
    const f = only(cap('repeated-title'));
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ class: 'repeated-text', kind: 'file', severity: 'warning', intended: 'Annual report 2026', heard: 'heading level 1: Annual report 2026' });
    const golden = fs.readFileSync('test/golden/repeated-title.transcript.txt', 'utf8');
    expect(golden).toContain('heading level 1: Annual report 2026\n');
    expect(golden).toContain('Text:\nAnnual report 2026\n');
  });
});

describe('AC-47: known-good files', () => {
  it.each(['good-table', 'good-lists', 'good-figures', 'good-rtl', 'good-multilang'])('%s: no counted fault of any class, though its elements are heard without their text', (name) => {
    const p = cap(name);
    expect(buildTranscript(p).noTagText).toBe(true);
    expect(only(p)).toEqual([]);
  });

  it('the other committed captures give only the faults their files carry', () => {
    for (const n of ['basic', 'table-3x2', 'lang-span', 'multi-page']) expect(only(cap(n)), n).toEqual([]);
    expect(classesOf(only(cap('roles')))).toEqual(['missing-alt']);
  });

  it('a PDF with no tags has nothing to compare: faults are null, not an empty list, and no note is added (the report says it once; R4.1-4)', () => {
    const p = { ...clone(cap('basic')), tagged: false };
    expect(findFaults(p)).toMatchObject({ faults: null, notes: [] });
    expect(NO_TAGS_TO_COMPARE).toMatch(/no tags/);
  });
});

describe('R4.1-3: names that are also object properties', () => {
  it('constructor, __proto__ and toString as a language, a structure type or a heard role neither throw nor give a fault (D-98)', () => {
    for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      const asLang = clone(cap('basic'));
      (asLang.structTrees[0].tree!.k[0] as StructNode).lang = name;
      expect(() => buildResult(asLang, buildTranscript(asLang), 'x.pdf'), `lang ${name}`).not.toThrow();
      expect(classesOf(only(asLang)), `lang ${name}`).toEqual([]);
      expect(scriptsOfLanguage(name), name).toBeNull();
      expect(scriptsOfLanguage(`${name}-Latn`), name).toEqual(['Latin']);

      const asRole = clone(cap('basic'));
      const p = (asRole.structTrees[0].tree!.k[0] as StructNode).k.find((k) => (k as StructNode).r === 'P') as StructNode;
      p.r = name;
      expect(ariaRole({ r: name, k: [] }, []), name).toBeNull();
      const f = only(asRole);
      expect(f.every((x) => typeof x.intended === 'string' && typeof x.heard === 'string'), `role ${name}`).toBe(true);
      expect(classesOf(f).filter((c) => c !== 'heard-differs'), `role ${name}`).toEqual([]);

      const heardRole = clone(cap('basic'));
      heardRole.heard.find((h) => h.r === 'paragraph')!.r = name;
      expect(() => buildTranscript(heardRole), `heard role ${name}`).not.toThrow();
      expect(() => buildResult(heardRole, buildTranscript(heardRole), 'x.pdf'), `heard role ${name}`).not.toThrow();
    }
  });
});

describe('AC-48: keys and the multiset comparison', () => {
  it('a key is the class, the role and the first 60 characters of the element\'s text, or of the nearest heading before it; never the page', () => {
    const f = only(cap('no-alt'))[0];
    expect(f.key).toBe('missing-alt|Figure|Visitors by month');
    expect(faultKey('table', 'Table', 'x'.repeat(80))).toBe(`table|Table|${'x'.repeat(60)}`);
    // The same figure moved to page 2 keeps its key.
    const moved = onTwoPages(cap('no-alt'));
    const g = only(moved).find((x) => x.class === 'missing-alt')!;
    expect(g.page).toBe(2);
    expect(g.key).toBe(f.key);
  });

  it('a baseline with one figure without alt text and a run with two (two-figures-no-alt): exactly one new fault', () => {
    const base = only(cap('no-alt'));
    const run = only(cap('two-figures-no-alt'));
    expect(run.filter((x) => x.class === 'missing-alt')).toHaveLength(2);
    const c = compareFaults(base, run);
    expect(c.new).toHaveLength(1);
    expect(c.unchanged).toHaveLength(1);
    expect(c.fixed).toHaveLength(0);
    expect(compareFaults(run, base)).toMatchObject({ new: [], fixed: [{ class: 'missing-alt' }] });
  });
});

describe('AC-50: the fault-class data', () => {
  it('each of the eight classes has a plain-words title, a kind, a severity and a "why it matters" sentence; no class the engine uses is missing', () => {
    const data = classes as Record<string, { title: string; kind: string; severity: string; why: string }>;
    expect(Object.keys(data).sort()).toEqual([...CLASS_ORDER].sort());
    expect(CLASS_ORDER).toHaveLength(8);
    for (const [k, c] of Object.entries(data)) {
      expect(c.title, k).toMatch(/^[A-Z][a-z -]+$/);
      expect(['file', 'reading'], k).toContain(c.kind);
      expect(['error', 'warning'], k).toContain(c.severity);
      expect(c.why, k).toMatch(/^[A-Z].+\.$/);
    }
    const used = [...fs.readFileSync('src/core/faults.ts', 'utf8').matchAll(/fault\('([a-z-]+)'/g)].map((m) => m[1]);
    expect(new Set(used)).toEqual(new Set(CLASS_ORDER));
    expect(data['missing-alt'].kind).toBe('file');
    expect(data['reading-order'].kind).toBe('reading');
    expect(data['heard-differs'].kind).toBe('reading');
    expect(data.language.severity).toBe('warning');
    expect(data['repeated-text'].severity).toBe('warning');
  });

  it('the files are src/core/data/fault-classes.json and src/core/data/quirks.json; quirks.json names the pinned pair (its entries are milestone 5\'s, test/quirks.test.ts)', () => {
    expect(fs.existsSync('src/core/data/fault-classes.json')).toBe(true);
    expect(quirks.viewer).toEqual({ pdfjs: '6.5.438', chromium: '158.0.8127.36' });
  });

  it('no sentence and no recorded sample says pdf.js reads a line backwards; none blames a file for the viewer giving no tag its text', () => {
    const texts = [...Object.values(classes).map((c) => c.why), ...quirks.entries.flatMap((e) => [e.title, e.pattern])];
    for (const f of fs.readdirSync('src/samples').filter((x) => x.endsWith('.json'))) texts.push(fs.readFileSync(`src/samples/${f}`, 'utf8'));
    for (const t of texts) {
      expect(t).not.toMatch(/backward/i);
      expect(t).not.toMatch(/pdf\.js[^.]*(reverses|reads[^.]*wrong)/i);
    }
    // Where a sentence describes a heard element, it says the element is heard first and its words follow as plain text.
    for (const c of Object.values(classes)) {
      if (/heard first|without its text|no tag/i.test(c.why)) expect(c.why).toMatch(/heard first[^.]*words follow as plain text/);
    }
    expect(classes['heard-differs'].why).toMatch(/is heard first and its words follow as plain text; that alone is never counted/);
  });
});

describe('the whole pass grows linearly with the input (compared at two sizes, not timed against a limit)', () => {
  it('four times the paragraphs, each with a lost word and a word in another script, takes well under sixteen times as long', () => {
    // Every other paragraph loses a word in the heard text (one hunk each) and every third is Hebrew under English (a language fault each).
    const make = (n: number) => synthetic(n, (i) => (i % 3 ? `alpha ${i} beta` : `שלום ${i}`), (i) => (i % 3 ? (i % 2 ? `alpha ${i}` : `alpha ${i} beta`) : `שלום ${i}`), 50);
    const once = (p: Payload) => {
      const s0 = performance.now();
      findFaults(p);
      return performance.now() - s0;
    };
    const small = make(1200);
    const large = make(4800);
    const fs1 = findFaults(small).faults ?? [];
    expect(fs1.filter((f) => f.class === 'heard-differs').length).toBeGreaterThan(300);
    expect(fs1.filter((f) => f.class === 'language').length).toBeGreaterThan(300);
    expect(findFaults(large).notes).toEqual([]);
    // Best of five, small and large in turn, so a burst of load on the host falls on both (Manager's M6 note 5).
    // Linear is 4, quadratic 16: the bound of 10 tells them apart with room for a loaded host.
    let s = Infinity;
    let l = Infinity;
    for (let k = 0; k < 5; k++) {
      s = Math.min(s, once(small));
      l = Math.min(l, once(large));
    }
    expect(l / s).toBeLessThan(10);
  }, 60_000);
});

describe('words', () => {
  it('tokens join a segment that holds a right-to-left word, whatever its order; clip and firstWords', () => {
    expect(tokens(words('a b c')).map((t) => t.text)).toEqual(['a', 'b', 'c']);
    // Without segments the list is one segment, so a right-to-left word makes all of it one span, edges included.
    expect(tokens(words('a שלום עולם b')).map((t) => t.text)).toEqual(['a שלום עולם b']);
    expect(tokens(words('םלוע םולש'))[0].key).toBe(tokens(words('שלום עולם'))[0].key);
    expect(rtlKey('ab')).toBe('ab');
    expect(clip('abc', 60)).toBe('abc');
    expect(firstWords('one two three four five')).toBe('one two three four');
  });

  it('D-116: a span is a whole segment that holds a right-to-left word, edge words included, and it stops at the segment\'s end', () => {
    /** Tokens of segments given as strings, one segment each. */
    const t = (...segs: string[]) => {
      const ws = segs.flatMap((x) => words(x));
      const ss = segs.flatMap((x, k) => words(x).map(() => k));
      return tokens(ws, ss);
    };
    expect(t('a b', 'שלום 2024 עולם', 'c d').map((x) => x.text)).toEqual(['a', 'b', 'שלום 2024 עולם', 'c', 'd']);
    expect(t('שלום 2024').map((x) => x.text)).toEqual(['שלום 2024']);
    expect(t('2024 עולם', 'שלום').map((x) => x.text)).toEqual(['2024 עולם', 'שלום']);
    // Both orders of a segment give one key, edges and long left-to-right groups included; a changed number does not.
    expect(t('םלוע 2024 םולש')[0].key).toBe(t('שלום 2024 עולם')[0].key);
    expect(t('2024 םלוע םולש')[0].key).toBe(t('שלום עולם 2024')[0].key);
    expect(t('םלוע a b c d e f g h םולש')[0].key).toBe(t('שלום a b c d e f g h עולם')[0].key);
    expect(t('םלוע 2024 םולש')[0].key).not.toBe(t('שלום 2025 עולם')[0].key);
    expect(t('מחיר 15 שקל')[0].key).not.toBe(t('מחיר 51 שקל')[0].key);
    // One glyph per string: each glyph is its own segment, so its own span.
    expect(t(...'שלום').map((x) => x.text)).toEqual(['ש', 'ל', 'ו', 'ם']);
    expect(wordKey('םולש')).toBe(wordKey('שלום'));
    expect(wordKey('Acme')).toBe('Acme');
  });
});

// ---- Synthetic captures ------------------------------------------------------------

/**
 * A capture with n paragraphs, `perPage` to a page: the intended text `text(i)`, the heard text `heardText(i)`
 * (the same by default), each in its own block.
 */
function synthetic(n: number, text: (i: number) => string, heardText = text, perPage = n): Payload {
  const base = cap('basic');
  const pages = Math.max(1, Math.ceil(n / perPage));
  const heard: HeardRecord[] = [];
  const runs: Run[] = [];
  const structTrees: Payload['structTrees'] = [];
  for (let pg = 1; pg <= pages; pg++) {
    const k: StructNode[] = [];
    const root: HeardRecord = { p: pg, i: 'root', r: 'RootWebArea', c: [] };
    heard.push(root);
    const from = (pg - 1) * perPage;
    const to = Math.min(n, from + perPage);
    for (let i = from; i < to; i++) {
      k.push({ r: 'P', k: [{ t: 'content', id: `p10R_mc${i}` } as unknown as StructNode] });
      runs.push({ p: pg, mcid: i, tag: 'P', tags: [], text: text(i) });
      heard.push({ p: pg, i: `e${i}`, r: 'paragraph', c: [] }, { p: pg, i: `g${i}`, r: 'generic', c: [`t${i}`] }, { p: pg, i: `t${i}`, r: 'StaticText', n: heardText(i), c: [] });
      root.c.push(`e${i}`);
    }
    for (let i = from; i < to; i++) root.c.push(`g${i}`);
    structTrees.push({ p: pg, tree: { r: 'Root', k: [{ r: 'Document', lang: 'en', k }] } });
  }
  return { ...base, heard, runs, structTrees, file: { ...base.file, pages, pagesRead: pages } };
}

/** Splits each heard paragraph of a synthetic() capture into two text-layer lines, as pdf.js does for a paragraph of two lines. */
function twoLinesEach(p: Payload): Payload {
  const heard: HeardRecord[] = [];
  const root = new Map<number, HeardRecord>();
  for (const h of p.heard) {
    if (h.r === 'StaticText' || h.r === 'generic') continue;
    const copy = h.r === 'RootWebArea' ? { ...h, c: [] } : h;
    if (h.r === 'RootWebArea') root.set(h.p, copy);
    heard.push(copy);
  }
  for (const h of p.heard) {
    if (h.r === 'RootWebArea') for (const c of h.c) if (c.startsWith('e')) root.get(h.p)!.c.push(c);
  }
  for (const h of p.heard) {
    if (h.r !== 'StaticText') continue;
    const ws = (h.n ?? '').split(' ');
    const halves = [ws.slice(0, Math.ceil(ws.length / 2)), ws.slice(Math.ceil(ws.length / 2))];
    halves.forEach((part, k) => {
      const id = `${h.i}-${k}`;
      heard.push({ p: h.p, i: `g${id}`, r: 'generic', c: [id] }, { p: h.p, i: id, r: 'StaticText', n: part.join(' '), c: [] });
      root.get(h.p)!.c.push(`g${id}`);
    });
  }
  return { ...p, heard };
}

/** Adds a heard text block to page 1 of a capture. */
function addHeardText(p: Payload, text: string): void {
  const root = p.heard.find((h) => h.r === 'RootWebArea')!;
  p.heard.push({ p: 1, i: 'xg', r: 'generic', c: ['xt'] }, { p: 1, i: 'xt', r: 'StaticText', n: text, c: [] });
  root.c.push('xg');
}

/** no-alt.pdf split over two pages: the heading and first paragraph on page 1, the figure and the rest on page 2. */
function onTwoPages(p: Payload): Payload {
  const q = clone(p);
  const doc = q.structTrees[0].tree!.k[0] as StructNode;
  const first: StructNode = { ...doc, k: doc.k.slice(0, 2) };
  const second: StructNode = { ...doc, k: doc.k.slice(2) };
  q.structTrees = [
    { p: 1, tree: { r: 'Root', k: [first] } },
    { p: 2, tree: { r: 'Root', k: [second] } },
  ];
  q.runs = q.runs.map((r) => (r.mcid !== null && r.mcid >= 2 ? { ...r, p: 2 } : r));
  q.heard = q.heard.map((h) => ({ ...h }));
  q.file = { ...q.file, pages: 2, pagesRead: 2 };
  return q;
}
