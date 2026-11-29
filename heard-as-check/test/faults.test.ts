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
import { COMPARED_NOTE, cutLists, diff, hunks, MAX_COMPARED, STEP_FACTOR } from '../src/core/diff';
import { CLASS_ORDER, compareFaults, FAULT_CLASSES, faultKey, findFaults, MARKED_CONTENT_READ, NO_TAGS_TO_COMPARE, storedVisually, tableProblem, TOO_DIFFERENT, type Fault } from '../src/core/faults';
import { ariaRole, buildIntended } from '../src/core/intended';
import { checkPayload, type HeardRecord, type Payload, type Run, type StructNode } from '../src/core/payload';
import { buildTranscript, pagesOf, renderItem, structureItems, transcriptText } from '../src/core/transcript';
import { clip, firstWords, rtlKey, scriptOf, scriptsOfLanguage, tokens, words } from '../src/core/words';

const load = (file: string): Payload => checkPayload(JSON.parse(fs.readFileSync(file, 'utf8')));
const cap = (name: string) => load(`test/captures/${name}.json`);
const caseOf = (name: string) => load(`test/cases/${name}.json`);
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const only = (p: Payload) => findFaults(p).faults;
const classesOf = (fs_: Fault[]) => fs_.map((f) => f.class);

describe('AC-37: the intended reading', () => {
  it('follows the structure tree in order, each element joined to its text', () => {
    const r = buildIntended(cap('basic'));
    expect(r.lines.map((l) => l.text)).toEqual([
      'Document language: not declared',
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

  it('cuts lists over 5000 lines with "Compared the first 5000 lines."', () => {
    expect(COMPARED_NOTE).toBe('Compared the first 5000 lines.');
    const cut = cutLists([...a, 'x'], b);
    expect(cut.cut).toBe(true);
    expect(cut.a.length).toBe(MAX_COMPARED);
    expect(cutLists(a, b).cut).toBe(false);
    const big = synthetic(5001, (i) => `w${i}`);
    const f = findFaults(big);
    expect(f.notes).toContain(COMPARED_NOTE);
    expect(f.faults).toEqual([]);
    expect(findFaults(synthetic(5000, (i) => `w${i}`)).notes).not.toContain(COMPARED_NOTE);
  });

  it('reports two 5000-line texts that share nothing as one difference, within the budget', () => {
    const p = synthetic(5000, (i) => `w${i}`, (i) => `h${i}`);
    const f = findFaults(p);
    expect(f.notes).toContain(TOO_DIFFERENT);
    expect(f.faults.filter((x) => x.class === 'heard-differs')).toHaveLength(1);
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

describe('AC-41: untagged-content', () => {
  it('untagged-text.pdf: one untagged-content fault with that text and its page', () => {
    const f = only(cap('untagged-text'));
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ class: 'untagged-content', kind: 'file', severity: 'error', page: 1, heard: '9 to 5' });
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

  it('text pdf.js hides as an artifact is not untagged, though payloadVersion 1 loses the tag of /Artifact BMC (D-83, SI-7)', () => {
    const p = cap('good-lists');
    const footer = p.runs.find((r) => r.text === 'Page 1 of 1')!;
    expect(footer).toMatchObject({ mcid: null, tag: null, tags: [] });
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
    expect(classesOf(findFaults(noHeard).faults)).toContain('missing-alt');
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

  it('judges order inside one show-text string from the letters that only end (or only start) a word', () => {
    expect(storedVisually('םלוע םולש')).toBe(true);
    expect(storedVisually('שלום עולם')).toBe(false);
    expect(storedVisually('כלמ')).toBe(true); // מלך stored reversed: a non-final kaf ends it
    expect(storedVisually('ةسردم')).toBe(true); // مدرسة reversed
    expect(storedVisually('مدرسة')).toBe(false);
    expect(storedVisually('باتكلا')).toBe(true); // الكتاب reversed
    expect(storedVisually('الكتاب')).toBe(false);
    expect(storedVisually('Hello')).toBe(false);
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

  it('with no language in the structure tree, compares with the document\'s main script (SI-6, D-85); an unknown language is not judged', () => {
    const p = clone(cap('lang-missing'));
    const doc = p.structTrees[0].tree!.k[0] as StructNode;
    delete doc.lang;
    expect(classesOf(only(p))).toEqual(['language']);
    doc.lang = 'xx';
    expect(only(p)).toEqual([]);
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

  it('a PDF with no tags has nothing to compare', () => {
    const p = { ...clone(cap('basic')), tagged: false };
    expect(findFaults(p)).toMatchObject({ faults: [], notes: [NO_TAGS_TO_COMPARE] });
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

  it('the files are src/core/data/fault-classes.json and src/core/data/quirks.json; quirks.json names the pinned pair and has no entry before milestone 5', () => {
    expect(fs.existsSync('src/core/data/fault-classes.json')).toBe(true);
    expect(quirks.viewer).toEqual({ pdfjs: '6.5.438', chromium: '158.0.8127.36' });
    expect(quirks.entries).toEqual([]);
  });

  it('no sentence and no recorded sample says pdf.js reads a line backwards; none blames a file for the viewer giving no tag its text', () => {
    const texts = [...Object.values(classes).map((c) => c.why), quirks.status];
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
    const best = (p: Payload) => {
      let t = Infinity;
      for (let k = 0; k < 3; k++) {
        const s0 = performance.now();
        findFaults(p);
        t = Math.min(t, performance.now() - s0);
      }
      return t;
    };
    const small = make(1200);
    const large = make(4800);
    const fs1 = findFaults(small).faults;
    expect(fs1.filter((f) => f.class === 'heard-differs').length).toBeGreaterThan(300);
    expect(fs1.filter((f) => f.class === 'language').length).toBeGreaterThan(300);
    best(small);
    expect(findFaults(large).notes).toEqual([]);
    const ratio = best(large) / best(small);
    expect(ratio).toBeLessThan(8);
  }, 60_000);
});

describe('words', () => {
  it('tokens join a right-to-left run whatever its order; clip and firstWords', () => {
    expect(tokens(words('a שלום עולם b')).map((t) => t.text)).toEqual(['a', 'שלום עולם', 'b']);
    expect(tokens(words('םלוע םולש'))[0].key).toBe(tokens(words('שלום עולם'))[0].key);
    expect(rtlKey('ab')).toBe('ab');
    expect(clip('abc', 60)).toBe('abc');
    expect(firstWords('one two three four five')).toBe('one two three four');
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
