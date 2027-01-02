// @vitest-environment jsdom
/**
 * Rating and Both liked on the page under jsdom, over the real supabase-js client, migration 0001 and the function's
 * handler with made-up TMDB answers (test/page-world.ts): AC-9 (the grid), AC-10 and AC-11 (the card and Undo),
 * AC-12 (a reload), AC-13 and AC-15 (Both liked), AC-19 (film information down), AC-20 (a change of person, one
 * shared client), AC-21 (two tabs), and a stored name that is markup shows as text.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { button, click, closeWorlds, makeWorld, until, type PersonInfo, type World } from './page-world';
import { fakeResult } from './fake-tmdb';
import { T } from '../src/core/words';
import { S, uid } from './db';

const A: PersonInfo = { id: uid(1), email: 'person.a@example.com', name: 'Person A' };
const B: PersonInfo = { id: uid(2), email: 'person.b@example.com', name: 'Person B' };
const P: PersonInfo = { id: uid(5), email: 'person.p@example.com', name: 'Person P' };
const Q: PersonInfo = { id: uid(6), email: 'person.q@example.com', name: 'Person Q' };
let w: World;

beforeEach(async () => {
  window.localStorage.clear();
  history.replaceState(null, '', '/#/rate');
  w = await makeWorld();
  await w.rest.pair(A.id, B.id);
  w.people.push(A, B);
});
afterEach(closeWorlds);

const main = () => w.root.querySelector('main')!;
const posters = () => [...w.root.querySelectorAll<HTMLButtonElement>('ul.grid button.poster')];
const names = () => posters().map((b) => b.querySelector('.poster-name')!.childNodes[0].textContent);
const gridReady = () => until(() => posters().length > 0, 'the grid');
const title = (n: number, over: Record<string, unknown> = {}) => ({ name: `Stored ${n}`, originalName: `Stored ${n}`, year: 1990 + (n % 10), poster: null, language: 'en', genreIds: [], voteCount: 10, ...over });
const rate = (p: string | PersonInfo, media: string, id: number, rating: number | null, t: Record<string, unknown> | null = null) => {
  const who = typeof p === 'string' ? p : p.id;
  return w.rest.rpc(who, 'set_marks', { p_me: who, p_items: [{ media, id, seen: true, rating, skipped: false, title: t }] });
};

async function open(p: PersonInfo, hash = '#/rate') {
  history.replaceState(null, '', `/${hash}`);
  w.app.start();
  await w.signIn(p);
}

describe('AC-9: the grid', () => {
  it('shows Films and Series tabs with up to 20 posters each, most votes first; a tap toggles seen', async () => {
    await open(A);
    await gridReady();
    expect([...w.root.querySelectorAll('.tabs[aria-label="Films or series"] .tab')].map((t) => t.textContent)).toEqual(['Films', 'Series']);
    expect(posters()).toHaveLength(20);
    expect(names()[0]).toBe('Invented Film 0001');
    for (const b of posters()) expect(b.querySelector('img')?.getAttribute('width')).toBe('342');
    expect(posters()[0].querySelector('img')!.hasAttribute('loading')).toBe(false);
    expect(posters()[10].querySelector('img')!.getAttribute('loading')).toBe('lazy');
    expect(posters()[0].getAttribute('aria-pressed')).toBe('false');
    click(posters()[0]);
    await until(() => posters()[0].getAttribute('aria-pressed') === 'true');
    expect(posters()[0].textContent).toContain('Seen');
    click(posters()[0]);
    await until(() => posters()[0].getAttribute('aria-pressed') === 'false');
    click(button(main(), 'Series'));
    await until(() => names()[0] === 'Invented Series 0001');
    expect(posters()).toHaveLength(20);
    expect(w.apiCalls.map((c) => c.path)).toEqual(['/api/titles?kind=movie&decade=1990&page=1', '/api/titles?kind=tv&decade=1990&page=1']);
  });

  it('"Next" sends all 20 to tap_marks, then shows titles with no mark; a tapped title becomes seen, an untapped one not seen', async () => {
    await rate(A, 'movie', 100003, 4); // a title A already rated: skipped by the grid
    await open(A);
    await gridReady();
    expect(names()).not.toContain('Invented Film 0003');
    expect(names()[19]).toBe('Invented Film 0021');
    click(posters()[0]);
    click(posters()[1]);
    await until(() => posters()[1].getAttribute('aria-pressed') === 'true');
    click(button(main(), 'Next'));
    await until(() => names()[0] === 'Invented Film 0022');
    const marks = await w.marksOf(A.id);
    expect(marks).toHaveLength(21);
    expect(marks.filter((m) => m.seen).map((m) => m.tmdb_id)).toEqual([100001, 100002, 100003]);
    expect(marks.find((m) => m.tmdb_id === 100003)).toMatchObject({ rating: 4 });
    const call = w.rest.calls.find((c) => c.url.endsWith('/rpc/tap_marks'))!;
    const items = (call.body as { p_items: { title: Record<string, unknown> }[] }).p_items;
    expect(items).toHaveLength(20);
    expect(Object.keys(items[0].title).sort()).toEqual(['genreIds', 'id', 'language', 'media', 'name', 'originalName', 'poster', 'voteCount', 'year']);
  });

  it('gives A and B, with no marks, the same first grid', async () => {
    await open(A);
    await gridReady();
    const first = names();
    await w.signIn(B);
    await until(() => posters().length > 0 && w.apiCalls.some((c) => c.who === B.id));
    await gridReady();
    expect(names()).toEqual(first);
  });

  it('says so when there is no more in the decade, and answers "Not saved" to a refused batch, keeping the taps', async () => {
    w.tmdb.total = 3;
    await open(A);
    await until(() => posters().length === 3);
    click(posters()[0]);
    await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen) select $1, 'tv', g, true from generate_series(1, 9999) g`, [A.id]);
    click(button(main(), 'Next'));
    await until(() => w.text().includes(T.tooMany));
    expect(posters()[0].getAttribute('aria-pressed')).toBe('true');
    await w.rest.su(`delete from ${S}.marks where user_id = $1 and media = 'tv'`, [A.id]);
    click(button(main(), 'Next'));
    await until(() => w.text().includes(T.noMoreTitles));
  });
});

describe('R1.1-2, R1.1-4: the grid past marked pages, and a load that fails', () => {
  const filmsMarked = (to: number) => w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen) select $1, 'movie', 100000 + g, g % 3 = 0 from generate_series(1, ${to}) g`, [A.id]);

  it('after 10 screens (200 marks) and a reload, goes on to film 201; "No more titles" is never said while the list goes on', async () => {
    w.tmdb.total = 1000;
    await filmsMarked(200);
    await open(A);
    await gridReady();
    expect(names()[0]).toBe('Invented Film 0201');
    expect(posters()).toHaveLength(20);
    expect(w.text()).not.toContain(T.noMoreTitles);
    expect(w.apiCalls.map((c) => c.path).at(-1)).toBe('/api/titles?kind=movie&decade=1990&page=11');
  });

  it('past 30 pages of marked titles, says so and offers "Look further", which goes on from the next page', async () => {
    w.tmdb.total = 1000;
    await filmsMarked(700);
    await open(A);
    await until(() => !!button(main(), T.lookFurther), 'Look further');
    expect(w.text()).toContain(T.allMarkedSoFar);
    expect(w.text()).not.toContain(T.noMoreTitles);
    const lists = () => w.apiCalls.filter((c) => c.path.startsWith('/api/titles'));
    expect(lists()).toHaveLength(30);
    click(button(main(), T.lookFurther));
    await gridReady();
    expect(names()[0]).toBe('Invented Film 0701');
    expect(lists()[30].path).toBe('/api/titles?kind=movie&decade=1990&page=31');
  });

  it('a failed page skips nothing: "Try again" shows the titles the failed load had found', async () => {
    await filmsMarked(8);
    w.tmdb.override = (_m, page) => {
      if (page === 2) throw new TypeError('fetch failed');
      return undefined;
    };
    await open(A);
    await until(() => w.text().includes(T.filmInfoDown));
    w.tmdb.override = undefined;
    click(button(main(), T.tryAgain));
    await gridReady();
    expect(names()[0]).toBe('Invented Film 0009');
    expect(names()[19]).toBe('Invented Film 0028');
  });

  it('a title TMDB lists twice on one page shows once, and the grid loads', async () => {
    w.tmdb.override = (media, page) => (page === 1 ? [1, 1, ...Array.from({ length: 18 }, (_, i) => i + 2)].map((n) => fakeResult(media, n)) : undefined);
    await open(A);
    await gridReady();
    expect(w.text()).not.toContain(T.filmInfoDown);
    expect(names().filter((n) => n === 'Invented Film 0001')).toHaveLength(1);
    expect(names()).toHaveLength(20);
    expect(names()[19]).toBe('Invented Film 0021');
  });

  it('R1.2-3: a title on two pages of one load (the list moved between reads) shows once, and Next saves', async () => {
    await filmsMarked(5);
    // page 2 lists film 20 again, first, as a vote-ordered list can after a vote between the two reads
    w.tmdb.override = (media, page) => (page === 2 ? [20, ...Array.from({ length: 19 }, (_, i) => 21 + i)].map((n) => fakeResult(media, n)) : undefined);
    await open(A);
    await gridReady();
    expect(names().filter((n) => n === 'Invented Film 0020')).toHaveLength(1);
    expect(names()).toEqual(Array.from({ length: 20 }, (_, i) => `Invented Film ${String(i + 6).padStart(4, '0')}`));
    click(button(main(), 'Next'));
    await until(() => names()[0] === 'Invented Film 0026', 'the next screen');
    expect(w.text()).not.toContain(T.notSaved);
  });

  it('says "Could not load this list" when the database cannot answer, and TMDB\'s sentence only for TMDB', async () => {
    w.rest.hold = (fn) => {
      if (fn === 'my_marks') throw new TypeError('fetch failed');
    };
    await open(A);
    await until(() => w.text().includes(T.listError));
    expect(w.text()).not.toContain(T.filmInfoDown);
    w.rest.hold = undefined;
    click(button(main(), T.tryAgain));
    await gridReady();
    expect(names()[0]).toBe('Invented Film 0001');
  });
});

describe('AC-10, AC-11: the rating card and Undo', () => {
  it('shows one title at a time with poster, name and year and the five buttons; one press saves and shows the next', async () => {
    await w.rest.rpc(A.id, 'tap_marks', { p_me: A.id, p_items: [1, 2, 3].map((n) => ({ media: 'movie', id: n, seen: true, title: title(n, { poster: n === 1 ? '/one.jpg' : null }) })).concat([{ media: 'tv', id: 9, seen: true, title: title(9) }]) });
    await open(A, '#/card');
    await until(() => w.text().includes('3 of your titles waiting'));
    const card = () => w.root.querySelector('.rating-card')!;
    expect(card().querySelector('h2')?.textContent).toBe('Stored 1');
    expect(card().textContent).toContain('1991');
    expect(card().querySelector('img')?.getAttribute('src')).toBe('https://image.tmdb.org/t/p/w342/one.jpg');
    expect([...card().querySelectorAll('.rate-buttons button .label')].map((b) => b.textContent)).toEqual(['Loved', 'Liked', 'It was OK', "Didn't like", "Can't remember"]);
    click(button(card(), 'Loved'));
    await until(() => card().querySelector('h2')?.textContent === 'Stored 2');
    expect(w.text()).toContain('2 of your titles waiting');
    click(button(card(), "Can't remember"));
    await until(() => card().querySelector('h2')?.textContent === 'Stored 3');
    expect(card().querySelector('.poster-img.none')).not.toBeNull();
    expect((await w.marksOf(A.id)).filter((m) => m.media === 'movie')).toEqual([
      { media: 'movie', tmdb_id: 1, seen: true, rating: 4, skipped: false },
      { media: 'movie', tmdb_id: 2, seen: true, rating: null, skipped: true },
      { media: 'movie', tmdb_id: 3, seen: true, rating: null, skipped: false },
    ]);
    // Undo brings back the last card and the row as it was before the press, twice over
    click(button(main(), 'Undo'));
    await until(() => card().querySelector('h2')?.textContent === 'Stored 2');
    expect((await w.marksOf(A.id))[1]).toEqual({ media: 'movie', tmdb_id: 2, seen: true, rating: null, skipped: false });
    click(button(main(), 'Undo'));
    await until(() => card().querySelector('h2')?.textContent === 'Stored 1');
    expect((await w.marksOf(A.id))[0]).toEqual({ media: 'movie', tmdb_id: 1, seen: true, rating: null, skipped: false });
    // the Films card never shows a series, and the reverse
    click(button(main(), 'Series'));
    await until(() => card()?.querySelector('h2')?.textContent === 'Stored 9');
    click(button(card(), 'Liked'));
    await until(() => w.text().includes(T.nothingWaiting));
  });

  it('says "Not saved. Try again." and keeps the card when a save fails', async () => {
    await w.rest.rpc(A.id, 'tap_marks', { p_me: A.id, p_items: [{ media: 'movie', id: 1, seen: true, title: title(1) }] });
    await open(A, '#/card');
    await until(() => !!w.root.querySelector('.rating-card h2'));
    w.rest.down = true;
    click(button(main(), 'Liked'));
    await until(() => w.text().includes(T.notSaved));
    expect(w.root.querySelector('.rating-card h2')?.textContent).toBe('Stored 1');
    w.rest.down = false;
    click(button(main(), 'Liked'));
    await until(() => w.text().includes(T.nothingWaiting));
  });
});

describe('AC-12: a reload, or another browser', () => {
  it('does not repeat a marked title in the grid, and offers the same waiting titles on the card', async () => {
    await open(A);
    await gridReady();
    click(posters()[0]);
    click(posters()[2]);
    click(button(main(), 'Next'));
    await until(() => names()[0] === 'Invented Film 0021');
    w.newPage().start();
    await gridReady();
    expect(names()[0]).toBe('Invented Film 0021');
    expect(names()).not.toContain('Invented Film 0001');
    location.hash = '#/card';
    await until(() => w.text().includes('2 of your titles waiting'));
    expect(w.root.querySelector('.rating-card h2')?.textContent).toBe('Invented Film 0001');
  });
});

describe('AC-13, AC-15: Both liked', () => {
  it('lists exactly X and S for each, with "You" and the other\'s rating; the filter narrows it', async () => {
    await rate(A, 'movie', 1, 4, title(1, { name: 'Title X' }));
    await rate(B, 'movie', 1, 3);
    await rate(A, 'movie', 2, 3, title(2, { name: 'Title Y' }));
    await rate(B, 'movie', 2, 2);
    await rate(A, 'movie', 3, 4, title(3, { name: 'Title Z' }));
    await rate(A, 'tv', 4, 4, title(4, { name: 'Series S' }));
    await rate(B, 'tv', 4, 4);
    await open(A, '#/lists');
    await until(() => w.root.querySelectorAll('ul.stubs li.stub:not(.placeholder)').length === 2);
    const rows = () => [...w.root.querySelectorAll('ul.stubs li.stub:not(.placeholder)')].map((li) => [li.querySelector('.stub-name')!.textContent, li.querySelector('.mine .what')!.textContent, li.querySelector('.theirs .who')!.textContent, li.querySelector('.theirs .what')!.textContent]);
    expect(rows()).toEqual([['Series S', 'Loved', 'Person B', 'Loved'], ['Title X', 'Loved', 'Person B', 'Liked']]);
    click(button(main(), 'Films'));
    await until(() => rows().length === 1 && rows()[0][0] === 'Title X');
    click(button(main(), 'Series'));
    await until(() => rows().length === 1 && rows()[0][0] === 'Series S');
    await w.signIn(B);
    await until(() => rows().length === 2 && rows()[1][1] === 'Liked');
    expect(rows()[1]).toEqual(['Title X', 'Liked', 'Person A', 'Loved']);
  });

  it('R1.1-1: reads the list again on entering Lists, so a rating the partner changed elsewhere is not shown', async () => {
    await rate(A, 'movie', 1, 4, title(1, { name: 'Title X' }));
    await rate(B, 'movie', 1, 3);
    await open(A, '#/lists');
    await until(() => w.root.querySelector('.theirs .who')?.textContent === 'Person B' && w.root.querySelector('.theirs .what')?.textContent === 'Liked', 'B\'s Liked');
    location.hash = '#/rate';
    await gridReady();
    await rate(B, 'movie', 1, 2);
    location.hash = '#/lists';
    await until(() => w.text().includes(T.nothingYet), 'the list read again');
    expect(w.text()).not.toContain('Title X');
  });

  it('shows 60, then "Show more"', async () => {
    for (const who of [A.id, B.id]) await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) select $1, 'movie', g, true, 3 from generate_series(1, 65) g`, [who]);
    await open(A, '#/lists');
    await until(() => w.root.querySelectorAll('ul.stubs li.stub:not(.placeholder)').length === 60);
    click(button(main(), 'Show more'));
    await until(() => w.root.querySelectorAll('ul.stubs li.stub').length === 65);
    expect(button(main(), 'Show more')).toBeNull();
  });

  it('says "Nothing yet..." with nothing in common, and "Invite the other person first" with the button when alone; no count or date of the other\'s', async () => {
    await rate(B, 'movie', 1, 4, title(1));
    await open(A, '#/lists');
    await until(() => w.text().includes(T.nothingYet));
    const text = main().textContent!;
    expect(text).not.toMatch(/\d/);
    await w.rest.rpc(A.id, 'remove_partner', { p_me: A.id });
    w.newPage().start();
    await until(() => w.text().includes(T.inviteFirst));
    expect(main().textContent).not.toMatch(/\d/);
    click(button(main(), 'Invite'));
    await until(() => w.text().includes('Invite the other person'));
  });
});

describe('AC-19: film information not available', () => {
  it('says so in the grid with "Try again", while the card and Both liked work from stored names', async () => {
    w.tmdb.mode = 'refused';
    await w.rest.rpc(A.id, 'tap_marks', { p_me: A.id, p_items: [{ media: 'movie', id: 1, seen: true, title: title(1) }] });
    await rate(A, 'movie', 2, 4, title(2));
    await rate(B, 'movie', 2, 4);
    await open(A);
    await until(() => w.text().includes(T.filmInfoDown));
    expect(button(main(), T.tryAgain)).not.toBeNull();
    location.hash = '#/card';
    await until(() => w.root.querySelector('.rating-card h2')?.textContent === 'Stored 1');
    location.hash = '#/lists';
    await until(() => w.root.querySelector('.stub-name')?.textContent === 'Stored 2');
    w.tmdb.mode = 'ok';
    location.hash = '#/rate';
    await until(() => !!button(main(), T.tryAgain));
    click(button(main(), T.tryAgain));
    await gridReady();
  });
});

describe('a stored name that is markup', () => {
  it('shows as text and runs nothing', async () => {
    const evil = '<img src=x onerror="window.__ran=1">';
    await rate(A, 'movie', 1, 4, title(1, { name: evil }));
    await rate(B, 'movie', 1, 4);
    await open(B, '#/lists');
    await until(() => w.root.querySelector('.stub-name')?.textContent === evil);
    expect(w.root.querySelector('main img[src="x"]')).toBeNull();
    expect((window as unknown as { __ran?: number }).__ran).toBeUndefined();
  });
});

describe('AC-20: A signs out and B signs in, over one shared client', () => {
  async function busyPage() {
    // A is in a pair with P, B in a pair with Q: anything of A's that reached B's view or B's save would show
    const rest = w.rest;
    await rest.su(`delete from ${S}.groups`);
    await rest.pair(A.id, P.id, ['Person A', 'Person P']);
    await rest.pair(B.id, Q.id, ['Person B', 'Person Q']);
    w.people.push(P, Q);
    await rate(A, 'movie', 7, 4, title(7, { name: 'A Only Title' }));
    await rate(P, 'movie', 7, 4);
    await rest.rpc(A.id, 'tap_marks', { p_me: A.id, p_items: [8, 9].map((n) => ({ media: 'movie', id: n, seen: true, title: title(n, { name: `A Waiting ${n}` }) })) });
    await open(A, '#/card');
    await until(() => w.root.querySelector('.rating-card h2')?.textContent === 'A Waiting 8');
    click(button(main(), 'Loved'));
    await until(() => w.root.querySelector('.rating-card h2')?.textContent === 'A Waiting 9');
    expect(button(main(), 'Undo')).not.toBeNull();
    location.hash = '#/rate';
    await gridReady();
    click(posters()[0]);
    click(posters()[1]);
    await until(() => posters()[1].getAttribute('aria-pressed') === 'true');
  }
  const leftovers = () => {
    const t = w.text();
    return ['Person A', 'Person P', 'A Only Title', 'A Waiting'].filter((s) => t.includes(s));
  };

  it('keeps nothing of A\'s on the page after A signs out and B signs in', async () => {
    await busyPage();
    await w.signOut();
    await until(() => w.text().includes('What have you both liked?'));
    expect(leftovers()).toEqual([]);
    await w.signIn(B);
    await until(() => posters().length > 0 && w.apiCalls.some((c) => c.who === B.id));
    await gridReady();
    expect(posters().filter((b) => b.getAttribute('aria-pressed') === 'true')).toEqual([]);
    expect(leftovers()).toEqual([]);
    location.hash = '#/card';
    await until(() => w.text().includes(T.nothingWaiting));
    expect(button(main(), 'Undo')).toBeNull();
    location.hash = '#/lists';
    await until(() => w.text().includes(T.nothingYet));
    location.hash = '#/pair';
    await until(() => w.text().includes('You and Person Q.'));
    expect(leftovers()).toEqual([]);
  });

  it('refuses a write A\'s page begins after B signed in elsewhere (session_changed), writing nothing under B', async () => {
    await busyPage();
    const tapsBefore = posters().filter((b) => b.getAttribute('aria-pressed') === 'true').length;
    expect(tapsBefore).toBe(2);
    // another tab signs B in: the session in storage is B's, and this page has not heard of it yet
    const earlier = w.rest.calls.length;
    w.storeSession(B);
    click(button(main(), 'Next'));
    await until(() => w.rest.calls.slice(earlier).some((c) => c.url.endsWith('/rpc/tap_marks')));
    const call = w.rest.calls.slice(earlier).find((c) => c.url.endsWith('/rpc/tap_marks'))!;
    expect(call.who).toBe(B.id);
    expect((call.body as { p_me: string }).p_me).toBe(A.id);
    // the page reads the sign-in again and becomes B's, with nothing of A's
    await until(() => w.text().includes('Tap what you have seen') && w.apiCalls.some((c) => c.who === B.id) && posters().length > 0);
    expect(await w.marksOf(B.id)).toEqual([]);
    expect((await w.marksOf(A.id)).length).toBe(3);
    expect(leftovers()).toEqual([]);
    expect(posters().filter((b) => b.getAttribute('aria-pressed') === 'true')).toEqual([]);
  });

  it('refuses a rating and an Undo begun for A after B signed in elsewhere', async () => {
    await busyPage();
    location.hash = '#/card';
    await until(() => w.root.querySelector('.rating-card h2')?.textContent === 'A Waiting 9');
    w.storeSession(B);
    click(button(main(), 'Liked'));
    await until(() => w.rest.calls.some((c) => c.url.endsWith('/rpc/set_marks') && c.who === B.id));
    await until(() => w.text().includes('You and Person Q.') || (w.text().includes('Rate') && !w.text().includes('A Waiting')));
    expect(await w.marksOf(B.id)).toEqual([]);
    expect((await w.marksOf(A.id)).find((m) => m.tmdb_id === 9)).toMatchObject({ rating: null });
  });

  it('keeps the grid taps on a sign-in event for the same person (a tab shown again)', async () => {
    await busyPage();
    await w.signIn(A);
    let turns = 0;
    await until(() => ++turns > 200);
    expect(posters().filter((b) => b.getAttribute('aria-pressed') === 'true')).toHaveLength(2);
  });
});

describe('AC-21: the same person in two tabs', () => {
  it('shows the new state when focused again; an old card\'s press saves (the last press wins); "Next" keeps a rating made elsewhere', async () => {
    await w.rest.rpc(A.id, 'tap_marks', { p_me: A.id, p_items: [1, 2].map((n) => ({ media: 'movie', id: n, seen: true, title: title(n) })) });
    await open(A, '#/card');
    await until(() => w.root.querySelector('.rating-card h2')?.textContent === 'Stored 1');
    // tab 2 rates title 1 (the same person, directly through the database)
    await rate(A.id, 'movie', 1, 2);
    // tab 1 is not focused yet: pressing on its old card saves that rating, without an error
    click(button(main(), 'Loved'));
    await until(() => w.root.querySelector('.rating-card h2')?.textContent === 'Stored 2');
    expect(w.text()).not.toContain(T.notSaved);
    expect((await w.marksOf(A.id))[0]).toMatchObject({ rating: 4 });
    // tab 2 rates title 2; tab 1 shows it when focused again
    await rate(A.id, 'movie', 2, 3);
    window.dispatchEvent(new Event('focus'));
    await until(() => w.text().includes(T.nothingWaiting));
    // a grid open in tab 1; tab 2 rates one of its titles; "Next" leaves that rating, tapped or not
    location.hash = '#/rate';
    await gridReady();
    click(posters()[0]);
    await rate(A.id, 'movie', 100001, 1);
    await rate(A.id, 'movie', 100002, 3);
    click(button(main(), 'Next'));
    await until(() => names()[0] === 'Invented Film 0021');
    const m = await w.marksOf(A.id);
    expect(m.find((x) => x.tmdb_id === 100001)).toMatchObject({ seen: true, rating: 1 });
    expect(m.find((x) => x.tmdb_id === 100002)).toMatchObject({ seen: true, rating: 3 });
  });
});
