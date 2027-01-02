// @vitest-environment jsdom
/**
 * Milestone 2 on the page under jsdom, over the real supabase-js client, migrations 0001 and 0002 and the function's
 * handler with made-up TMDB answers (test/page-world.ts): AC-27 (decades), AC-28 (language), AC-30 (Your ratings, and
 * Both liked's language), AC-31 (keys), AC-32 and AC-33 (sharing, the grid mix and the queue), AC-35 (download), AC-16
 * (delete my data, and the screen of a person no longer in a pair), AC-36 (a blanked title fetched again), AC-37 (Keep
 * to myself), AC-20's new screens, and the carried findings R1.3-1 (Lists after a pair change) and R1.3-3 (the code
 * when another person's session takes over).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { button, click, closeWorlds, makeWorld, until, type PersonInfo, type World } from './page-world';
import { fakeResult } from './fake-tmdb';
import { DECADES_KEY } from '../src/ui/app';
import { INVITE_KEY } from '../src/core/invite';
import { keepText, shareText, T } from '../src/core/words';
import { S, uid } from './db';

const A: PersonInfo = { id: uid(1), email: 'person.a@example.com', name: 'Person A' };
const B: PersonInfo = { id: uid(2), email: 'person.b@example.com', name: 'Person B' };
const C: PersonInfo = { id: uid(3), email: 'person.c@example.com', name: 'Person C' };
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
const byKey = (k: string) => w.root.querySelector<HTMLElement>(`[data-key="${k}"]`);
const title = (n: number, over: Record<string, unknown> = {}) => ({ name: `Stored ${n}`, originalName: `Stored ${n}`, year: 1990 + (n % 10), poster: null, language: 'en', genreIds: [], voteCount: 10, ...over });
const rate = (p: PersonInfo, media: string, id: number, rating: number | null, t: Record<string, unknown> | null = null) =>
  w.rest.rpc(p.id, 'set_marks', { p_me: p.id, p_items: [{ media, id, seen: true, rating, skipped: false, title: t }] });
const select = (k: string, value: string) => {
  const el = byKey(k) as HTMLSelectElement;
  el.value = value;
  el.dispatchEvent(new Event('change'));
};
const check = (k: string, on: boolean) => {
  const el = byKey(k) as HTMLInputElement;
  el.checked = on;
  el.dispatchEvent(new Event('change'));
};
const key = (k: string, target: EventTarget = document.body) => target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
const turns = async (n: number) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};

async function open(p: PersonInfo, hash = '#/rate') {
  history.replaceState(null, '', `/${hash}`);
  w.app.start();
  await w.signIn(p);
}

describe('AC-27, AC-28: decades and the language filter', () => {
  it('starts with the 1990s; picked decades take turns screen by screen and are remembered in this browser', async () => {
    await open(A);
    await gridReady();
    expect(DECADES_KEY).toBe('movie-recommender.decades');
    expect([...w.root.querySelectorAll('.decades .tab')].map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['1950s', 'false'], ['1960s', 'false'], ['1970s', 'false'], ['1980s', 'false'], ['1990s', 'true'], ['2000s', 'false'], ['2010s', 'false'], ['2020s', 'false'],
    ]);
    // the only decade cannot be switched off
    click(byKey('decade-1990'));
    expect(byKey('decade-1990')!.getAttribute('aria-pressed')).toBe('true');
    click(byKey('decade-1970'));
    await until(() => byKey('decade-1970')?.getAttribute('aria-pressed') === 'true' && posters().length > 0 && w.text().includes('from the 1970s'));
    expect(JSON.parse(localStorage.getItem(DECADES_KEY)!)).toEqual([1970, 1990]);
    expect(w.apiCalls.at(-1)!.path).toBe('/api/titles?kind=movie&decade=1970&page=1');
    click(button(main(), 'Next'));
    await until(() => w.text().includes('from the 1990s') && posters().length > 0, 'the next screen, from the 1990s');
    click(button(main(), 'Next'));
    await until(() => w.text().includes('from the 1970s') && posters().length > 0 && names()[0] === 'Invented Film 7021', 'the 1970s again, page 2');
    w.newPage().start();
    await gridReady();
    expect(byKey('decade-1970')!.getAttribute('aria-pressed')).toBe('true');
  });

  it('a decade whose list has ended gives its turn to the next; "No more titles" only when all have ended', async () => {
    w.tmdb.total = 3;
    localStorage.setItem(DECADES_KEY, JSON.stringify([1980, 1990]));
    await open(A);
    await until(() => posters().length === 3 && names()[0] === 'Invented Film 8001');
    click(button(main(), 'Next'));
    await until(() => names()[0] === 'Invented Film 0001', 'the 1990s');
    click(button(main(), 'Next'));
    await until(() => w.text().includes(T.noMoreTitles), 'both ended');
    expect(w.apiCalls.map((c) => c.path)).toEqual(['/api/titles?kind=movie&decade=1980&page=1', '/api/titles?kind=movie&decade=1990&page=1']);
  });

  it('holds only the language picked; "Any language" by default', async () => {
    await open(A);
    await gridReady();
    expect((byKey('grid-language') as HTMLSelectElement).value).toBe('');
    expect([...(byKey('grid-language') as HTMLSelectElement).options].slice(0, 3).map((o) => o.textContent)).toEqual([T.anyLanguage, 'English', 'French']);
    const first = names();
    select('grid-language', 'fr');
    await until(() => posters().length > 0 && names()[0] !== first[0], 'the French screen');
    // only French titles, and none the first screen showed (7 and 14 were on it)
    expect(names().every((n) => Number(n!.slice(-4)) % 7 === 0)).toBe(true);
    expect(names()[0]).toBe('Invented Film 0021');
    expect(w.apiCalls.map((c) => c.path)).toContain('/api/titles?kind=movie&decade=1990&page=1&language=fr');
    // back to any language: the first screen again, none of its titles skipped
    select('grid-language', '');
    await until(() => posters().length > 0 && names()[0] === 'Invented Film 0001', 'any language again');
    expect(names()).toEqual(first);
  });
});

describe('AC-30: Your ratings, and Both liked\'s language', () => {
  beforeEach(async () => {
    await rate(A, 'movie', 1, 4, title(1, { name: 'Title One', language: 'fr' }));
    await rate(A, 'movie', 2, 2, title(2, { name: 'Title Two' }));
    await rate(A, 'tv', 3, null, title(3, { name: 'Series Three' }));
  });

  it('lists seen titles with filters; a rating can be changed and a mark removed', async () => {
    await open(A, '#/ratings');
    await until(() => w.root.querySelectorAll('li.rating-row').length === 3, 'three rows');
    const rows = () => [...w.root.querySelectorAll('li.rating-row')].map((li) => [li.querySelector('.stub-name')!.textContent, li.querySelector('.now strong')!.textContent]);
    expect(rows()).toEqual([['Series Three', 'Not rated yet'], ['Title Two', 'It was OK'], ['Title One', 'Loved']]);
    click(byKey('rfilter-Films'));
    await until(() => rows().length === 2);
    select('ratings-rating', '4');
    await until(() => rows().length === 1 && rows()[0][0] === 'Title One');
    select('ratings-rating', '0');
    await until(() => w.text().includes(T.noRatings));
    click(byKey('rfilter-Both'));
    await until(() => rows().length === 1 && rows()[0][0] === 'Series Three');
    select('ratings-rating', '');
    select('ratings-language', 'fr');
    await until(() => rows().length === 1 && rows()[0][0] === 'Title One');
    select('ratings-language', '');
    await until(() => rows().length === 3);
    click(byKey('r-movie:2-3'));
    await until(() => rows()[1][1] === 'Liked');
    expect((await w.marksOf(A.id)).find((m) => m.tmdb_id === 2)).toMatchObject({ rating: 3 });
    click(byKey('r-tv:3-skip'));
    await until(() => rows()[0][1] === "Can't remember");
    expect((await w.marksOf(A.id)).find((m) => m.tmdb_id === 3)).toMatchObject({ rating: null, skipped: true });
    click(byKey('r-movie:1-remove'));
    await until(() => rows().length === 2);
    expect((await w.marksOf(A.id)).map((m) => m.tmdb_id)).toEqual([2, 3]);
  });

  it('says so with nothing marked, and shows 60 then "Show more"', async () => {
    await w.rest.su(`delete from ${S}.marks`);
    await open(A, '#/ratings');
    await until(() => w.text().includes(T.noRatings));
    await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) select $1, 'movie', g, true, 3 from generate_series(1, 65) g`, [A.id]);
    window.dispatchEvent(new Event('focus'));
    await until(() => w.root.querySelectorAll('li.rating-row').length === 60);
    click(byKey('ratings-more'));
    await until(() => w.root.querySelectorAll('li.rating-row').length === 65);
  });

  it('Both liked narrows to one original language', async () => {
    await rate(B, 'movie', 1, 3);
    await rate(A, 'movie', 4, 4, title(4, { name: 'Title Four', language: 'en' }));
    await rate(B, 'movie', 4, 4);
    await open(A, '#/lists');
    await until(() => w.root.querySelectorAll('ul.stubs li.stub:not(.placeholder)').length === 2);
    select('liked-language', 'fr');
    await until(() => w.root.querySelectorAll('ul.stubs li.stub:not(.placeholder)').length === 1 && w.root.querySelector('.stub-name')!.textContent === 'Title One');
  });
});

describe('AC-31: keys on the rating card', () => {
  it('4, 3, 2, 1, 0 and U press Loved, Liked, It was OK, Didn\'t like, Can\'t remember and Undo; each button shows its key', async () => {
    for (let id = 1; id <= 6; id++) await w.rest.rpc(A.id, 'tap_marks', { p_me: A.id, p_items: [{ media: 'movie', id, seen: true, title: title(id) }] });
    await open(A, '#/card');
    await until(() => w.root.querySelector('.rating-card h2')?.textContent === 'Stored 1');
    const keys = [...w.root.querySelectorAll('.rate-buttons button')].map((b) => [b.querySelector('.label')!.textContent, b.querySelector('kbd')!.textContent, b.getAttribute('aria-keyshortcuts')]);
    expect(keys).toEqual([['Loved', '4', '4'], ['Liked', '3', '3'], ['It was OK', '2', '2'], ["Didn't like", '1', '1'], ["Can't remember", '0', '0']]);
    const onCard = (n: number) => until(() => w.root.querySelector('.rating-card h2')?.textContent === `Stored ${n}`, `Stored ${n}`);
    key('4');
    await onCard(2);
    key('3');
    await onCard(3);
    key('2');
    await onCard(4);
    key('1');
    await onCard(5);
    key('0');
    await onCard(6);
    expect(byKey('undo')!.querySelector('kbd')!.textContent).toBe('U');
    key('u');
    await onCard(5);
    // a key typed into a field is not a rating, nor with a modifier
    const marks = await w.marksOf(A.id);
    expect(marks.map((m) => [m.tmdb_id, m.rating, m.skipped])).toEqual([[1, 4, false], [2, 3, false], [3, 2, false], [4, 1, false], [5, null, false], [6, null, false]]);
    const input = document.createElement('input');
    document.body.append(input);
    key('4', input);
    window.document.dispatchEvent(new KeyboardEvent('keydown', { key: '4', ctrlKey: true }));
    await turns(50);
    input.remove();
    expect(w.root.querySelector('.rating-card h2')!.textContent).toBe('Stored 5');
    location.hash = '#/rate';
    await gridReady();
    key('4');
    await turns(50);
    expect((await w.marksOf(A.id)).find((m) => m.tmdb_id === 5)).toMatchObject({ rating: null });
  });
});

describe('AC-32, AC-33: putting each other\'s titles first', () => {
  it('is off until switched on, says what it shares, and works only when both have', async () => {
    await open(A, '#/pair');
    await until(() => !!byKey('share-titles'));
    expect((byKey('share-titles') as HTMLInputElement).checked).toBe(false);
    expect(w.text()).toContain(T.shareTitles);
    expect(w.text()).toContain(shareText('Person B'));
    expect(shareText('Person B')).toBe('Person B can learn which titles you have rated, never what you thought, and you can learn theirs.');
    check('share-titles', true);
    await until(() => w.text().includes('On for you. It starts when Person B switches it on too.'));
    await w.rest.rpc(B.id, 'set_sharing', { p_me: B.id, p_titles: true, p_loved: null });
    window.dispatchEvent(new Event('focus'));
    await until(() => w.text().includes('On for both of you.'));
    check('share-titles', false);
    await until(() => w.text().includes('Off. It works only when you and Person B both switch it on.'));
    expect(await w.rest.su(`select share_titles from ${S}.members where user_id = $1`, [A.id])).toEqual([{ share_titles: false }]);
  });

  async function bRatedSome() {
    // B rated three 1990s films that are far down TMDB's list, and keeps one of them to themselves
    for (const n of [150, 160, 170]) await rate(B, 'movie', 100000 + n, 4, title(n, { name: `Other Pick ${n}`, year: 1995 }));
    await w.rest.rpc(B.id, 'set_private', { p_me: B.id, p_media: 'movie', p_id: 100170, p_private: true });
  }

  it('with sharing on for both, mixes in the other\'s rated titles, not labelled; Next marks them; off, none', async () => {
    await bRatedSome();
    await w.rest.rpc(A.id, 'set_sharing', { p_me: A.id, p_titles: true, p_loved: null });
    await open(A);
    await gridReady();
    expect(names().some((n) => n!.startsWith('Other Pick'))).toBe(false);
    await w.rest.rpc(B.id, 'set_sharing', { p_me: B.id, p_titles: true, p_loved: null });
    w.newPage().start();
    await gridReady();
    const got = names();
    expect(got).toHaveLength(20);
    expect(got.filter((n) => n!.startsWith('Other Pick')).sort()).toEqual(['Other Pick 150', 'Other Pick 160']);
    expect(got[0]).toBe('Invented Film 0001');
    expect(w.root.querySelector('ul.grid')!.textContent).not.toMatch(/Person B|rated/i);
    click(posters()[got.indexOf('Other Pick 150')]);
    click(button(main(), 'Next'));
    await until(() => names()[0] === 'Invented Film 0019', 'the next screen');
    const marks = await w.marksOf(A.id);
    expect(marks.find((m) => m.tmdb_id === 100150)).toMatchObject({ seen: true });
    expect(marks.find((m) => m.tmdb_id === 100160)).toMatchObject({ seen: false });
    expect(names().some((n) => n!.startsWith('Other Pick'))).toBe(false);
  });

  it('puts first on the card the waiting titles the other has rated, with sharing on for both', async () => {
    for (const id of [1, 2, 3]) await w.rest.rpc(A.id, 'tap_marks', { p_me: A.id, p_items: [{ media: 'movie', id, seen: true, title: title(id) }] });
    await w.rest.su(`update ${S}.marks set created_at = now() - ((10 - tmdb_id) || ' minutes')::interval where user_id = $1`, [A.id]);
    await rate(B, 'movie', 3, 2);
    await open(A, '#/card');
    await until(() => w.root.querySelector('.rating-card h2')?.textContent === 'Stored 1');
    for (const p of [A, B]) await w.rest.rpc(p.id, 'set_sharing', { p_me: p.id, p_titles: true, p_loved: null });
    window.dispatchEvent(new Event('focus'));
    await until(() => w.root.querySelector('.rating-card h2')?.textContent === 'Stored 3');
  });
});

describe('AC-37: Keep to myself', () => {
  it('on the card and in Your ratings, with its two lines; the other\'s grid mix and queue leave it out', async () => {
    await w.rest.rpc(A.id, 'tap_marks', { p_me: A.id, p_items: [{ media: 'movie', id: 100150, seen: true, title: title(150, { name: 'Kept Film', year: 1995 }) }] });
    await rate(A, 'movie', 100160, 3, title(160, { name: 'Open Film', year: 1995 }));
    await open(A, '#/card');
    await until(() => w.root.querySelector('.rating-card h2')?.textContent === 'Kept Film');
    expect(w.text()).toContain(keepText('Person B').join(' '));
    expect(keepText('Person B')).toEqual(['Person B can still see your rating if they rate it too.', 'Suggestions for two still leave it out.']);
    check('keep-card-movie:100150', true);
    await until(async () => (await w.marksOf(A.id)).find((m) => m.tmdb_id === 100150)?.rating === null && (await w.rest.su<{ private: boolean }>(`select private from ${S}.marks where tmdb_id = 100150`))[0].private);
    click(byKey('rate-4'));
    await until(() => w.text().includes(T.nothingWaiting));
    location.hash = '#/ratings';
    await until(() => w.root.querySelectorAll('li.rating-row').length === 2);
    expect((byKey('keep-r-movie:100150') as HTMLInputElement).checked).toBe(true);
    expect((byKey('keep-r-movie:100160') as HTMLInputElement).checked).toBe(false);
    // the other, with sharing on for both: the kept title is not in their grid mix; the open one is
    for (const p of [A, B]) await w.rest.rpc(p.id, 'set_sharing', { p_me: p.id, p_titles: true, p_loved: null });
    const mix = await w.rest.rpc<{ items: { id: number }[] }>(B.id, 'other_rated', { p_media: 'movie', p_from_year: 1990, p_to_year: 1999, p_language: null });
    expect(mix.items.map((i) => i.id)).toEqual([100160]);
    check('keep-r-movie:100150', false);
    await until(async () => !(await w.rest.su<{ private: boolean }>(`select private from ${S}.marks where tmdb_id = 100150`))[0].private);
  });
});

describe('AC-35 and AC-16: my data', () => {
  it('Download my data saves a JSON file of the person\'s own data, nothing of the other\'s', async () => {
    await rate(A, 'movie', 1, 4, title(1, { name: 'Mine Only' }));
    await rate(B, 'movie', 2, 4, title(2, { name: 'Theirs Only' }));
    await open(A, '#/pair');
    await until(() => !!byKey('download'));
    click(byKey('download'));
    await until(() => w.downloads.length === 1);
    expect(w.downloads[0].name).toBe('movie-recommender-my-data.json');
    const file = JSON.parse(w.downloads[0].text) as Record<string, unknown>;
    expect(file).toMatchObject({ me: A.id, format: 'movie-recommender-export-1', marks: [{ id: 1, name: 'Mine Only', rating: 4 }], together: [], sharing: { titles: false, loved: false } });
    expect(Object.keys(file).sort()).toEqual(['format', 'joined_at', 'marks', 'me', 'people', 'sharing', 'together']);
    expect(w.downloads[0].text).not.toMatch(/Theirs Only|Person B/);
    expect(w.downloads[0].text).not.toContain(B.id);
  });

  it('Delete my data asks for DELETE, then removes the marks and the membership; the other\'s Both liked is empty', async () => {
    await rate(A, 'movie', 1, 4, title(1));
    await rate(B, 'movie', 1, 4);
    await open(B, '#/pair');
    await until(() => !!byKey('delete-data'));
    click(byKey('delete-data'));
    await until(() => !!byKey('delete-word'));
    expect(w.text()).toContain(T.deleteExplain);
    (byKey('delete-word') as HTMLInputElement).value = 'delete';
    byKey('delete-word')!.dispatchEvent(new Event('input'));
    click(byKey('delete-confirm'));
    await until(() => w.text().includes(T.typeDelete));
    expect(await w.marksOf(B.id)).toHaveLength(1);
    (byKey('delete-word') as HTMLInputElement).value = 'DELETE';
    byKey('delete-word')!.dispatchEvent(new Event('input'));
    click(byKey('delete-confirm'));
    await until(() => w.text().includes(T.privateHeading) && w.text().includes(T.dataDeleted));
    expect(await w.marksOf(B.id)).toEqual([]);
    expect(await w.rest.su(`select count(*)::int n from ${S}.members where user_id = $1`, [B.id])).toEqual([{ n: 0 }]);
    expect(await w.rest.su(`select count(*)::int n from ${S}.people where user_id = $1`, [B.id])).toEqual([{ n: 1 }]);
    expect(await w.rest.rpc(A.id, 'both_liked', { p_media: null, p_offset: 0, p_limit: 60, p_language: null })).toMatchObject({ ok: true, items: [] });
  });

  it('a person no longer in a pair, with marks, is told so and offered both controls', async () => {
    await rate(B, 'movie', 1, 4, title(1));
    await w.rest.rpc(A.id, 'remove_partner', { p_me: A.id });
    await open(B, '#/');
    await until(() => w.text().includes(T.notInPair));
    expect(w.text()).toContain(T.privateHeading);
    expect(byKey('download')).not.toBeNull();
    expect(byKey('delete-data')).not.toBeNull();
    click(byKey('download'));
    await until(() => w.downloads.length === 1);
    expect(JSON.parse(w.downloads[0].text)).toMatchObject({ sharing: null, joined_at: null, marks: [{ id: 1 }] });
  });
});

describe('AC-36: a blanked title is fetched again when a page shows it', () => {
  it('through /api/details and save_titles, on the card and in Your ratings', async () => {
    await w.rest.rpc(A.id, 'tap_marks', { p_me: A.id, p_items: [{ media: 'movie', id: 100002, seen: true, title: title(2, { name: 'Old Name' }) }] });
    await rate(A, 'movie', 100004, 3, title(4, { name: 'Old Four' }));
    await w.rest.su(`update ${S}.titles set fetched_at = now() - interval '181 days'`);
    await w.rest.su(`select ${S}.purge_stale_titles()`);
    expect(await w.rest.su(`select name from ${S}.titles order by tmdb_id`)).toEqual([{ name: null }, { name: null }]);
    await open(A, '#/card');
    await until(() => w.root.querySelector('.rating-card h2')?.textContent === 'Invented Film 0002', 'the card filled in');
    expect(w.apiCalls.some((c) => c.path === '/api/details?kind=movie&ids=100002')).toBe(true);
    expect(await w.rest.su(`select name, fetched_at > now() - interval '1 minute' as fresh from ${S}.titles where tmdb_id = 100002`)).toEqual([{ name: 'Invented Film 0002', fresh: true }]);
    location.hash = '#/ratings';
    await until(() => [...w.root.querySelectorAll('.rating-row .stub-name')].map((e) => e.textContent).includes('Invented Film 0004'));
    // each title is asked for once per page load
    expect(w.apiCalls.filter((c) => c.path.startsWith('/api/details')).map((c) => c.path)).toEqual(['/api/details?kind=movie&ids=100002', '/api/details?kind=movie&ids=100004']);
  });

  it('leaves the card as it is when film information is not available', async () => {
    await w.rest.rpc(A.id, 'tap_marks', { p_me: A.id, p_items: [{ media: 'movie', id: 100002, seen: true, title: null }] });
    w.tmdb.mode = 'refused';
    await open(A, '#/card');
    await until(() => w.root.querySelector('.rating-card h2')?.textContent === 'A title whose name is not stored yet');
    await turns(50);
    expect(w.root.querySelector('.rating-card h2')!.textContent).toBe('A title whose name is not stored yet');
  });
});

describe('AC-20 with milestone 2\'s screens', () => {
  it('keeps nothing of A\'s ratings, sharing or delete confirmation after A signs out and B signs in', async () => {
    await rate(A, 'movie', 1, 4, title(1, { name: 'Only A Rated' }));
    await open(A, '#/ratings');
    await until(() => w.text().includes('Only A Rated'));
    location.hash = '#/pair';
    await until(() => !!byKey('delete-data'));
    click(byKey('delete-data'));
    await until(() => !!byKey('delete-word'));
    await w.signOut();
    await until(() => w.text().includes('What have you both liked?'));
    await w.signIn(B);
    await until(() => w.text().includes('You and Person A.'));
    expect(w.text()).not.toContain('Only A Rated');
    expect(byKey('delete-word')).toBeNull();
    location.hash = '#/ratings';
    await until(() => w.text().includes(T.noRatings));
    expect(w.text()).not.toContain('Only A Rated');
  });
});

describe('R1.3-1: Lists after a pair change: bounded re-reads, and an error with "Try again"', () => {
  async function swapToC() {
    await w.add(C);
    await w.rest.rpc(B.id, 'leave_group', { p_me: B.id });
    const inv = await w.rest.rpc<{ code: string }>(A.id, 'create_invite', { p_me: A.id });
    await w.rest.rpc(C.id, 'accept_invite', { p_me: C.id, p_code: inv.code });
  }

  it('the status cannot be read after the list names a new partner: "Could not load this list" and "Try again", which reads the status first', async () => {
    await w.rest.su(`update ${S}.people set user_id = user_id`);
    await rate(A, 'movie', 1, 4, title(1));
    await rate(B, 'movie', 1, 3);
    await open(A, '#/pair');
    await until(() => w.text().includes('You and Person B.'));
    await swapToC();
    await rate(C, 'movie', 1, 4);
    w.rest.hold = (fn) => {
      if (fn === 'my_status') throw new TypeError('fetch failed');
    };
    location.hash = '#/lists';
    await until(() => w.text().includes(T.listError), 'the error');
    expect(w.root.querySelectorAll('[role=alert]')).toHaveLength(1);
    expect(byKey('retry-liked')).not.toBeNull();
    expect(w.root.querySelector('.theirs .what')).toBeNull();
    const reads = w.rest.calls.filter((c) => c.url.endsWith('/rpc/both_liked')).length;
    await turns(200);
    expect(w.rest.calls.filter((c) => c.url.endsWith('/rpc/both_liked')).length).toBe(reads);
    w.rest.hold = undefined;
    click(byKey('retry-liked'));
    await until(() => w.root.querySelector('.theirs .who')?.textContent === 'Person C', 'C on the list');
  });

  it('both_liked itself fails: the error, then "Try again" draws the list', async () => {
    await rate(A, 'movie', 1, 4, title(1));
    await rate(B, 'movie', 1, 3);
    w.rest.hold = (fn) => {
      if (fn === 'both_liked') throw new TypeError('fetch failed');
    };
    await open(A, '#/lists');
    await until(() => w.text().includes(T.listError), 'the error');
    w.rest.hold = undefined;
    click(byKey('retry-liked'));
    await until(() => w.root.querySelector('.theirs .who')?.textContent === 'Person B');
  });

  it('when the list and the status never agree, the page reads again once, then says so: the reads end', async () => {
    await rate(A, 'movie', 1, 4, title(1));
    await rate(B, 'movie', 1, 3);
    // a later migration that changed one function's partner and not the other's: my_status always names another key
    const orig = w.client.rpc.bind(w.client);
    (w.client as unknown as { rpc: unknown }).rpc = async (f: string, args: unknown) => {
      const r = (await orig(f, args as never)) as { data: { partner?: { key: string } } | null };
      if (f === 'my_status' && r.data?.partner) r.data.partner.key = `${'0'.repeat(63)}1`;
      return r;
    };
    await open(A, '#/lists');
    await until(() => w.text().includes(T.listError), 'the error');
    const count = () => w.rest.calls.filter((c) => c.url.endsWith('/rpc/both_liked') || c.url.endsWith('/rpc/my_status')).length;
    const n = count();
    await turns(300);
    expect(count()).toBe(n);
    expect(n).toBeLessThan(10);
    expect(w.root.querySelector('.theirs')).toBeNull();
  });

  it('"Show more" with another partner, and the status cannot be read: the error, not stubs without end', async () => {
    for (const p of [A, B]) await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) select $1, 'movie', g, true, 4 from generate_series(1, 65) g`, [p.id]);
    await open(A, '#/lists');
    await until(() => w.root.querySelectorAll('ul.stubs li.stub:not(.placeholder)').length === 60);
    await swapToC();
    await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) select $1, 'movie', g, true, 4 from generate_series(1, 65) g`, [C.id]);
    w.rest.hold = (fn) => {
      if (fn === 'my_status') throw new TypeError('fetch failed');
    };
    click(byKey('more'));
    await until(() => w.text().includes(T.listError), 'the error');
    expect(byKey('retry-liked')).not.toBeNull();
  });
});

describe('R1.3-3: another person\'s session takes over without a sign-out', () => {
  async function linkOpened(storage: 'working' | 'blocked') {
    if (storage === 'blocked') {
      w.app.stop();
      w = await makeWorld({ storage: null });
      await w.rest.pair(A.id, B.id);
      w.people.push(A, B);
    }
    await w.add(C);
    await w.rest.su(`update ${S}.groups set max_members = 3`);
    const inv = await w.rest.rpc<{ code: string }>(A.id, 'create_invite', { p_me: A.id });
    await w.rest.rpc(B.id, 'leave_group', { p_me: B.id });
    history.replaceState(null, '', `/#invite=${inv.code}`);
    w.app.start();
    await until(() => w.text().includes(T.haveInvitation));
    await w.signIn(B);
    await until(() => w.text().includes('Person A invites you'));
    await w.signIn(C);
    await until(() => w.text().includes(T.privateHeading), 'C, with no invitation');
    expect(w.text()).not.toContain('Person A invites you');
  }

  it('with storage working, C is not offered B\'s invitation, and the stored code is gone', async () => {
    await linkOpened('working');
    expect(localStorage.getItem(INVITE_KEY)).toBeNull();
  });

  it('with storage blocked, the same', async () => {
    await linkOpened('blocked');
  });
});

describe('the grid mix keeps one of each title', () => {
  it('a title of the other\'s that TMDB\'s list also holds shows once', async () => {
    await rate(B, 'movie', 100003, 4, title(3, { name: 'Invented Film 0003', year: 1993 }));
    for (const p of [A, B]) await w.rest.rpc(p.id, 'set_sharing', { p_me: p.id, p_titles: true, p_loved: null });
    w.tmdb.override = (media, page) => (page === 1 ? Array.from({ length: 20 }, (_, i) => fakeResult(media, i + 1)) : undefined);
    await open(A);
    await gridReady();
    expect(names().filter((n) => n === 'Invented Film 0003')).toHaveLength(1);
    expect(names()).toHaveLength(20);
  });
});
