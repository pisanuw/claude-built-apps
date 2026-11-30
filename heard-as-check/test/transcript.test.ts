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
import { buildTranscript, edgeAt, fold, LANG_WINDOW, languageSpans, structureLines, textLines, topLanguage, transcriptText, unplacedNote, withLanguages } from '../src/core/transcript';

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
    expect(buildTranscript(p).languagesUnplaced).toBe(0);
    // A span whose words are not in the heard text: no language line, and counted (R3.1-2).
    const unheard = buildTranscript({ ...p, runs: p.runs.map((r) => (r.tag === 'Span' ? { ...r, text: 'xyz' } : r)) });
    expect(transcriptText(unheard.lines)).not.toContain('[language: ar]');
    expect(unheard.languagesUnplaced).toBe(1);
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

describe('R3.1-3: what a list, a table or a row holds besides its items, rows and cells', () => {
  it('announces a caption in a table where it stands', () => {
    const nodes = page(rec('root', 'RootWebArea', ['t']), rec('t', 'table', ['cap', 'r1', 'r2']), rec('cap', 'caption', [], { n: 'Sales' }), rec('r1', 'row', ['h1']), rec('h1', 'columnheader', []), rec('r2', 'row', ['c1']), rec('c1', 'cell', []));
    expect(structureLines(nodes, 'root')).toEqual(['table, 2 rows, 1 column', 'caption: Sales', 'column header, row 1 column 1', 'row 2 column 1', 'end of table']);
  });

  it('announces a list placed directly in a list, and a figure in a list, in their places', () => {
    const nested = page(rec('root', 'RootWebArea', ['l']), rec('l', 'list', ['i1', 'l2']), rec('i1', 'listitem', []), rec('l2', 'list', ['i2', 'i3']), rec('i2', 'listitem', []), rec('i3', 'listitem', []));
    expect(structureLines(nested, 'root')).toEqual(['list, 1 item', 'bullet', 'list, 2 items', 'bullet', 'bullet', 'end of list', 'end of list']);
    const fig = page(rec('root', 'RootWebArea', ['l']), rec('l', 'list', ['i1', 'f']), rec('i1', 'listitem', []), rec('f', 'figure', [], { n: 'Logo' }));
    expect(structureLines(fig, 'root')).toEqual(['list, 1 item', 'bullet', 'figure: Logo', 'end of list']);
  });

  it('keeps something other than a cell inside a row in its place, without counting it as a column', () => {
    const nodes = page(rec('root', 'RootWebArea', ['t']), rec('t', 'table', ['r']), rec('r', 'row', ['c1', 'n', 'c2']), rec('c1', 'cell', []), rec('n', 'note', [], { n: 'see below' }), rec('c2', 'cell', []));
    expect(structureLines(nodes, 'root')).toEqual(['table, 1 row, 2 columns', 'row 1 column 1', 'note: see below', 'row 1 column 2', 'end of table']);
  });

  it('leaves the transcripts that had no such children byte for byte as they were (their golden files)', () => {
    for (const n of ['roles', 'table-3x2', 'basic', 'good-table', 'multi-page']) expect(text(n), n).toBe(golden(n));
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

  /** A page whose drawn text is `drawn` (one run each, in order); the runs named in `span` carry the span's marked-content id 9. */
  const page = (drawn: string[], span: number[]) => drawn.map((text, k) => ({ p: 1, mcid: span.includes(k) ? 9 : k, tag: null, tags: [], text }));
  const one = (lang: string) => [{ lang, previous: 'en', mcids: [9] }];

  it('R3.1-1: a span is found by its whole text at word edges, not by one word an earlier line shares', () => {
    expect(withLanguages(['I have a cat', 'She said a la playa', 'End.'], one('es'), page(['I have a cat', 'She said', 'a la playa', 'End.'], [2]), 'en').lines).toEqual([
      'I have a cat',
      '[language: es]',
      'She said a la playa',
      '[language: en]',
      'End.',
    ]);
    // French "on" is not English "no" reversed: only right-to-left text is matched reversed.
    expect(withLanguages(['There is no way', 'Il dit: on y va', 'End.'], one('fr'), page(['There is no way', 'Il dit:', 'on y va', 'End.'], [2]), 'en').lines).toEqual([
      'There is no way',
      '[language: fr]',
      'Il dit: on y va',
      '[language: en]',
      'End.',
    ]);
    // "a" is not found inside "cat".
    expect(withLanguages(['cat', 'a'], one('es'), page(['cat', 'a'], [1]), 'en').lines).toEqual(['cat', '[language: es]', 'a', '[language: en]']);
    // A span of one common word: the match nearest its place in the drawn text wins.
    expect(withLanguages(['a b', 'x a'], one('es'), page(['a b', 'x', 'a'], [2]), 'en').lines).toEqual(['a b', '[language: es]', 'x a', '[language: en]']);
  });

  it('R3.1-2: a word drawn by two show-text strings, or words spaced by offsets, are still found', () => {
    const lines = ['The Arabic word', 'سلام', 'means peace.'];
    const want = ['The Arabic word', '[language: ar]', 'سلام', '[language: en]', 'means peace.'];
    // The stored (visual-order) word split in two strings of one marked-content sequence, and of two.
    expect(withLanguages(lines, one('ar'), page(['The Arabic word', 'ما', 'لس', 'means peace.'], [1, 2]), 'en').lines).toEqual(want);
    const twoIds = [{ p: 1, mcid: 0, tag: null, tags: [], text: 'The Arabic word' }, { p: 1, mcid: 4, tag: null, tags: [], text: 'ما' }, { p: 1, mcid: 5, tag: null, tags: [], text: 'لس' }];
    expect(withLanguages(lines, [{ lang: 'ar', previous: 'en', mcids: [4, 5] }], twoIds, 'en').lines).toEqual(want);
    expect(withLanguages(['Intro', 'hola mundo', 'End'], one('es'), page(['Intro', 'holamundo', 'End'], [1]), 'en').lines).toEqual(['Intro', '[language: es]', 'hola mundo', '[language: en]', 'End']);
  });

  it('keeps what the old rule got right: one word in visual order, two Hebrew words in visual order, a span over two lines', () => {
    expect(withLanguages(['The Arabic word', 'سلام', 'means peace.'], one('ar'), page(['The Arabic word', 'مالس', 'means peace.'], [1]), 'en').lines).toEqual([
      'The Arabic word',
      '[language: ar]',
      'سلام',
      '[language: en]',
      'means peace.',
    ]);
    expect(withLanguages(['Before', 'שלום עולם', 'After'], one('he'), page(['Before', 'םלוע םולש', 'After'], [1]), 'en').lines).toEqual(['Before', '[language: he]', 'שלום עולם', '[language: en]', 'After']);
    expect(withLanguages(['A heading', 'one two', 'three', 'four'], one('fr'), page(['A heading', 'one', 'two three', 'four'], [2]), 'en').lines).toEqual([
      'A heading',
      '[language: fr]',
      'one two',
      'three',
      '[language: en]',
      'four',
    ]);
  });

  it('counts a span whose words are not heard, places nothing for it, and falls back to the document language', () => {
    const r = withLanguages(['one', 'two', 'three'], [{ lang: 'fr', previous: null, mcids: [1] }, { lang: 'de', previous: 'en', mcids: [5] }, { lang: 'it', previous: 'en', mcids: [7] }], [
      { p: 1, mcid: 1, tag: 'Span', tags: [], text: 'two' },
      { p: 1, mcid: 5, tag: 'Span', tags: [], text: 'missing' },
    ], 'en');
    // mcid 7 has no run at all: nothing to look for, so not counted.
    expect(r).toEqual({ lines: ['one', '[language: fr]', 'two', '[language: en]', 'three'], unplaced: 1 });
    expect(withLanguages(['x'], [{ lang: 'fr', previous: null, mcids: [1] }], [{ p: 1, mcid: 1, tag: null, tags: [], text: 'x' }], null).lines).toEqual(['[language: fr]', 'x', '[language: none in the structure tree]']);
    expect(withLanguages(['x'], [], [], null)).toEqual({ lines: ['x'], unplaced: 0 });
    expect(unplacedNote(0)).toBeNull();
    expect(unplacedNote(1)).toMatch(/^The structure tree marks 1 change of language whose words were not found/);
    expect(unplacedNote(3)).toMatch(/marks 3 changes of language/);
  });

  it('looks beyond the window from the last match when the expected place is far off', () => {
    const filler = 'z'.repeat(LANG_WINDOW + 100);
    // The span is drawn after the filler but heard before it (another reading order).
    expect(withLanguages(['target', filler], one('es'), page([filler, 'target'], [1]), 'en').lines).toEqual(['[language: es]', 'target', '[language: en]', filler]);
  });

  it('R3.2-1: a span inside Chinese, Japanese or Thai text is placed: a change of script, and each character of a script without spaces, is an edge', () => {
    const at = (lines: string[], lang: string, drawn: string[], span: number[]) => withLanguages(lines, one(lang), page(drawn, span), 'ja');
    expect(at(['これはPDFファイルです。', '終わり'], 'en', ['これは', 'PDF', 'ファイルです。', '終わり'], [1])).toEqual({ lines: ['[language: en]', 'これはPDFファイルです。', '[language: en]', '終わり'], unplaced: 0 });
    expect(at(['我喜欢Python编程。', '结束'], 'en', ['我喜欢', 'Python', '编程。', '结束'], [1]).unplaced).toBe(0);
    expect(at(['ฉันชอบPythonมาก', 'จบ'], 'en', ['ฉันชอบ', 'Python', 'มาก', 'จบ'], [1]).lines).toEqual(['[language: en]', 'ฉันชอบPythonมาก', '[language: en]', 'จบ']);
    expect(at(['日本語の中に中文があります', '終'], 'zh', ['日本語の中に', '中文', 'があります', '終'], [1]).lines).toEqual(['[language: zh]', '日本語の中に中文があります', '[language: en]', '終']);
    // The control the old rule got right: a spaced sentence around a Japanese word.
    expect(withLanguages(['He said こんにちは to me.', 'End'], one('ja'), page(['He said', 'こんにちは', 'to me.', 'End'], [1]), 'en').lines).toEqual(['[language: ja]', 'He said こんにちは to me.', '[language: en]', 'End']);
    // A script change alone is an edge in spaced scripts too: Greek in Latin with no space.
    expect(withLanguages(['xyzλόγοςabc'], one('el'), page(['xyz', 'λόγος', 'abc'], [1]), 'en').unplaced).toBe(0);
  });

  it('R3.2-1 (round 3): a Latin term right after the long-vowel mark "ー" or a kana repeat mark is placed (Script_Extensions, D-105)', () => {
    const at = (lines: string[], drawn: string[]) => withLanguages(lines, one('en'), page(drawn, [1]), 'ja');
    expect(at(['ユーザーIDを入力', '終'], ['ユーザー', 'ID', 'を入力', '終'])).toEqual({ lines: ['[language: en]', 'ユーザーIDを入力', '[language: en]', '終'], unplaced: 0 });
    expect(at(['データーPDFです', '終'], ['データー', 'PDF', 'です', '終']).unplaced).toBe(0);
    // Halfwidth "ｰ" folds to "ー" (NFKC); the heard text keeps the halfwidth forms.
    expect(at(['ﾕｰｻﾞｰIDを入力', '終'], ['ﾕｰｻﾞｰ', 'ID', 'を入力', '終']).unplaced).toBe(0);
    // A kana repeat mark (U+3031) before a Latin term.
    expect(at(['か〱OKです', '終'], ['か〱', 'OK', 'です', '終']).unplaced).toBe(0);
    expect(edgeAt({ text: 'ーI', gap: [true, false] }, 1)).toBe(true);
    // The control the round-2 rule already got right: no "ー" before the term.
    expect(at(['データPDFです', '終'], ['データ', 'PDF', 'です', '終']).unplaced).toBe(0);
    // Punctuation that names Han in its Script_Extensions was an edge already, and stays one; letters of other scripts are untouched.
    expect(edgeAt({ text: '。A', gap: [true, false] }, 1)).toBe(true);
    expect(edgeAt({ text: 'ab', gap: [true, false] }, 1)).toBe(false);
  });

  it('R3.2-1 keeps what the edge rule got right: "a" is not inside "cat", Latin words inside Latin words are not edges, French "on" is not "no"', () => {
    expect(withLanguages(['cat'], one('es'), page(['cat'], []).concat([{ p: 1, mcid: 9, tag: null, tags: [], text: 'a' }]), 'en')).toEqual({ lines: ['cat'], unplaced: 1 });
    expect(withLanguages(['There is no way'], one('fr'), page(['There is no way'], []).concat([{ p: 1, mcid: 9, tag: null, tags: [], text: 'on' }]), 'en').unplaced).toBe(1);
    // Digits beside letters, and a combining mark, are no edge.
    expect(edgeAt({ text: 'abc1', gap: [true, false, false, false] }, 3)).toBe(false);
    expect(edgeAt({ text: 'éa', gap: [true, false, false] }, 1)).toBe(false);
    expect(edgeAt({ text: 'aב', gap: [true, false] }, 1)).toBe(true);
  });

  it('R3.2-1: presentation forms and ligatures in the drawn text equal the heard letters (NFKC)', () => {
    // The drawn Arabic lam-alef ligature (U+FEFB) and a drawn "ﬁ" ligature.
    expect(withLanguages(['قال لا', 'End'], one('ar'), page(['قال ', 'ﻻ', 'End'], [1]), 'en').lines).toEqual(['[language: ar]', 'قال لا', '[language: en]', 'End']);
    expect(withLanguages(['The word fine', 'End'], one('fr'), page(['The word', 'ﬁne', 'End'], [1]), 'en').unplaced).toBe(0);
    expect(fold('ﬁ ne\u00a0x')).toBe('finex');
  });

  it('R3.3-1: an Arabic span in visual order holding a lam-alef ligature is placed: the drawn text is reversed before it is folded (D-106)', () => {
    // pdf.js reverses a right-to-left chunk and leaves U+FE70 to U+FEFF unfolded: the heard text keeps the ligature, in logical order.
    expect(withLanguages(['قال سﻼم', 'End'], one('ar'), page(['قال ', 'مﻼس', 'End'], [1]), 'en')).toEqual({ lines: ['[language: ar]', 'قال سﻼم', '[language: en]', 'End'], unplaced: 0 });
    // A fully shaped word in visual order, ligature included.
    expect(withLanguages(['قال سلام', 'End'], one('ar'), page(['قال ', 'ﻢﻼﺳ', 'End'], [1]), 'en').unplaced).toBe(0);
    // Beside them, what already held: a lone ligature, Hebrew in visual order with punctuation, and a span stored in logical order.
    expect(withLanguages(['قال لا', 'End'], one('ar'), page(['قال ', 'ﻻ', 'End'], [1]), 'en').unplaced).toBe(0);
    expect(withLanguages(['Before', 'שלום!', 'After'], one('he'), page(['Before', '!םולש', 'After'], [1]), 'en').lines).toEqual(['Before', '[language: he]', 'שלום!', '[language: en]', 'After']);
    expect(withLanguages(['قال سلام', 'End'], one('ar'), page(['قال ', 'سلام', 'End'], [1]), 'en').unplaced).toBe(0);
  });

  it('R3.3-2: no edge inside one character: before a mark, or between the halves of a letter outside the basic plane (D-107)', () => {
    expect(edgeAt({ text: 'กั', gap: [true, false] }, 1)).toBe(false);
    expect(edgeAt({ text: '𞤀𞤁', gap: [true, false, false, false] }, 2)).toBe(false);
    expect(edgeAt({ text: '𞤀𞤁', gap: [true, false, false, false] }, 1)).toBe(false);
    const thai = (heard: string) => withLanguages([heard], one('th'), page(['xx'], []).concat([{ p: 1, mcid: 9, tag: null, tags: [], text: 'ก' }]), 'en').unplaced;
    expect(thai('xx กัน yy')).toBe(1);
    expect(thai('xx ก yy')).toBe(0);
    const adlam = (heard: string) => withLanguages([heard], one('ff'), page(['xx'], []).concat([{ p: 1, mcid: 9, tag: null, tags: [], text: '𞤀' }]), 'en').unplaced;
    expect(adlam('xx 𞤀𞤁𞤂 yy')).toBe(1);
    expect(adlam('xx 𞤀 yy')).toBe(0);
    // Beside them, what already held: a Thai consonant before another consonant is an edge, a gap before a letter outside the basic plane is one, "é" stays whole.
    expect(edgeAt({ text: 'กน', gap: [true, false] }, 1)).toBe(true);
    expect(edgeAt({ text: 'a𞤀', gap: [true, true, false] }, 1)).toBe(true);
    expect(edgeAt({ text: 'e\u0301a', gap: [true, false, false] }, 1)).toBe(false);
  });

  it('R3.2-3: the fallback after the last match also runs when the expected place is far behind it', () => {
    const filler = 'z'.repeat(5000);
    const runs = [
      { p: 1, mcid: 2, tag: null, tags: [], text: 'Hola amigos' },
      { p: 1, mcid: 0, tag: null, tags: [], text: filler },
      { p: 1, mcid: 1, tag: null, tags: [], text: 'Bonjour' },
    ];
    const spans = [{ lang: 'fr', previous: 'en', mcids: [1] }, { lang: 'es', previous: 'en', mcids: [2] }];
    expect(withLanguages([filler, 'Bonjour', 'Hola amigos'], spans, runs, 'en')).toEqual({
      lines: [filler, '[language: fr]', 'Bonjour', '[language: en]', '[language: es]', 'Hola amigos', '[language: en]'],
      unplaced: 0,
    });
  });

  it('R3.1-11: the work grows linearly: twice the spans and lines take about twice the steps', () => {
    const steps = (n: number) => {
      const lines = Array.from({ length: 5 * n }, (_, k) => `line number ${k} of the page`);
      const spans = Array.from({ length: n }, (_, k) => ({ lang: 'fr', previous: 'en', mcids: [100000 + k] }));
      const runs = [...lines.map((text, k) => ({ p: 1, mcid: k, tag: null, tags: [], text })), ...spans.map((s, k) => ({ p: 1, mcid: s.mcids[0], tag: null, tags: [], text: `absent${k}` }))];
      const stats = { steps: 0 };
      const r = withLanguages(lines, spans, runs, 'en', stats);
      expect(r.unplaced).toBe(n);
      return stats.steps;
    };
    const a = steps(1000);
    const b = steps(2000);
    const c = steps(4000);
    expect(b / a).toBeLessThan(2.3);
    expect(c / b).toBeLessThan(2.3);
  });
});

describe('a capture with gaps', () => {
  it('still gives every page its two headings when a page has no heard records, and a root found without RootWebArea', () => {
    const p = capture('basic');
    const t = buildTranscript({ ...p, file: { ...p.file, pagesRead: 2 }, structTrees: [] });
    expect(t.lines.map((l) => l.text).slice(0, 2)).toEqual(['Language in the structure tree: none', 'Structure:']);
    expect(t.lines.filter((l) => l.page === 2).map((l) => l.text)).toEqual(['Structure:', 'Text:']);
    const noRoot = buildTranscript({ ...p, heard: [rec('x', 'generic', ['h']), rec('h', 'heading', [], { pr: { level: 1 } })] });
    expect(noRoot.lines.map((l) => l.text)).toContain('heading level 1');
  });
});
