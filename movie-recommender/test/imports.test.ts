/**
 * Reading a viewing-history file (src/core/imports.ts), with invented files only (spec/netflix-format.md describes
 * the real ones without a title): AC-38 (the CSV, its refusals, and growth from 4,000 to 20,000 rows), AC-39 and AC-40
 * (season markers, series names with colons), AC-41 and AC-43 (the search rounds and the matching rule), AC-42 (the
 * summary adds up), AC-44 (the batches saved), AC-46 (Prime Video's columns, found through a Map, and profiles).
 */
import { describe, expect, it } from 'vitest';
import {
  analyze, decodeFile, EMPTY_FILE, ImportRefusal, ImportRun, isNumberWord, MAX_FILE_BYTES, netflixEntries, NO_TITLE, NOT_UTF8, parseCsv,
  primeColumns, primeEntries, primeProfiles, seriesName, summary, TOO_LARGE, toSave, type ImportItem, type SearchFn,
} from '../src/core/imports';
import type { Media, TitleItem } from '../src/core/title';

const refusal = (f: () => unknown): string => {
  try {
    f();
  } catch (e) {
    if (e instanceof ImportRefusal) return e.message;
    throw e;
  }
  return 'no refusal';
};
const enc = (s: string) => new TextEncoder().encode(s);
/** A Netflix file: header Title,Date and quoted rows, newest first, with invented titles. */
const netflix = (titles: string[], eol = '\n') => ['Title,Date', ...titles.map((t, i) => `"${t.replace(/"/g, '""')}","${(i % 12) + 1}/${(i % 28) + 1}/26"`)].join(eol) + eol;
const item = (media: Media, id: number, name: string, year: number | null = 2001, originalName = name): TitleItem =>
  ({ media, id, name, originalName, year, poster: null, language: 'en', genreIds: [], voteCount: 10 });

describe('AC-38: the file', () => {
  it('reads UTF-8 with or without a byte order mark, and refuses a Windows-1252 file with the message', () => {
    expect(decodeFile(enc('Title,Date\n"Café Nights","3/7/26"\n'))).toBe('Title,Date\n"Café Nights","3/7/26"\n');
    expect(decodeFile(new Uint8Array([0xef, 0xbb, 0xbf, ...enc('Title,Date\n')]))).toBe('Title,Date\n');
    // "Café" as Windows-1252 writes it: é is the single byte 0xE9
    const cp1252 = new Uint8Array([...enc('Title,Date\n"Caf'), 0xe9, ...enc('","3/7/26"\n')]);
    expect(refusal(() => decodeFile(cp1252))).toBe(NOT_UTF8);
    expect(refusal(() => decodeFile(new Uint8Array(MAX_FILE_BYTES + 1)))).toBe(TOO_LARGE);
    expect(decodeFile(new Uint8Array(MAX_FILE_BYTES).fill(32)).length).toBe(MAX_FILE_BYTES);
  });

  it('parses quoted fields with commas, colons, quotes and accents, LF, CRLF or CR, and drops blank lines', () => {
    const text = 'Title,Date\r\n"Harbour, Part One: The ""Long"" Night","1/2/26"\r\n\r\n"Ñandú: Season 1: Año","1/3/26"\r"Plain, Title",1/4/26\n"Last Row","1/5/26"';
    expect(parseCsv(text)).toEqual([['Title', 'Date'], ['Harbour, Part One: The "Long" Night', '1/2/26'], ['Ñandú: Season 1: Año', '1/3/26'], ['Plain, Title', '1/4/26'], ['Last Row', '1/5/26']]);
    expect(parseCsv('\uFEFFTitle,Date\n"A","1/1/26"\n')).toEqual([['Title', 'Date'], ['A', '1/1/26']]);
    expect(parseCsv(netflix(['A', 'B'], '\r\n'))).toEqual(parseCsv(netflix(['A', 'B'], '\n')));
    expect(parseCsv('a,,b\n,\n')).toEqual([['a', '', 'b'], ['', '']]);
  });

  it('refuses more than 50,000 rows, and a file without a Title column, saying what was expected', () => {
    const rows = (n: number) => `Title,Date\n${'"X","1/1/26"\n'.repeat(n)}`;
    expect(parseCsv(rows(50_000))).toHaveLength(50_001);
    expect(refusal(() => parseCsv(rows(50_001)))).toBe(TOO_LARGE);
    expect(refusal(() => netflixEntries(parseCsv('Name,Date\n"A","1/1/26"\n')))).toBe(NO_TITLE);
    expect(refusal(() => netflixEntries([]))).toBe(EMPTY_FILE);
    expect(netflixEntries(parseCsv('Date, title \n1/1/26,"A"\n'))).toEqual([{ title: 'A' }]);
    expect(TOO_LARGE).toMatch(/5 MB and 50,000 rows/);
    expect(NO_TITLE).toMatch(/Title,Date/);
  });

  it('parses a made-up file of 20,000 rows (about 2 MB) in at most 8 times the time of one of 4,000 (best of five)', () => {
    const file = (n: number) => {
      const titles: string[] = [];
      for (let i = 0; i < n; i++) {
        const s = i % 4;
        titles.push(s === 0 ? `Invented Film Number ${i} of the Long Made-Up Catalogue: A Subtitle That Goes On for Some Words` : `Invented Series Called Number ${i % 250}: Season ${(i % 9) + 1}: The Made-Up Episode Called ${i} With a Longer Name`);
      }
      return netflix(titles);
    };
    const big = file(20_000);
    const small = file(4_000);
    expect(big.length).toBeGreaterThan(1_800_000);
    expect(big.length).toBeLessThan(2_600_000);
    const best = (text: string) => {
      let t = Infinity;
      for (let k = 0; k < 5; k++) {
        const t0 = performance.now();
        analyze(netflixEntries(parseCsv(text)));
        t = Math.min(t, performance.now() - t0);
      }
      return t;
    };
    best(small);
    const ts = best(small);
    const tb = best(big);
    expect(tb).toBeLessThanOrEqual(8 * Math.max(ts, 1));
    expect(analyze(netflixEntries(parseCsv(big))).rows).toBe(20_000);
  });
});

describe('AC-39, AC-40: season markers and series names', () => {
  it('cuts at each kind of marker, after the first part and before the last', () => {
    const cases: [string, string | null][] = [
      ['Harbour Lights: Season 2: The Quiet One', 'Harbour Lights'],
      ['Harbour Lights: season two: The Quiet One', 'Harbour Lights'],
      ['Harbour Lights: Series 3: Chapter One: Name', 'Harbour Lights'],
      ['Harbour Lights: Part IV: Name', 'Harbour Lights'],
      ['Harbour Lights: Volume 12: Name', 'Harbour Lights'],
      ['Harbour Lights: Chapter One: Name', 'Harbour Lights'],
      ['Harbour Lights: Collection twenty: Name', 'Harbour Lights'],
      ['Harbour Lights: Book xix: Name', 'Harbour Lights'],
      ['Harbour Lights: Episode 7: Name', 'Harbour Lights'],
      ['Harbour Lights: S10: Lisbon: Name', 'Harbour Lights'],
      ['Harbour Lights: Limited Series: Name', 'Harbour Lights'],
      ['Harbour Lights: Harbour Lights 3: Name', 'Harbour Lights'],
      ['Harbour Lights: harbour  lights iii: Name', 'Harbour Lights'],
      // AC-40: a series name keeps its own colons; a country version is its own series
      ['Star Orchard: Spin-off: Season 1: Name', 'Star Orchard: Spin-off'],
      ['Star Orchard: Norway: Season 1: Name', 'Star Orchard: Norway'],
      // not a marker: the last part, the first part, no number, a number word past twenty, a word not in the list
      ['Harbour Lights: Part Two', null],
      ['Season 2: Harbour: Name', null],
      ['Harbour Lights: Season: Name', null],
      ['Harbour Lights: Season twentyone: Name', null],
      ['Harbour Lights: Round 2: Name', null],
      ['Harbour Lights: Harbour 3: Name', null],
      ['Plain Title', null],
      ['A: B', null],
    ];
    for (const [title, name] of cases) expect([title, seriesName(title)]).toEqual([title, name]);
    expect(['12', 'xiv', 'twenty', 'one'].every(isNumberWord)).toBe(true);
    expect(['', 'iiii', 'xl', 'twentyone', '12345', 'a'].some(isNumberWord)).toBe(false);
  });

  it('joins episodes into one series across case and marker spelling, counts repeated rows once, and skips empty rows (AC-42)', () => {
    const a = analyze(netflixEntries(parseCsv(netflix([
      'Harbour Lights: Season 1: Arrival', 'harbour lights: S1: Arrival', 'HARBOUR LIGHTS: Season 1: Departure', 'Harbour Lights: Series 2: Storm',
      'Star Orchard: Norway: Season 1: Fjord', 'Star Orchard: Season 1: Fjord', ' : ', '', ' ', '  :  :  ', 'The Lantern Keeper', 'The Lantern Keeper',
    ]))));
    expect(a.rows).toBe(12);
    expect(a.broken).toBe(4);
    expect(a.marked.map((g) => [g.name, g.rows, g.titles.size])).toEqual([['Harbour Lights', 4, 3], ['Star Orchard: Norway', 1, 1], ['Star Orchard', 1, 1]]);
    expect(a.plain).toEqual([{ title: 'The Lantern Keeper', rows: 2 }]);
  });
});

/** A made-up search: answers from a table of invented results by kind and name; records every call. */
function fakeSearch(table: Record<string, TitleItem[]>, calls: [Media, string[]][] = []): SearchFn {
  return async (kind, names) => {
    calls.push([kind, names]);
    return names.map((n) => table[`${kind}|${n}`] ?? []);
  };
}

describe('AC-41, AC-43: the search rounds and the matching rule', () => {
  const file = [
    'Harbour Lights: Season 1: Arrival', 'Harbour Lights: Season 1: Departure',
    'Quill Street: The First', 'Quill Street: The Second', // no marker, two rows share the words before a colon, a series
    'Paper Kite: Night', 'Paper Kite: Day', // the same shape, but no series of that name: films
    'Velvet Road: Episode Nine', // a single row whose full title is no film, but whose first part is a series
    'Brass Bell: The Return', // a film with a subtitle
    'Dunmore: Season 2: Rain', // marked, but no series of that name: searched as a film by the full title
    'Twin Moons', // two results of that name: "Which one?"
    'Nowhere Film', // none
    'Star Orchard: Norway: Season 1: Fjord', // a country version TMDB does not know: never replaced by "Star Orchard"
  ];
  const table: Record<string, TitleItem[]> = {
    'tv|Harbour Lights': [item('tv', 1, 'Harbour Lights'), item('tv', 2, 'Harbour Lights Again')],
    'tv|Quill Street': [item('tv', 3, 'Quill Street')],
    'tv|Paper Kite': [item('tv', 4, 'Paper Kites')],
    'movie|Paper Kite: Night': [item('movie', 5, 'Paper Kite: Night')],
    'movie|Paper Kite: Day': [item('movie', 6, 'paper kite - day')],
    'tv|Velvet Road': [item('tv', 7, 'Velvet Road')],
    'movie|Brass Bell: The Return': [item('movie', 8, 'Brass Bell: The Return')],
    'movie|Dunmore: Season 2: Rain': [item('movie', 9, 'Dunmore: Season 2: Rain')],
    'movie|Twin Moons': [item('movie', 10, 'Twin Moons', 1984), item('movie', 11, 'Twin Moons', 2019), item('movie', 12, 'Twin Moons Rising')],
    'tv|Star Orchard: Norway': [item('tv', 13, 'Star Orchard')],
    'movie|Star Orchard: Norway: Season 1: Fjord': [],
  };

  it('matches by exactly one result of its kind with the same name, asks "Which one?" with years, and "An episode of <series>, or not?"', async () => {
    const calls: [Media, string[]][] = [];
    const run = new ImportRun(analyze(netflixEntries(parseCsv(netflix(file))))) ;
    expect(await run.run(fakeSearch(table, calls))).toBe(true);
    const by = (name: string) => run.items.find((i) => i.name === name)!;
    expect(by('Harbour Lights')).toMatchObject({ kind: 'tv', state: 'matched', episodes: 2, rows: 2, match: { id: 1 } });
    expect(by('Quill Street')).toMatchObject({ kind: 'tv', state: 'matched', episodes: 2, rows: 2, match: { id: 3 } });
    expect(by('Paper Kite: Night')).toMatchObject({ kind: 'movie', state: 'matched', match: { id: 5 } });
    expect(by('Paper Kite: Day')).toMatchObject({ state: 'matched', match: { id: 6 } });
    expect(by('Velvet Road: Episode Nine')).toMatchObject({ state: 'episode', series: { id: 7 } });
    expect(by('Brass Bell: The Return')).toMatchObject({ state: 'matched', match: { id: 8 } });
    expect(by('Dunmore: Season 2: Rain')).toMatchObject({ kind: 'movie', state: 'matched', match: { id: 9 } });
    expect(by('Twin Moons')).toMatchObject({ state: 'choose', choices: [{ id: 10, year: 1984 }, { id: 11, year: 2019 }] });
    expect(by('Nowhere Film')).toMatchObject({ state: 'not_found', match: null });
    expect(by('Star Orchard: Norway: Season 1: Fjord')).toMatchObject({ state: 'not_found', match: null });
    expect(run.items.some((i) => i.match?.id === 13)).toBe(false);
    // the names: only titles, of one kind a call, never more than 20
    for (const [, names] of calls) expect(names.length).toBeLessThanOrEqual(20);
    expect(calls.flatMap(([k, n]) => n.map((x) => `${k}|${x}`)).sort()).toEqual([
      'movie|Brass Bell: The Return', 'movie|Dunmore: Season 2: Rain', 'movie|Nowhere Film', 'movie|Paper Kite: Day', 'movie|Paper Kite: Night',
      'movie|Star Orchard: Norway: Season 1: Fjord', 'movie|Twin Moons', 'movie|Velvet Road: Episode Nine',
      'tv|Dunmore', 'tv|Harbour Lights', 'tv|Paper Kite', 'tv|Quill Street', 'tv|Star Orchard: Norway', 'tv|Velvet Road',
    ].sort());
    const s = summary(run.analysis, run.items);
    expect(s).toEqual({ films: 4, series: 4, check: 2, notFound: 2, skipped: 0, total: 12, ticked: 6 });
    expect(s.films + s.series + s.check + s.notFound + s.skipped).toBe(s.total);
  });

  it('R3.1-6: one title on two rows that no film has the name of becomes the series of its first part (AC-41), with 1 episode', async () => {
    const calls: [Media, string[]][] = [];
    const run = new ImportRun(analyze(netflixEntries(parseCsv(netflix(['Copper Bay: Pilot', 'Copper Bay: Pilot', 'Lone Kite: Dawn'])))));
    await run.run(fakeSearch({ 'tv|Copper Bay': [item('tv', 31, 'Copper Bay')] }, calls));
    expect(run.items.find((i) => i.name === 'Copper Bay')).toMatchObject({ kind: 'tv', state: 'matched', rows: 2, episodes: 1, match: { id: 31 } });
    expect(calls.flatMap(([k, n]) => n.map((x) => `${k}|${x}`))).toContain('tv|Copper Bay');
    // two such series: "Which one?" between them
    const two = new ImportRun(analyze(netflixEntries(parseCsv(netflix(['Copper Bay: Pilot', 'Copper Bay: Pilot'])))));
    await two.run(fakeSearch({ 'tv|Copper Bay': [item('tv', 31, 'Copper Bay', 1990), item('tv', 32, 'Copper Bay', 2020)] }));
    expect(two.items).toEqual([expect.objectContaining({ kind: 'tv', state: 'choose', rows: 2, episodes: 1 })]);
  });

  it('R3.1-6, round 2: a colon film watched over two evenings stays the film, searched as a film first (D-84)', async () => {
    const table = { 'movie|Brightwater: The Long Night': [item('movie', 41, 'Brightwater: The Long Night')], 'tv|Brightwater': [item('tv', 42, 'Brightwater')] };
    for (const rows of [1, 2]) {
      const calls: [Media, string[]][] = [];
      const run = new ImportRun(analyze(netflixEntries(parseCsv(netflix(Array(rows).fill('Brightwater: The Long Night'))))));
      await run.run(fakeSearch(table, calls));
      expect([rows, run.items]).toEqual([rows, [expect.objectContaining({ kind: 'movie', state: 'matched', rows, match: expect.objectContaining({ id: 41 }) })]]);
      expect(calls).toEqual([['movie', ['Brightwater: The Long Night']]]);
    }
    // with two series of that name the film still wins
    const two = new ImportRun(analyze(netflixEntries(parseCsv(netflix(['Brightwater: The Long Night', 'Brightwater: The Long Night'])))));
    await two.run(fakeSearch({ ...table, 'tv|Brightwater': [item('tv', 42, 'Brightwater'), item('tv', 43, 'Brightwater')] }));
    expect(two.items).toEqual([expect.objectContaining({ kind: 'movie', state: 'matched', match: expect.objectContaining({ id: 41 }) })]);
    // the nearest case of a real series: two different titles are still searched as the series first
    const calls: [Media, string[]][] = [];
    const series = new ImportRun(analyze(netflixEntries(parseCsv(netflix(['Brightwater: The Long Night', 'Brightwater: Dawn'])))));
    await series.run(fakeSearch(table, calls));
    expect(calls[0]).toEqual(['tv', ['Brightwater']]);
    expect(series.items).toEqual([expect.objectContaining({ kind: 'tv', state: 'matched', episodes: 2, rows: 2 })]);
  });

  it('goes on where a failed search stopped, and stops without another call when the page no longer wants it', async () => {
    const calls: [Media, string[]][] = [];
    const names = Array.from({ length: 45 }, (_, i) => `Invented Film ${i}`);
    const run = new ImportRun(analyze(netflixEntries(parseCsv(netflix(names)))));
    let fail = true;
    const search: SearchFn = async (kind, n) => {
      calls.push([kind, n]);
      if (calls.length === 2 && fail) throw new Error('lost');
      return n.map(() => []);
    };
    const seen: string[] = [];
    await expect(run.run(search, () => seen.push(`${run.done} of ${run.total}`))).rejects.toThrow('lost');
    expect([run.done, run.total]).toEqual([20, 45]);
    expect(seen).toContain('20 of 45');
    fail = false;
    calls.length = 0;
    expect(await run.run(search)).toBe(true);
    // the 20 names answered before are not asked again
    expect(calls.map(([, n]) => n.length)).toEqual([20, 5]);
    expect(run.items).toHaveLength(45);
    const stopped = new ImportRun(analyze(netflixEntries(parseCsv(netflix(names)))));
    let live = true;
    calls.length = 0;
    const once: SearchFn = async (k, n) => {
      live = false;
      return search(k, n);
    };
    expect(await stopped.run(once, undefined, () => live)).toBe(false);
    expect(calls).toHaveLength(1);
    expect(stopped.items).toEqual([]);
  });

  it('sends no name the function would refuse, and cuts a long one to 300 characters', async () => {
    const calls: [Media, string[]][] = [];
    const run = new ImportRun(analyze([{ title: '\u0000' }, { title: 'x'.repeat(400) }]));
    await run.run(fakeSearch({}, calls));
    expect(calls).toEqual([['movie', ['x'.repeat(300)]]]);
    expect(run.items.map((i) => i.state)).toEqual(['not_found', 'not_found']);
  });
});

describe('AC-44: what is saved', () => {
  const it0 = (over: Partial<ImportItem>): ImportItem => ({ n: 0, name: 'x', kind: 'movie', rows: 1, episodes: null, state: 'matched', match: item('movie', 1, 'x'), choices: [], series: null, tick: true, ...over });
  it('one item per ticked title, a title matched twice joined with its episodes added, in batches of 100', () => {
    const items = [
      it0({ match: item('tv', 5, 'Harbour'), episodes: 3 }), it0({ match: item('tv', 5, 'Harbour'), episodes: 4 }), it0({ match: item('movie', 6, 'Kite') }),
      it0({ match: item('movie', 7, 'Unticked'), tick: false }), it0({ state: 'not_found', match: null }), it0({ match: item('tv', 8, 'One'), episodes: null }),
    ];
    expect(toSave(items, 'netflix')).toEqual([[
      { media: 'tv', id: 5, source: 'netflix', episodes: 7, title: item('tv', 5, 'Harbour') },
      { media: 'movie', id: 6, source: 'netflix', episodes: null, title: item('movie', 6, 'Kite') },
      { media: 'tv', id: 8, source: 'netflix', episodes: 1, title: item('tv', 8, 'One') },
    ]]);
    const many = Array.from({ length: 250 }, (_, i) => it0({ match: item('movie', i + 1, `F${i}`) }));
    expect(toSave(many, 'prime').map((b) => b.length)).toEqual([100, 100, 50]);
    expect(toSave([it0({ match: item('tv', 9, 'Big'), episodes: 99_999 }), it0({ match: item('tv', 9, 'Big'), episodes: 5 })], 'netflix')[0][0].episodes).toBe(100_000);
  });
});

describe('AC-46: Prime Video\'s columns', () => {
  it('finds the title, series and profile columns by name, in any order, with case, spaces and underscores ignored', () => {
    expect(primeColumns(['Date Watched', 'video_title', 'SERIES TITLE', 'Profile Name', 'Extra'])).toEqual({ title: 1, series: 2, profile: 3 });
    expect(primeColumns(['Content Title', 'Show'])).toEqual({ title: 0, series: 1, profile: -1 });
    expect(primeColumns(['Title Name', 'Season_Title'])).toEqual({ title: 0, series: 1, profile: -1 });
    expect(primeColumns([' title '])).toEqual({ title: 0, series: -1, profile: -1 });
    // a header named like an object's built-in keys is no column, and breaks nothing (a Map, not an object literal)
    expect(primeColumns(['__proto__', 'constructor', 'toString', 'Name'])).toEqual({ title: -1, series: -1, profile: -1 });
  });

  it('counts several rows of one title and the episodes of one series once, and keeps only the profiles picked', () => {
    const rows = parseCsv('Profile,Series,Title,When\nP1,Copper Bay,Pilot,x\nP1,Copper Bay,Pilot,x\nP1,copper bay,Second,x\nP2,Copper Bay,Third,x\nP1,,Lone Film,x\nP1,,Lone Film,x\nP2,,Other Film,x\n');
    expect(primeProfiles(rows, 0)).toEqual([{ name: 'P1', rows: 5 }, { name: 'P2', rows: 2 }]);
    const cols = primeColumns(rows[0]);
    const mine = analyze(primeEntries(rows, cols, new Set(['P1'])));
    expect(mine.rows).toBe(5);
    expect(mine.marked.map((g) => [g.name, g.rows, g.titles.size])).toEqual([['Copper Bay', 3, 2]]);
    expect(mine.plain).toEqual([{ title: 'Lone Film', rows: 2 }]);
    const both = analyze(primeEntries(rows, cols, null));
    expect(both.rows).toBe(7);
    // a title column picked by hand, with no series column
    const picked = analyze(primeEntries(parseCsv('A,B\nx,Harbour: Season 1: One\ny,Harbour: Season 1: Two\n'), { title: 1, series: -1, profile: -1 }, null));
    expect(picked.marked.map((g) => [g.name, g.titles.size])).toEqual([['Harbour', 2]]);
  });
});
