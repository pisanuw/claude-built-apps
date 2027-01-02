// @vitest-environment jsdom
/**
 * Milestone 3 on the page under jsdom, over the real supabase-js client, migrations 0001 to 0003 and the function's
 * handler with made-up TMDB answers (test/page-world.ts); every file and title is invented. AC-38 (the refusals on
 * screen 11), AC-41 to AC-44 (the review: Which one?, An episode of, Not found with its search box and Skip, the
 * summary, nothing written before "Mark as seen", every line can be unticked), AC-45 (what the requests carry),
 * AC-46 (Prime Video's column picker and profiles), AC-47 (episodes on the card), AC-48, AC-49 and AC-50 on the
 * card and in Your ratings, AC-20's import row, a title name that is markup shown as text, and the carried findings
 * R2.3-1, R2.3-3 (b), F2-1 and F2-2.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { button, click, closeWorlds, makeWorld, until, type PersonInfo, type World } from './page-world';
import { gate, namedResult } from './fake-tmdb';
import { MAX_FILE_BYTES, NO_TITLE, NOT_UTF8, TOO_LARGE } from '../src/core/imports';
import { episodesLine, T, togetherAsk, togetherNote } from '../src/core/words';
import { S, uid } from './db';

const A: PersonInfo = { id: uid(1), email: 'person.a@example.com', name: 'Person A' };
const B: PersonInfo = { id: uid(2), email: 'person.b@example.com', name: 'Person B' };
let w: World;

beforeEach(async () => {
  window.localStorage.clear();
  history.replaceState(null, '', '/#/import');
  w = await makeWorld();
  await w.rest.pair(A.id, B.id);
  w.people.push(A, B);
});
afterEach(closeWorlds);

const byKey = (k: string) => w.root.querySelector<HTMLElement>(`[data-key="${k}"]`);
const main = () => w.root.querySelector('main')!;
const title = (n: number, over: Record<string, unknown> = {}) => ({ name: `Stored ${n}`, originalName: `Stored ${n}`, year: 1990 + (n % 10), poster: null, language: 'en', genreIds: [], voteCount: 10, ...over });
const check = (k: string, on: boolean) => {
  const el = byKey(k) as HTMLInputElement;
  el.checked = on;
  el.dispatchEvent(new Event('change'));
};
const key = (k: string) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
const turns = async (n: number) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
const h2 = () => w.root.querySelector('.rating-card h2')?.textContent ?? null;
async function open(p: PersonInfo, hash = '#/import') {
  history.replaceState(null, '', `/${hash}`);
  w.app.start();
  await w.signIn(p);
}
/** Gives the file input a file, as a person choosing one does. */
function choose(file: File) {
  const input = byKey('import-file') as HTMLInputElement;
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change'));
}
const csv = (titles: string[]) => ['Title,Date', ...titles.map((t, i) => `"${t}","${(i % 9) + 1}/${(i % 20) + 1}/26"`)].join('\n') + '\n';
const fileOf = (text: string | Uint8Array, name = 'NetflixViewingHistory.csv') => new File([typeof text === 'string' ? text : (text.slice().buffer as ArrayBuffer)], name, { type: 'text/csv' });

/** The made-up search's answers: invented titles by kind and name. */
function searchTable(): void {
  w.tmdb.search = (media, q) => {
    const t: Record<string, unknown[]> = {
      'tv|Harbour Lights': [namedResult('tv', 501, 'Harbour Lights', 2011)],
      'movie|The Lantern Keeper': [namedResult('movie', 601, 'The Lantern Keeper', 1997)],
      'movie|Twin Moons': [namedResult('movie', 602, 'Twin Moons', 1984), namedResult('movie', 603, 'Twin Moons', 2019)],
      'tv|Velvet Road': [namedResult('tv', 502, 'Velvet Road', 2003)],
      'movie|Brass Bell': [namedResult('movie', 604, 'Brass Bell', 2008)],
      'movie|Paper Kite': [namedResult('movie', 605, 'Paper Kite', 2015)],
    };
    return t[`${media}|${q}`] ?? [];
  };
}
const FILE = ['Harbour Lights: Season 1: Arrival', 'Harbour Lights: Season 1: Departure', 'Harbour Lights: Season 2: Storm', 'The Lantern Keeper', 'Twin Moons', 'Velvet Road: Episode Nine', 'Nowhere Film', 'Brass Bell Returns', 'Paper Kite Again', ' : '];

describe('AC-38: the refusals on the import screen', () => {
  it('refuses a Windows-1252 file, a file over 5 MB (before reading it) and a file without a Title column, each with its message', async () => {
    await open(A);
    await until(() => !!byKey('import-file'), 'the file input');
    expect(w.text()).toContain('Choose a file');
    choose(fileOf(new Uint8Array([...new TextEncoder().encode('Title,Date\n"Caf'), 0xe9, ...new TextEncoder().encode('","3/7/26"\n')])));
    await until(() => w.text().includes(NOT_UTF8), 'the UTF-8 message');
    const big = { size: MAX_FILE_BYTES + 1, arrayBuffer: () => { throw new Error('must not be read'); } } as unknown as File;
    choose(big);
    await until(() => w.text().includes(TOO_LARGE), 'the size message');
    choose(fileOf('Name,Date\n"A","1/1/26"\n'));
    await until(() => w.text().includes(NO_TITLE), 'the Title message');
    expect(w.apiCalls.filter((c) => c.path === '/api/search')).toEqual([]);
  });
});

describe('AC-41 to AC-45, AC-48: a Netflix import', () => {
  it('finds, asks, lets every line be unticked, writes nothing before "Mark as seen", and sends only names and public details', async () => {
    searchTable();
    await open(A);
    await until(() => !!byKey('import-file'));
    choose(fileOf(csv(FILE)));
    await until(() => w.text().includes('Mark as seen'), 'the list to check');
    // the summary adds up to the file's rows (AC-42): 10 rows, 3 in a series, 1 film, 2 to check, 3 not found, 1 skipped
    expect([...w.root.querySelectorAll('.import-summary li')].map((l) => l.textContent)).toEqual([
      '10 rows in the file', '1 in films found', '3 in series found', '2 to check', '3 not found', '1 skipped (rows with no title, and any you skip)',
    ]);
    // AC-48: fewer than 50 titles matched
    expect(byKey('tap-more')!.getAttribute('href')).toBe('#/rate');
    expect(await w.marksOf(A.id)).toEqual([]);
    // Which one? with years
    expect(button(main(), 'Twin Moons (1984) · Film')).toBeTruthy();
    click(button(main(), 'Twin Moons (2019) · Film'));
    // An episode of <series>, or not?
    expect(w.text()).toContain('An episode of Velvet Road, or not?');
    click(byKey('ep-yes-' + w.root.querySelector('[data-key^="ep-yes-"]')!.getAttribute('data-key')!.slice(7)));
    // Not found: a search box, then a result picked; another skipped
    const brass = [...w.root.querySelectorAll('[data-item]')].find((li) => li.textContent?.includes('Brass Bell Returns'))!;
    const n = brass.getAttribute('data-item')!;
    const box = byKey(`find-${n}`) as HTMLInputElement;
    box.value = 'Brass Bell';
    box.dispatchEvent(new Event('input'));
    (box.closest('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await until(() => !!byKey(`found-${n}-0`), 'the search box\'s results');
    click(byKey(`found-${n}-0`));
    const nowhere = [...w.root.querySelectorAll('[data-item]')].find((li) => li.textContent?.includes('Nowhere Film'))!;
    click(byKey(`skip-${nowhere.getAttribute('data-item')}`));
    // every line can be unticked: the Lantern Keeper is
    const lantern = [...w.root.querySelectorAll('[data-item]')].find((li) => li.textContent?.includes('The Lantern Keeper'))!;
    check(`tick-${lantern.getAttribute('data-item')}`, false);
    expect(await w.marksOf(A.id)).toEqual([]);
    const before = w.dbCalls.length;
    click(byKey('import-save'));
    await until(() => w.text().includes('Marked 4 titles as seen'), 'saved');
    const marks = await w.rest.su(`select media, tmdb_id, seen, rating, source, episodes from ${S}.marks where user_id = $1 order by media, tmdb_id`, [A.id]);
    expect(marks).toEqual([
      { media: 'movie', tmdb_id: 603, seen: true, rating: null, source: 'netflix', episodes: null },
      { media: 'movie', tmdb_id: 604, seen: true, rating: null, source: 'netflix', episodes: null },
      { media: 'tv', tmdb_id: 501, seen: true, rating: null, source: 'netflix', episodes: 3 },
      { media: 'tv', tmdb_id: 502, seen: true, rating: null, source: 'netflix', episodes: 1 },
    ]);
    // AC-45: searches are POSTs whose bodies hold names of one kind and nothing else; no address holds a name; no
    // request holds a date of the file or the file itself
    const searches = w.apiCalls.filter((c) => c.path === '/api/search');
    expect(searches.length).toBeGreaterThan(0);
    for (const c of searches) {
      expect(c.method).toBe('POST');
      const b = JSON.parse(c.body!) as { kind: string; names: string[] };
      expect(Object.keys(b).sort()).toEqual(['kind', 'names']);
      expect(b.names.length).toBeLessThanOrEqual(20);
    }
    const everything = [...w.apiCalls.map((c) => `${c.path} ${c.body ?? ''}`), ...w.dbCalls.map((c) => `${c.url} ${c.body ?? ''}`)].join('\n');
    for (const date of ['1/1/26', '2/2/26', '3/3/26', '/26"']) expect(everything).not.toContain(date);
    expect(everything).not.toContain('Title,Date');
    for (const c of w.apiCalls) expect(decodeURIComponent(c.path)).not.toMatch(/Harbour|Lantern|Twin|Velvet|Nowhere|Brass|Paper/);
    const saves = w.dbCalls.slice(before).filter((c) => c.url.endsWith('/import_marks'));
    expect(saves).toHaveLength(1);
    const sent = JSON.parse(saves[0].body!) as { p_me: string; p_items: Record<string, unknown>[] };
    for (const it of sent.p_items) expect(Object.keys(it).sort()).toEqual(['episodes', 'id', 'media', 'source', 'title']);
    // the card then shows the episodes watched (AC-47)
    location.hash = '#/card';
    await until(() => !!byKey('kind-tv'));
    click(byKey('kind-tv'));
    await until(() => h2() === 'Harbour Lights', 'the series on the card');
    expect(w.text()).toContain(episodesLine(3));
  });

  it('says "Stopped at n of m. Try again" when a search fails, and goes on from there', async () => {
    searchTable();
    await open(A);
    await until(() => !!byKey('import-file'));
    w.tmdb.mode = 'down';
    choose(fileOf(csv(FILE)));
    await until(() => w.text().includes('Stopped at 0 of'), 'stopped');
    w.tmdb.mode = 'ok';
    click(byKey('import-retry'));
    await until(() => w.text().includes('Mark as seen'), 'the list after Try again');
    expect(w.text()).toContain('3 in series found');
  });

  // R3.2-3 with the conductor's note: a real history asks of the order of 1,500 names, so a slow or failed batch in the
  // middle of a long import must stop with what was found kept, and "Try again" goes on from there without asking
  // again for a name already answered. 300 invented film names, 15 search calls of 20.
  describe('R3.2-3: a slow or failed batch in the middle of a long import', () => {
    const NAMES = Array.from({ length: 300 }, (_, i) => `Invented Long Import ${String(i + 1).padStart(3, '0')}`);
    const asked = () => w.apiCalls.filter((c) => c.path === '/api/search').map((c) => (JSON.parse(c.body!) as { names: string[] }).names);
    const setup = async () => {
      w.tmdb.search = (media, q) => (media === 'movie' && q.startsWith('Invented Long Import') ? [namedResult('movie', 500000 + Number(q.slice(-3)), q)] : []);
      await open(A);
      await until(() => !!byKey('import-file'));
    };
    const check = async () => {
      expect(w.text()).toContain(T.searchKept);
      click(byKey('import-retry'));
      await until(() => w.text().includes('Mark as seen'), 'the list after Try again');
      expect(w.text()).toContain('300 in films found');
      // the 140 names of the seven calls before the stop were asked once; the stopped call's 20 again, with the rest
      const calls = asked();
      const counts = new Map<string, number>();
      for (const n of calls.flat()) counts.set(n, (counts.get(n) ?? 0) + 1);
      for (const n of NAMES.slice(0, 140)) expect([n, counts.get(n)]).toEqual([n, 1]);
      for (const n of NAMES.slice(140, 160)) expect([n, counts.get(n)]).toEqual([n, 2]);
      for (const n of NAMES.slice(160)) expect([n, counts.get(n)]).toEqual([n, 1]);
      expect(calls).toHaveLength(16);
    };

    it('a slow batch (one TMDB request over its limit) stops at 140 of 300, and Try again goes on from there', { timeout: 60_000 }, async () => {
      await setup();
      // the eighth call's searches never answer; the request limit (held here, not timed) ends them
      let searches = 0;
      const never = gate();
      const limits: AbortController[] = [];
      w.tmdb.hold = (u) => (u.pathname === '/3/search/movie' && ++searches > 140 && searches <= 160 ? never.wait : undefined);
      w.requestLimit = () => {
        const c = new AbortController();
        limits.push(c);
        return c.signal;
      };
      choose(fileOf(csv(NAMES)));
      await until(() => searches > 140, 'the eighth call asked');
      for (const c of limits) c.abort();
      await until(() => w.text().includes('Stopped at 140 of 300'), 'stopped in the middle');
      w.tmdb.hold = undefined;
      w.requestLimit = undefined;
      await check();
    });

    it('a failed batch (TMDB answers an error) stops at 140 of 300, and Try again goes on from there', { timeout: 60_000 }, async () => {
      await setup();
      let searches = 0;
      const inner = w.tmdb.fetch;
      w.tmdb.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('/3/search/') && ++searches > 140 && searches <= 145) return new Response('{}', { status: 500 });
        return inner(input, init);
      }) as typeof fetch;
      choose(fileOf(csv(NAMES)));
      await until(() => w.text().includes('Stopped at 140 of 300'), 'stopped in the middle');
      await check();
    });
  });

  it('shows a title name that is markup as text, and runs nothing', async () => {
    w.tmdb.search = (media, q) => (q === 'Odd Film' ? [namedResult(media, 777, 'Odd Film'), namedResult(media, 778, '<img src=x onerror="window.__ran=1">')] : []);
    w.tmdb.search = ((inner) => (media: 'movie' | 'tv', q: string) => (q === 'Odd Film' ? [namedResult(media, 777, '<img src=x onerror="window.__ran=1">', 1990, { original_title: 'Odd Film', original_name: 'Odd Film' })] : inner(media, q)))(w.tmdb.search);
    await open(A);
    await until(() => !!byKey('import-file'));
    choose(fileOf(csv(['Odd Film'])));
    await until(() => w.text().includes('Mark as seen'));
    expect(w.text()).toContain('<img src=x onerror="window.__ran=1">');
    expect(main().querySelector('img[src="x"]')).toBeNull();
    expect((window as unknown as { __ran?: number }).__ran).toBeUndefined();
  });
});

describe('AC-44 on the page: the cap', () => {
  it('says so when the import would pass 10,000 marks, and writes nothing of that batch', async () => {
    searchTable();
    await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen) select $1, 'tv', g, true from generate_series(1000, 10998) g`, [A.id]);
    await open(A);
    await until(() => !!byKey('import-file'));
    choose(fileOf(csv(['The Lantern Keeper', 'Harbour Lights: Season 1: Arrival'])));
    await until(() => w.text().includes('Mark as seen'));
    click(byKey('import-save'));
    await until(() => w.text().includes(T.tooMany), 'the cap\'s message');
    expect(await w.rest.su(`select count(*)::int n from ${S}.marks where user_id = $1`, [A.id])).toEqual([{ n: 9999 }]);
    // the list stays, to untick one and try again
    const lantern = [...w.root.querySelectorAll('[data-item]')].find((li) => li.textContent?.includes('The Lantern Keeper'))!;
    check(`tick-${lantern.getAttribute('data-item')}`, false);
    click(byKey('import-save'));
    await until(() => w.text().includes('Marked 1 title as seen'));
    expect(await w.rest.su(`select count(*)::int n from ${S}.marks where user_id = $1`, [A.id])).toEqual([{ n: 10000 }]);
  });
});

describe('AC-20, the import row: another person signs in during an import', () => {
  it('stops the search, writes nothing, and clears the result', async () => {
    searchTable();
    const held = gate();
    let searches = 0;
    const inner = w.tmdb.search!;
    w.tmdb.search = (m, q) => inner(m, q);
    w.tmdb.hold = (u) => {
      if (!u.pathname.startsWith('/3/search/')) return;
      searches += 1;
      return held.wait;
    };
    await open(A);
    await until(() => !!byKey('import-file'));
    choose(fileOf(csv(Array.from({ length: 45 }, (_, i) => `Invented Film ${i}`))));
    await until(() => searches > 0, 'a search in flight');
    await w.signIn(B);
    await until(() => w.text().includes('Choose a file'), 'B\'s own, empty import screen');
    const asked = w.apiCalls.filter((c) => c.path === '/api/search').length;
    held.open();
    w.tmdb.hold = undefined;
    await turns(60);
    // A's search asked no more, and nothing was written under either person
    expect(w.apiCalls.filter((c) => c.path === '/api/search').length).toBe(asked);
    expect(w.text()).not.toContain('Finding titles');
    expect(w.text()).not.toContain('Invented Film');
    expect(await w.rest.su(`select count(*)::int n from ${S}.marks`)).toEqual([{ n: 0 }]);
  });
});

describe('AC-46: a Prime Video file', () => {
  it('says it is made for a format not yet seen, asks for the title column, then for the profiles, and counts rows once', async () => {
    w.tmdb.search = (media, q) => (q === 'Copper Bay' && media === 'tv' ? [namedResult('tv', 901, 'Copper Bay')] : q === 'Lone Film' ? [namedResult('movie', 902, 'Lone Film')] : []);
    await open(A);
    await until(() => !!byKey('source-prime'));
    check('source-prime', true);
    await until(() => w.text().includes('Made for a format we have not seen yet.'));
    choose(fileOf('Viewer,Watched Item,Series Name,When\nP1,Pilot,Copper Bay,x\nP1,Second,Copper Bay,x\nP2,Third,Copper Bay,x\nP1,Lone Film,,x\nP1,Lone Film,,x\n', 'prime.csv'));
    await until(() => !!byKey('import-column'), 'the column picker');
    expect(w.text()).toContain('Watched Item');
    (byKey('import-column') as HTMLSelectElement).value = '1';
    byKey('import-column')!.dispatchEvent(new Event('change'));
    click(byKey('import-column-go'));
    // no profile column recognised here ("Viewer"), and no series column ("Series Name"): titles as they are
    await until(() => w.text().includes('Mark as seen'), 'the list');
    expect(w.text()).toContain('5 rows in the file');
    click(byKey('import-again'.replace('import-again', 'import-save')));
    await until(() => w.text().includes('Marked 1 title as seen'));
    expect(await w.rest.su(`select tmdb_id, source from ${S}.marks where user_id = $1`, [A.id])).toEqual([{ tmdb_id: 902, source: 'prime' }]);
    // a file with a profile column and a series column
    click(byKey('import-again'));
    await until(() => !!byKey('source-prime'));
    check('source-prime', true);
    choose(fileOf('Profile Name,Series Title,Video Title\nP1,Copper Bay,Pilot\nP1,Copper Bay,Pilot\nP1,copper bay,Second\nP2,Copper Bay,Third\nP2,,Lone Film\n', 'prime.csv'));
    await until(() => !!byKey('profile-0'), 'the profiles');
    expect(w.text()).toContain('P1 (3 rows)');
    check('profile-0', true);
    click(byKey('import-profiles-go'));
    await until(() => w.text().includes('Mark as seen'));
    expect(w.text()).toContain('3 rows in the file');
    expect(w.text()).toContain('3 in series found');
    expect(w.text()).toContain('2 episodes');
  });
});

describe('AC-47, AC-49, AC-50 on the card and in Your ratings', () => {
  it('AC-47: a series with 2 imported episodes comes under "You watched only a few episodes of these"', async () => {
    await w.rest.rpc(A.id, 'import_marks', { p_me: A.id, p_items: [{ media: 'tv', id: 7, source: 'netflix', episodes: 2, title: title(7) }] });
    await open(A, '#/card');
    await until(() => !!byKey('kind-tv'));
    click(byKey('kind-tv'));
    await until(() => h2() === 'Stored 7');
    expect(w.text()).toContain(T.fewEpisodes);
    expect(w.text()).toContain(episodesLine(2));
  });

  it('AC-47 (Manager\'s ruling, D-87): no heading over a 2-episode series the other\'s rating put first; the heading over the last group', async () => {
    await w.rest.rpc(A.id, 'import_marks', { p_me: A.id, p_items: [
      { media: 'tv', id: 7, source: 'netflix', episodes: 2, title: title(7, { voteCount: 1 }) },
      { media: 'tv', id: 8, source: 'netflix', episodes: 2, title: title(8, { voteCount: 500 }) },
      { media: 'tv', id: 9, source: 'netflix', episodes: 6, title: title(9) },
    ] });
    await w.rest.rpc(B.id, 'set_marks', { p_me: B.id, p_items: [{ media: 'tv', id: 7, seen: true, rating: 3, skipped: false, title: null }] });
    for (const p of [A, B]) await w.rest.rpc(p.id, 'set_sharing', { p_me: p.id, p_titles: true, p_loved: null });
    await open(A, '#/card');
    await until(() => !!byKey('kind-tv'));
    click(byKey('kind-tv'));
    // B rated 7: first, with its episodes and no heading
    await until(() => h2() === 'Stored 7');
    expect(w.text()).toContain(episodesLine(2));
    expect(w.text()).not.toContain(T.fewEpisodes);
    key('3');
    await until(() => h2() === 'Stored 9');
    expect(w.text()).not.toContain(T.fewEpisodes);
    key('3');
    // 8: the last group, under the heading
    await until(() => h2() === 'Stored 8');
    expect(w.text()).toContain(T.fewEpisodes);
    expect(w.text()).toContain(episodesLine(2));
  });

  it('AC-50: "Seen it?" from the other\'s press: no rating key acts; Yes shows the rating buttons; No moves on', async () => {
    for (const id of [1, 2]) {
      await w.rest.rpc(B.id, 'set_marks', { p_me: B.id, p_items: [{ media: 'movie', id, seen: true, rating: 4, skipped: false, title: title(id) }] });
      await w.rest.rpc(B.id, 'set_together', { p_me: B.id, p_media: 'movie', p_id: id, p_on: true });
    }
    await w.rest.rpc(A.id, 'tap_marks', { p_me: A.id, p_items: [{ media: 'movie', id: 3, seen: true, title: title(3) }] });
    await open(A, '#/card');
    await until(() => h2() === 'Stored 1');
    expect(w.text()).toContain(togetherAsk('Person B'));
    expect(byKey('rate-4')).toBeNull();
    expect(byKey('together-card-movie:1')).toBeNull();
    key('4');
    await turns(20);
    expect(await w.marksOf(A.id)).toEqual([{ media: 'movie', tmdb_id: 3, seen: true, rating: null, skipped: false }]);
    click(byKey('seen-yes'));
    await until(() => !!byKey('rate-4') && h2() === 'Stored 1', 'the rating buttons for the same title');
    expect(w.text()).not.toContain(togetherAsk('Person B'));
    key('3');
    await until(() => h2() === 'Stored 2');
    click(byKey('seen-no'));
    await until(() => h2() === 'Stored 3');
    expect((await w.marksOf(A.id)).map((m) => [m.tmdb_id, m.seen, m.rating])).toEqual([[1, true, 3], [2, false, null], [3, true, null]]);
    // the note above the rating buttons, for a title already marked seen
    await w.rest.rpc(B.id, 'set_marks', { p_me: B.id, p_items: [{ media: 'movie', id: 3, seen: true, rating: null, skipped: false, title: null }] });
    await w.rest.rpc(B.id, 'set_together', { p_me: B.id, p_media: 'movie', p_id: 3, p_on: true });
    window.dispatchEvent(new Event('focus'));
    await until(() => w.text().includes(togetherNote('Person B')) && !!byKey('rate-4'), 'the note');
  });

  it('AC-49: the press on the card and in Your ratings; it ends "Keep to myself", and "Keep to myself" takes it back', async () => {
    await w.rest.rpc(A.id, 'tap_marks', { p_me: A.id, p_items: [{ media: 'movie', id: 1, seen: true, title: title(1) }] });
    await w.rest.rpc(A.id, 'set_private', { p_me: A.id, p_media: 'movie', p_id: 1, p_private: true });
    await open(A, '#/card');
    await until(() => !!byKey('together-card-movie:1') && (byKey('keep-card-movie:1') as HTMLInputElement).checked, 'both boxes');
    expect(w.text()).toContain('Person B is asked "Seen it?" about this title');
    check('together-card-movie:1', true);
    await until(() => !(byKey('keep-card-movie:1') as HTMLInputElement).checked && byKey('together-card-movie:1')!.getAttribute('aria-disabled') !== 'true', 'pressed; kept no more');
    expect(await w.rest.su(`select user_id, with_user from ${S}.together`)).toEqual([{ user_id: A.id, with_user: B.id }]);
    expect(await w.rest.su(`select private from ${S}.marks where user_id = $1`, [A.id])).toEqual([{ private: false }]);
    location.hash = '#/ratings';
    await until(() => (byKey('together-r-movie:1') as HTMLInputElement | null)?.checked === true, 'Your ratings shows the press');
    check('keep-r-movie:1', true);
    await until(() => !(byKey('together-r-movie:1') as HTMLInputElement).checked && byKey('keep-r-movie:1')!.getAttribute('aria-disabled') !== 'true', 'kept; the press taken back');
    expect(await w.rest.su(`select count(*)::int n from ${S}.together`)).toEqual([{ n: 0 }]);
    check('together-r-movie:1', true);
    await until(async () => (await w.rest.su(`select count(*)::int n from ${S}.together`))[0].n === 1 && !(byKey('keep-r-movie:1') as HTMLInputElement).checked, 'pressed again from Your ratings');
    // alone, the control is not offered
    await w.rest.rpc(A.id, 'remove_partner', { p_me: A.id });
    window.dispatchEvent(new Event('focus'));
    await until(() => !byKey('together-r-movie:1'), 'no control without a partner');
  });
});

describe('carried findings', () => {
  it('R2.3-1 (K1): a save of the card\'s own "Keep to myself" does not lose a newer read of the kept titles', async () => {
    for (let id = 1; id <= 5; id++) await w.rest.rpc(A.id, 'tap_marks', { p_me: A.id, p_items: [{ media: 'movie', id, seen: true, title: title(id, { voteCount: 100 - id }) }] });
    await open(A, '#/card');
    await until(() => h2() === 'Stored 1' && !!byKey('keep-card-movie:1'));
    await turns(20);
    // title 2 kept elsewhere; a focus reads the kept titles, and that answer is held
    await w.rest.rpc(A.id, 'set_private', { p_me: A.id, p_media: 'movie', p_id: 2, p_private: true });
    const held = gate();
    let holding = false;
    w.rest.holdAnswer = (fn) => {
      if (fn !== 'my_marks' || holding) return;
      holding = true;
      return held.wait;
    };
    window.dispatchEvent(new Event('focus'));
    await until(() => holding, 'the read held');
    check('keep-card-movie:1', true);
    await until(async () => (await w.rest.su<{ private: boolean }>(`select private from ${S}.marks where user_id = $1 and tmdb_id = 1`, [A.id]))[0].private && byKey('keep-card-movie:1')!.getAttribute('aria-disabled') !== 'true', 'the save answered');
    held.open();
    w.rest.holdAnswer = undefined;
    await turns(30);
    key('4');
    await until(() => h2() === 'Stored 2');
    await until(() => (byKey('keep-card-movie:2') as HTMLInputElement).checked, 'title 2 shows as kept, as the database says');
  });

  it('R2.3-3 (b), PR1e: a removal whose answer lands on #/rate updates "Rate them (N waiting)"', async () => {
    for (let id = 1; id <= 3; id++) await w.rest.rpc(A.id, 'tap_marks', { p_me: A.id, p_items: [{ media: 'movie', id, seen: true, title: title(id) }] });
    await open(A, '#/ratings');
    await until(() => !!byKey('r-movie:1-remove'));
    const held = gate();
    // held before the database runs it, so the card on #/rate first reads 3 waiting
    w.rest.hold = (fn) => (fn === 'unset_marks' ? held.wait : undefined);
    click(byKey('r-movie:1-remove'));
    await until(() => w.rest.calls.some((c) => c.url.endsWith('/unset_marks')));
    location.hash = '#/rate';
    await until(() => w.text().includes('Rate them (3 waiting)'), 'the old count');
    w.rest.hold = undefined;
    held.open();
    await until(() => w.text().includes('Rate them (2 waiting)'), 'the count after the removal');
  });

  it('F2-1: after a keyboard toggle of "Keep to myself", the focus stays on the box, during the save and after it', async () => {
    await w.rest.rpc(A.id, 'tap_marks', { p_me: A.id, p_items: [{ media: 'movie', id: 1, seen: true, title: title(1) }] });
    for (const [hash, k] of [['#/card', 'keep-card-movie:1'], ['#/ratings', 'keep-r-movie:1']] as const) {
      if (hash === '#/card') await open(A, hash);
      else location.hash = hash;
      await until(() => !!byKey(k));
      const held = gate();
      w.rest.holdAnswer = (fn) => (fn === 'set_private' ? held.wait : undefined);
      byKey(k)!.focus();
      // Space on a focused checkbox is a click
      byKey(k)!.click();
      await until(() => byKey(k)!.getAttribute('aria-disabled') === 'true', 'saving');
      expect(document.activeElement).toBe(byKey(k));
      held.open();
      w.rest.holdAnswer = undefined;
      await until(() => byKey(k)!.getAttribute('aria-disabled') !== 'true', 'saved');
      expect(document.activeElement).toBe(byKey(k));
    }
  });

  it('F2-2 (P4): a save of A\'s still running when B signs in leaves B\'s box as B\'s database row says', async () => {
    for (const p of [A, B]) await w.rest.rpc(p.id, 'tap_marks', { p_me: p.id, p_items: [{ media: 'movie', id: 1, seen: true, title: title(1) }] });
    await open(A, '#/ratings');
    await until(() => !!byKey('keep-r-movie:1'));
    const held = gate();
    w.rest.holdAnswer = (fn) => (fn === 'set_private' ? held.wait : undefined);
    check('keep-r-movie:1', true);
    await until(() => w.rest.calls.some((c) => c.url.endsWith('/set_private')));
    await w.signIn(B);
    await until(() => w.app.person?.id === B.id && !!byKey('keep-r-movie:1'), 'B\'s Your ratings');
    const box = () => byKey('keep-r-movie:1') as HTMLInputElement;
    expect([box().checked, box().getAttribute('aria-disabled')]).toEqual([false, null]);
    held.open();
    w.rest.holdAnswer = undefined;
    await turns(40);
    expect([box().checked, box().getAttribute('aria-disabled')]).toEqual([false, null]);
    // and B's own change goes through
    check('keep-r-movie:1', true);
    await until(async () => (await w.rest.su<{ private: boolean }>(`select private from ${S}.marks where user_id = $1`, [B.id]))[0].private, 'B\'s save');
  });
});

describe('code review round 1 (review-m3-r1.md)', () => {
  const quiet = ['Quiet Harbour: Season 1: One', 'Quiet Harbour: Season 1: Two', 'Quiet Harbour: Season 1: Three', 'Quiet Harbour: Season 2: Four', 'Quiet Harbour: Season 2: Five'];
  const twoSeries = () => {
    w.tmdb.search = (media, q) => (q === 'Quiet Harbour' && media === 'tv' ? [namedResult('tv', 811, 'Quiet Harbour', 2004), namedResult('tv', 812, 'Quiet Harbour', 2021)] : []);
  };
  const episodesOf = async () => (await w.rest.su<{ episodes: number }>(`select episodes from ${S}.marks where user_id = $1 and media = 'tv'`, [A.id]))[0]?.episodes;

  it('R3.1-1: a series picked from the search box after "None of these" keeps the file\'s episode count', async () => {
    twoSeries();
    await open(A);
    await until(() => !!byKey('import-file'));
    choose(fileOf(csv(quiet)));
    await until(() => w.text().includes('Which one?'));
    const n = w.root.querySelector('[data-key^="none-"]')!.getAttribute('data-key')!.slice(5);
    click(byKey(`none-${n}`));
    (byKey(`find-${n}`)!.closest('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await until(() => !!byKey(`found-${n}-0`));
    click(byKey(`found-${n}-0`));
    click(byKey('import-save'));
    await until(() => w.text().includes('Marked 1 title as seen'));
    expect(await episodesOf()).toBe(5);
  });

  it('R3.1-1, the nearest right case: a series picked from "Which one?" keeps the file\'s episode count', async () => {
    twoSeries();
    await open(A);
    await until(() => !!byKey('import-file'));
    choose(fileOf(csv(quiet)));
    await until(() => w.text().includes('Which one?'));
    click(button(main(), 'Quiet Harbour (2021) · Series'));
    click(byKey('import-save'));
    await until(() => w.text().includes('Marked 1 title as seen'));
    expect(await episodesOf()).toBe(5);
  });

  it('R3.1-3: a press on the card drops a read of kept that was in flight, so the box does not read "kept" over a shared title', async () => {
    await w.rest.rpc(A.id, 'tap_marks', { p_me: A.id, p_items: [{ media: 'movie', id: 1, seen: true, title: title(1) }] });
    await w.rest.rpc(A.id, 'set_private', { p_me: A.id, p_media: 'movie', p_id: 1, p_private: true });
    const held = gate();
    let holding = false;
    w.rest.holdAnswer = (fn) => {
      if (fn !== 'my_marks' || holding) return;
      holding = true;
      return held.wait;
    };
    await open(A, '#/card');
    await until(() => holding && !!byKey('together-card-movie:1'), 'the card, its read of kept held');
    check('together-card-movie:1', true);
    await until(() => byKey('together-card-movie:1')!.getAttribute('aria-disabled') !== 'true' && (byKey('together-card-movie:1') as HTMLInputElement).checked, 'pressed');
    held.open();
    w.rest.holdAnswer = undefined;
    await turns(40);
    expect(await w.rest.su(`select private from ${S}.marks where user_id = $1`, [A.id])).toEqual([{ private: false }]);
    expect((byKey('keep-card-movie:1') as HTMLInputElement).checked).toBe(false);
  });

  it('R3.1-4: a press or "Keep to myself" on the card shows in a Your ratings already loaded', async () => {
    await w.rest.rpc(A.id, 'tap_marks', { p_me: A.id, p_items: [{ media: 'movie', id: 1, seen: true, title: title(1) }] });
    await w.rest.rpc(A.id, 'set_private', { p_me: A.id, p_media: 'movie', p_id: 1, p_private: true });
    await open(A, '#/ratings');
    await until(() => (byKey('keep-r-movie:1') as HTMLInputElement | null)?.checked === true);
    location.hash = '#/card';
    await until(() => !!byKey('together-card-movie:1'));
    check('together-card-movie:1', true);
    await until(() => byKey('together-card-movie:1')!.getAttribute('aria-disabled') !== 'true' && !(byKey('keep-card-movie:1') as HTMLInputElement).checked);
    const reads = w.rest.calls.filter((c) => c.url.endsWith('/my_ratings')).length;
    location.hash = '#/ratings';
    await until(() => !!byKey('keep-r-movie:1'));
    expect([(byKey('keep-r-movie:1') as HTMLInputElement).checked, (byKey('together-r-movie:1') as HTMLInputElement).checked]).toEqual([false, true]);
    // drawn from what the card saved, not from a new read
    expect(w.rest.calls.filter((c) => c.url.endsWith('/my_ratings')).length).toBe(reads);
    location.hash = '#/card';
    await until(() => !!byKey('keep-card-movie:1'));
    check('keep-card-movie:1', true);
    await until(() => byKey('keep-card-movie:1')!.getAttribute('aria-disabled') !== 'true' && !(byKey('together-card-movie:1') as HTMLInputElement).checked);
    location.hash = '#/ratings';
    await until(() => !!byKey('keep-r-movie:1'));
    expect([(byKey('keep-r-movie:1') as HTMLInputElement).checked, (byKey('together-r-movie:1') as HTMLInputElement).checked]).toEqual([true, false]);
  });

  it('R3.1-4, round 2: a Your ratings read in flight during the card\'s save does not overwrite it', async () => {
    await w.rest.rpc(A.id, 'tap_marks', { p_me: A.id, p_items: [{ media: 'movie', id: 1, seen: true, title: title(1) }] });
    await w.rest.rpc(A.id, 'set_private', { p_me: A.id, p_media: 'movie', p_id: 1, p_private: true });
    const held = gate();
    let holding = false;
    w.rest.holdAnswer = (fn) => {
      if (fn !== 'my_ratings' || holding) return;
      holding = true;
      return held.wait;
    };
    await open(A, '#/ratings');
    await until(() => holding, 'the list\'s read held');
    location.hash = '#/card';
    await until(() => !!byKey('together-card-movie:1'));
    check('together-card-movie:1', true);
    await until(() => byKey('together-card-movie:1')!.getAttribute('aria-disabled') !== 'true' && !(byKey('keep-card-movie:1') as HTMLInputElement).checked, 'pressed');
    held.open();
    w.rest.holdAnswer = undefined;
    await turns(30);
    location.hash = '#/ratings';
    await until(() => !!byKey('keep-r-movie:1'));
    expect(await w.rest.su(`select private from ${S}.marks where user_id = $1`, [A.id])).toEqual([{ private: false }]);
    expect([(byKey('keep-r-movie:1') as HTMLInputElement).checked, (byKey('together-r-movie:1') as HTMLInputElement).checked]).toEqual([false, true]);
  });

  // F3-2 (review-m3-fix1.md, the reviewer's probe): the card's save lands while the person is already on Your ratings
  // with its read in flight; the list is read again and drawn, not left on its placeholder rows
  for (const [fn, prefix] of [['set_together', 'together'], ['set_private', 'keep']] as const) {
    it(`F3-2: a card save (${fn}) landing while Your ratings is open with its read in flight draws the list`, async () => {
      await w.rest.rpc(A.id, 'tap_marks', { p_me: A.id, p_items: [{ media: 'movie', id: 1, seen: true, title: title(1) }] });
      await open(A, '#/card');
      await until(() => !!byKey(`${prefix}-card-movie:1`), 'the card');
      const save = gate();
      const read = gate();
      const held = new Set<string>();
      w.rest.holdAnswer = (f) => {
        if ((f === fn || f === 'my_ratings') && !held.has(f)) {
          held.add(f);
          return f === fn ? save.wait : read.wait;
        }
        return undefined;
      };
      check(`${prefix}-card-movie:1`, true);
      await until(() => held.has(fn), 'the save held');
      location.hash = '#/ratings';
      await until(() => held.has('my_ratings'), 'the list read held');
      save.open();
      await turns(30);
      read.open();
      w.rest.holdAnswer = undefined;
      await until(() => !!byKey(`${prefix}-r-movie:1`), 'the list drawn');
      expect(w.root.querySelectorAll('ul.stubs').length).toBe(0);
      expect(w.rest.calls.filter((c) => c.url.endsWith('/my_ratings')).length).toBe(2);
      expect((byKey(`${prefix}-r-movie:1`) as HTMLInputElement).checked).toBe(true);
    });
  }

  it('F3-2, the nearest case: a card save while the person is on the card still leaves Your ratings for the next visit', async () => {
    await w.rest.rpc(A.id, 'tap_marks', { p_me: A.id, p_items: [{ media: 'movie', id: 1, seen: true, title: title(1) }] });
    const read = gate();
    let holding = false;
    w.rest.holdAnswer = (f) => {
      if (f !== 'my_ratings' || holding) return;
      holding = true;
      return read.wait;
    };
    await open(A, '#/ratings');
    await until(() => holding, 'the list read held');
    location.hash = '#/card';
    await until(() => !!byKey('together-card-movie:1'));
    check('together-card-movie:1', true);
    await until(() => byKey('together-card-movie:1')!.getAttribute('aria-disabled') !== 'true', 'pressed');
    read.open();
    w.rest.holdAnswer = undefined;
    await turns(30);
    // no read was started while the person is on the card; the visit reads it
    expect(w.rest.calls.filter((c) => c.url.endsWith('/my_ratings')).length).toBe(1);
    location.hash = '#/ratings';
    await until(() => !!byKey('together-r-movie:1'), 'the list drawn');
    expect((byKey('together-r-movie:1') as HTMLInputElement).checked).toBe(true);
  });

  for (const [fn, prefix] of [['set_private', 'keep'], ['set_together', 'together']] as const) {
    it(`R3.1-5 (P4c): a late answer of A's does not end B's save on the same title (${fn})`, async () => {
      for (const p of [A, B]) await w.rest.rpc(p.id, 'tap_marks', { p_me: p.id, p_items: [{ media: 'movie', id: 1, seen: true, title: title(1) }] });
      const gates: { who: string | null; open: () => void }[] = [];
      w.rest.holdAnswer = (f, who) => {
        if (f !== fn) return;
        const g = gate();
        gates.push({ who, open: g.open });
        return g.wait;
      };
      await open(A, '#/ratings');
      const k = `${prefix}-r-movie:1`;
      await until(() => !!byKey(k));
      check(k, true);
      await until(() => gates.length === 1, 'A\'s save held');
      await w.signIn(B);
      await until(() => w.app.person?.id === B.id && !!byKey(k), 'B\'s Your ratings');
      check(k, true);
      await until(() => gates.length === 2, 'B\'s save held');
      gates[0].open();
      await turns(30);
      window.dispatchEvent(new Event('focus'));
      await turns(30);
      expect(byKey(k)!.getAttribute('aria-disabled')).toBe('true');
      w.rest.holdAnswer = undefined;
      gates[1].open();
      await until(() => byKey(k)!.getAttribute('aria-disabled') !== 'true', 'B\'s save answered');
    });
  }

  it('R3.1-7: an error while reading that is no refusal gives the file input back', async () => {
    await open(A);
    await until(() => !!byKey('import-file'));
    choose({ size: 10, arrayBuffer: async () => 123 } as unknown as File);
    await until(() => w.text().includes(T.fileUnreadable) && !!byKey('import-file'));
    choose({ size: 10, arrayBuffer: async () => { throw new Error('lost'); } } as unknown as File);
    await until(() => w.text().includes(T.fileUnreadable) && !!byKey('import-file'));
  });

  it('AC-48 (Manager\'s note): "Tap more" counts the titles ticked, and after saving the titles marked', async () => {
    w.tmdb.search = (media, q) => (media === 'movie' && q.startsWith('Invented Film ') ? [namedResult('movie', 3000 + Number(q.slice(14)), q)] : []);
    await open(A);
    await until(() => !!byKey('import-file'));
    choose(fileOf(csv(Array.from({ length: 50 }, (_, i) => `Invented Film ${i}`))));
    await until(() => w.text().includes('Mark as seen'));
    expect(byKey('tap-more')).toBeNull();
    const first = w.root.querySelector('[data-key^="tick-"]')!.getAttribute('data-key')!;
    check(first, false);
    await until(() => !!byKey('tap-more'), 'offered once fewer than 50 are ticked');
    click(byKey('import-save'));
    await until(() => w.text().includes('Marked 49 titles as seen'));
    expect(byKey('tap-more')).not.toBeNull();
  });
});
