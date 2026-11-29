/**
 * The transcript grammar (SPEC section 4, CR-4): AC-29, AC-30, AC-31 and the
 * engine half of AC-32, on the committed captures in test/captures/ (recorded
 * with the pinned viewer pair; the image test captures them again, AC-28 and
 * AC-32). The golden files in test/golden/ are the grammar and change only by
 * a change request.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkPayload, type HeardRecord, type Payload, type StructNode } from '../src/core/payload';
import { buildTranscript, findLines, languageSpans, structureLines, textLines, topLanguage, transcriptText, withLanguages } from '../src/core/transcript';

const capture = (name: string): Payload => checkPayload(JSON.parse(fs.readFileSync(`test/captures/${name}.json`, 'utf8')));
const golden = (name: string) => fs.readFileSync(`test/golden/${name}.transcript.txt`, 'utf8');
const text = (name: string) => transcriptText(buildTranscript(capture(name)).lines);

describe('AC-29: roles.pdf, both layers, nothing joined', () => {
  it('equals the golden file roles.transcript.txt exactly', () => {
    expect(text('roles')).toBe(golden('roles'));
  });

  it('announces each element as the heard tree gives it: with no heard name, no text', () => {
    const lines = text('roles').split('\n');
    // Headings 1 to 3, the list of three bullets, the paragraph with its link, the two figures.
    expect(lines.filter((l) => l.startsWith('heading level'))).toEqual(['heading level 1', 'heading level 2', 'heading level 3', 'heading level 2']);
    expect(lines.slice(lines.indexOf('list, 3 items'), lines.indexOf('end of list') + 1)).toEqual(['list, 3 items', 'bullet', 'bullet', 'bullet', 'end of list']);
    expect(lines).toContain('link: https://example.org/project');
    expect(lines).toContain('figure: A bar chart of the two values');
    expect(lines).toContain('figure, no description');
    // The words follow as their own lines, in the text part.
    const t = lines.indexOf('Text:');
    expect(lines.indexOf('Roles in a tagged PDF')).toBeGreaterThan(t);
    expect(lines.indexOf('First item')).toBeGreaterThan(t);
    // No structure line carries words the viewer did not give it.
    for (const l of lines.slice(0, t)) expect(l).not.toMatch(/Roles in|First item|Alpha|the project page/);
  });

  it('a viewer pair that names its elements gives the joined lines with no change to the grammar', () => {
    const p = capture('basic');
    const joined = p.heard.map((h) => (h.r === 'heading' ? { ...h, n: 'Quarterly sales' } : h.r === 'cell' && h.owns?.[0] === 'p10R_mc4' ? { ...h, n: 'North' } : h));
    const lines = transcriptText(buildTranscript({ ...p, heard: joined }).lines).split('\n');
    expect(lines).toContain('heading level 1: Quarterly sales');
    expect(lines).toContain('row 2 column 1: North');
    expect(lines).toContain('row 2 column 2');
  });
});

describe('AC-30: table-3x2.pdf', () => {
  it('announces "table, 3 rows, 2 columns", the header cells, each data cell by row and column, and "end of table", as in its golden file', () => {
    expect(text('table-3x2')).toBe(golden('table-3x2'));
    const lines = text('table-3x2').split('\n');
    const a = lines.indexOf('table, 3 rows, 2 columns');
    expect(lines.slice(a, a + 8)).toEqual([
      'table, 3 rows, 2 columns',
      'column header, row 1 column 1',
      'column header, row 1 column 2',
      'row 2 column 1',
      'row 2 column 2',
      'row 3 column 1',
      'row 3 column 2',
      'end of table',
    ]);
    // The cells' text follows in the text lines.
    expect(lines.slice(lines.indexOf('Text:'))).toEqual(expect.arrayContaining(['Day', 'Hours', 'Monday', '9 to 5']));
  });
});

describe('AC-31: lang-span.pdf', () => {
  it('has "[language: ar]" before the text line with the Arabic words and "[language: en]" after it, as in its golden file', () => {
    expect(text('lang-span')).toBe(golden('lang-span'));
    const lines = text('lang-span').split('\n');
    const at = lines.indexOf('سلام');
    expect(lines[at - 1]).toBe('[language: ar]');
    expect(lines[at + 1]).toBe('[language: en]');
  });

  it('reads the language from the structure tree (the heard records hold none) and finds the line by the words of part 2', () => {
    const p = capture('lang-span');
    expect(p.heard.some((h) => JSON.stringify(h).includes('"lang"'))).toBe(false);
    // The Arabic run is stored in visual order; the heard line is in logical order.
    expect(p.runs.find((r) => r.tag === 'Span')?.text).toBe('مالس');
    // Without the structure tree's lang there is no language line.
    const noLang = JSON.parse(JSON.stringify(p.structTrees).replace('"lang":"ar",', '')) as Payload['structTrees'];
    expect(transcriptText(buildTranscript({ ...p, structTrees: noLang }).lines)).not.toContain('[language: ar]');
  });
});

describe('AC-32 (engine): the same transcript on every call', () => {
  it('gives the same sha256 for each of the five fixtures on every call', () => {
    for (const n of ['roles', 'table-3x2', 'lang-span', 'multi-page', 'good-table']) {
      const a = createHash('sha256').update(text(n)).digest('hex');
      const b = createHash('sha256').update(text(n)).digest('hex');
      expect(b, n).toBe(a);
      expect(text(n), n).toBe(golden(n));
    }
  });

  it('gives each line its page: multi-page.pdf has three pages of structure and text', () => {
    const t = buildTranscript(capture('multi-page'));
    expect(t.lines.filter((l) => l.text === 'Structure:').map((l) => l.page)).toEqual([1, 2, 3]);
    expect(t.lines.find((l) => l.text === 'Part 3')?.page).toBe(3);
    expect(t.lines.map((l) => l.n)).toEqual(t.lines.map((_, k) => k + 1));
  });
});

describe('the note above the transcript (section 4)', () => {
  it('is wanted when a heard element carries owns and no name, and not otherwise', () => {
    const p = capture('basic');
    expect(buildTranscript(p).noTagText).toBe(true);
    const named = p.heard.map((h) => (h.owns ? { ...h, n: 'words' } : h));
    expect(buildTranscript({ ...p, heard: named }).noTagText).toBe(false);
    const noOwns = p.heard.map(({ owns: _o, ...h }) => h as HeardRecord);
    expect(buildTranscript({ ...p, heard: noOwns }).noTagText).toBe(false);
  });
});

// ---- The grammar's parts on small hand-made trees ----

const rec = (i: string, r: string, c: string[] = [], more: Partial<HeardRecord> = {}): HeardRecord => ({ p: 1, i, r, c, ...more });
const page = (...rs: HeardRecord[]) => new Map(rs.map((r) => [r.i, r]));

describe('structure lines', () => {
  it('names elements only when heard, counts items and cells, and walks through ignored and generic nodes', () => {
    const nodes = page(
      rec('root', 'RootWebArea', ['ig']),
      rec('ig', 'none', ['h', 'h0', 'l', 'li', 't', 'q', 'grp', 'missing', 'st'], { g: 1 }),
      rec('h', 'heading', [], { pr: { level: 2 }, n: '  Two   words ' }),
      rec('h0', 'heading', []),
      rec('l', 'list', ['g1', 'li2']),
      rec('g1', 'generic', ['li1']),
      rec('li1', 'listitem', ['inner'], { n: 'first' }),
      rec('inner', 'paragraph', []),
      rec('li2', 'listitem', []),
      rec('li', 'listitem', []),
      rec('t', 'table', ['rg']),
      rec('rg', 'rowgroup', ['r1', 'r2']),
      rec('r1', 'row', ['c1', 'c2', 'c3']),
      rec('c1', 'columnheader', []),
      rec('c2', 'rowheader', [], { n: 'R' }),
      rec('c3', 'cell', []),
      rec('r2', 'row', ['c4']),
      rec('c4', 'cell', []),
      rec('q', 'blockquote', [], { n: 'quoted' }),
      rec('grp', 'group', ['lnk']),
      rec('lnk', 'link', []),
      rec('st', 'StaticText', [], { n: 'not a structure line' }),
    );
    expect(structureLines(nodes, 'root')).toEqual([
      'heading level 2: Two words',
      'heading',
      'list, 2 items',
      'bullet: first',
      'paragraph',
      'bullet',
      'end of list',
      'bullet',
      'table, 2 rows, 3 columns',
      'column header, row 1 column 1',
      'row header, row 1 column 2: R',
      'row 1 column 3',
      'row 2 column 1',
      'end of table',
      'block quote: quoted',
      'link',
    ]);
  });

  it('says 1 item, 1 row, 1 column in the singular, and visits a node only once', () => {
    const nodes = page(rec('root', 'RootWebArea', ['l', 'l', 't']), rec('l', 'list', ['i']), rec('i', 'listitem', []), rec('t', 'table', ['r']), rec('r', 'row', ['c']), rec('c', 'cell', ['c']));
    expect(structureLines(nodes, 'root')).toEqual(['list, 1 item', 'bullet', 'end of list', 'table, 1 row, 1 column', 'row 1 column 1', 'end of table']);
  });
});

describe('text lines', () => {
  it('joins the pieces of a block, collapses whitespace, leaves out empty blocks and ignored text, and breaks a block at anything else', () => {
    const nodes = page(
      rec('root', 'RootWebArea', ['b1', 'b2', 'b3', 'b4']),
      rec('b1', 'generic', ['s1', 's2', 's3']),
      rec('s1', 'StaticText', ['box'], { n: 'Two' }),
      rec('box', 'InlineTextBox', [], { n: 'Two' }),
      rec('s2', 'StaticText', [], { n: '   ' }),
      rec('s3', 'StaticText', [], { n: 'words' }),
      rec('b2', 'generic', ['s4']),
      rec('s4', 'StaticText', [], { n: ' ' }),
      rec('b3', 'generic', ['s5', 'mid', 's6']),
      rec('s5', 'StaticText', [], { n: 'before' }),
      rec('mid', 'generic', ['s7']),
      rec('s7', 'StaticText', [], { n: 'inside' }),
      rec('s6', 'StaticText', [], { n: 'after' }),
      rec('b4', 'generic', ['s8']),
      rec('s8', 'StaticText', [], { n: 'hidden', g: 1 }),
    );
    expect(textLines(nodes, 'root')).toEqual(['Two words', 'before', 'inside', 'after']);
  });
});

describe('languages', () => {
  const el = (r: string, k: StructNode['k'], lang?: string): StructNode => ({ r, k, ...(lang ? { lang } : {}) });
  const mc = (n: number) => ({ t: 'content', id: `p10R_mc${n}` });

  it('takes the document language from the top of the tree only', () => {
    expect(topLanguage(el('Root', [el('Document', [], 'en')]))).toBe('en');
    expect(topLanguage(el('Root', [el('Document', [el('Sect', [], 'fr')])]))).toBe('fr');
    expect(topLanguage(el('Root', [el('Document', [el('P', [], 'ar'), el('P', [])])]))).toBeNull();
    expect(topLanguage(el('Root', [el('P', [], 'ar')]))).toBeNull();
    expect(topLanguage(null)).toBeNull();
  });

  it('finds spans that change the language, with their content ids, nested spans too', () => {
    const tree = el('Root', [el('Document', [el('P', [mc(0), el('Span', [mc(1), el('Span', [mc(2)], 'he'), null], 'ar')]), el('P', [mc(3)], 'en'), { t: 'annotation', id: 'x' }], 'en')]);
    expect(languageSpans(tree, 'en')).toEqual([
      { lang: 'ar', previous: 'en', mcids: [1, 2] },
      { lang: 'he', previous: 'ar', mcids: [2] },
    ]);
    expect(languageSpans(null, 'en')).toEqual([]);
  });

  it('finds a span\'s lines by its words, stored or reversed, and over several lines', () => {
    const lines = ['A heading', 'one two', 'three', 'four'];
    expect(findLines(lines, ['two', 'three'])).toEqual([1, 2]);
    expect(findLines(lines, ['owt'])).toEqual([1, 1]);
    expect(findLines(lines, ['absent'])).toBeNull();
    expect(findLines(lines, [])).toBeNull();
    expect(findLines(lines, ['A'], 1)).toBeNull();
  });

  it('places the language lines, falls back to the document language, and skips a span whose words are not heard', () => {
    const runs = [
      { p: 1, mcid: 1, tag: 'Span', tags: [], text: 'two' },
      { p: 1, mcid: 5, tag: 'Span', tags: [], text: 'missing' },
    ];
    const out = withLanguages(
      ['one', 'two', 'three'],
      [
        { lang: 'fr', previous: null, mcids: [1] },
        { lang: 'de', previous: 'en', mcids: [5] },
      ],
      runs,
      'en',
    );
    expect(out).toEqual(['one', '[language: fr]', 'two', '[language: en]', 'three']);
    expect(withLanguages(['x'], [{ lang: 'fr', previous: null, mcids: [1] }], [{ p: 1, mcid: 1, tag: null, tags: [], text: 'x' }], null)).toEqual(['[language: fr]', 'x', '[language: not declared]']);
    expect(withLanguages(['x'], [], [], null)).toEqual(['x']);
  });
});

describe('a capture with gaps', () => {
  it('still gives every page its two headings when a page has no heard records, and a root found without RootWebArea', () => {
    const p = capture('basic');
    const t = buildTranscript({ ...p, file: { ...p.file, pagesRead: 2 }, structTrees: [] });
    expect(t.lines.map((l) => l.text).slice(0, 2)).toEqual(['Document language: not declared', 'Structure:']);
    expect(t.lines.filter((l) => l.page === 2).map((l) => l.text)).toEqual(['Structure:', 'Text:']);
    const noRoot = buildTranscript({ ...p, heard: [rec('x', 'generic', ['h']), rec('h', 'heading', [], { pr: { level: 1 } })] });
    expect(noRoot.lines.map((l) => l.text)).toContain('heading level 1');
  });
});
