// @vitest-environment jsdom
/**
 * Milestone 4 on the page under jsdom, over the real supabase-js client, migrations 0001 to 0004 and the function's
 * handler with made-up TMDB answers (test/page-world.ts); every title and person is invented. AC-52 (each visit
 * completes the person's own rated titles' details; opening "New for both" stores TMDB's most-voted titles as well
 * known and fetches at most 100 candidates' details; the page says so while it works), AC-54 (films and series apart,
 * reasons), AC-55 (the two "not yet" texts), AC-56 ("Test my suggestions"), AC-57 (the heading), AC-61 (what it is
 * doing; "Some titles could not be checked"), AC-20's new screen, and a stored name that is markup.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { click, closeWorlds, makeWorld, until, type PersonInfo, type World } from './page-world';
import { gate } from './fake-tmdb';
import { CANDIDATE_DETAILS } from '../src/ui/app';
import { needMore, newDetails, partnerNotReady, T } from '../src/core/words';
import { S, uid } from './db';

const A: PersonInfo = { id: uid(1), email: 'person.a@example.com', name: 'Person A' };
const B: PersonInfo = { id: uid(2), email: 'person.b@example.com', name: 'Person B' };
let w: World;

beforeEach(async () => {
  window.localStorage.clear();
  history.replaceState(null, '', '/#/new');
  w = await makeWorld();
  await w.rest.pair(A.id, B.id);
  w.people.push(A, B);
});
afterEach(closeWorlds);

const byKey = (k: string) => w.root.querySelector<HTMLElement>(`[data-key="${k}"]`);
const step = () => byKey('new-step')?.textContent ?? null;
const rows = () => [...w.root.querySelectorAll<HTMLElement>('ul.suggestions > li')];
const turns = async (n: number) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
async function open(p: PersonInfo, hash = '#/new') {
  history.replaceState(null, '', `/${hash}`);
  w.app.start();
  await w.signIn(p);
}

/**
 * Both people have rated 20 films (300001 to 300020, drama, stored with details): A and B liked 1 to 12 and did not
 * like 13 to 20 (those in genre 99). The made-up TMDB's most-voted list is its own dramas (100001 on), which both
 * then score above 0. `bRatings` changes B's; `kind` rates series instead.
 */
async function ready(opts: { bLikesAll?: boolean; kind?: 'movie' | 'tv'; count?: number; bCount?: number } = {}) {
  const kind = opts.kind ?? 'movie';
  const n = opts.count ?? 20;
  await w.rest.su(`insert into ${S}.titles (media, tmdb_id, name, original_name, year, genre_ids, vote_count, fetched_at, maker_ids, cast_ids, rec_ids, runtime, details_at)
    select $1, 300000 + g, 'Rated Invented ' || g, 'Rated Invented ' || g, 1990 + g % 10, case when g <= 12 then array[18] else array[99] end,
           case when g <= 12 then g else 1000 + g end, now(), '{}', '{}', case when g = 1 then array[${kind === 'movie' ? 100150 : 200150}] else '{}'::integer[] end, 100, now()
    from generate_series(1, 20) g`, [kind]);
  await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) select $1, $2, 300000 + g, true, case when g <= 12 then 4 else 1 end from generate_series(1, $3::integer) g`, [A.id, kind, n]);
  await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) select $1, $2, 300000 + g, true, case when g <= 12 or $4 then 4 else 1 end from generate_series(1, $3::integer) g`, [B.id, kind, opts.bCount ?? n, opts.bLikesAll ?? false]);
}
const topCalls = () => w.apiCalls.filter((c) => c.path.includes('list=top'));
const detailIds = () => w.apiCalls.filter((c) => c.path.startsWith('/api/details')).flatMap((c) => new URL(c.path, 'https://x.example').searchParams.get('ids')!.split(',').map(Number));
const done = () => until(() => !!byKey('new-heading') || !!byKey('new-need'), 'New for both drawn');

describe('AC-52, AC-54, AC-57, AC-61: "New for both"', () => {
  it('says what it is doing at each step, stores the most-voted titles as well known, fetches candidates\' details, then lists them with reasons', async () => {
    // B liked every film: B's test cannot pass, so the list is headed as guesses
    await ready({ bLikesAll: true });
    const seeds = gate();
    let held = false;
    w.rest.holdAnswer = (fn) => {
      if (fn !== 'my_seeds' || held) return;
      held = true;
      return seeds.wait;
    };
    const top = gate();
    w.tmdb.hold = (u) => (u.pathname === '/3/discover/movie' && u.searchParams.get('page') === '1' && !u.searchParams.has('primary_release_date.gte') ? top.wait : undefined);
    await open(A);
    await until(() => step() === T.newWellKnown, 'the well-known step');
    expect(w.root.querySelector('[role="status"][data-key="new-step"]')).not.toBeNull();
    top.open();
    await until(() => held, 'my_seeds held');
    expect(step()).toBe(T.newSeeds);
    seeds.open();
    w.rest.holdAnswer = undefined;
    await done();
    // the made-up most-voted list has 200 films: 10 pages, all stored as well known
    expect(topCalls().map((c) => new URL(c.path, 'https://x.example').searchParams.get('page'))).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
    expect(Number((await w.rest.su<{ n: number }>(`select count(*)::int as n from ${S}.titles where well_known`))[0].n)).toBe(200);
    // at most 100 candidates' details a visit: A's seed 100150 first, then the well-known films by votes
    const ids = detailIds();
    expect(ids.length).toBe(CANDIDATE_DETAILS);
    expect(ids[0]).toBe(100150);
    expect(byKey('new-heading')!.textContent).toBe(T.guesses);
    expect(rows().length).toBe(30);
    expect(rows()[0].textContent).toContain('TMDB recommends it for \u201cRated Invented 1\u201d, which you both liked');
    expect(w.root.textContent).toContain(T.wellKnown);
    expect(w.root.textContent).not.toContain(T.someUnchecked);
    // no score, no rating of B's on the screen
    expect(w.root.querySelector('.suggestions')!.textContent).not.toMatch(/Loved|Liked|score/);
  });

  it('does the fetching once a visit: a second opening asks only new_for_both', async () => {
    await ready();
    await open(A);
    await done();
    const before = [topCalls().length, detailIds().length];
    location.hash = '#/lists';
    await until(() => !byKey('new-heading'));
    location.hash = '#/new';
    await until(() => !!byKey('new-heading'), 'drawn again');
    await turns(20);
    expect([topCalls().length, detailIds().length]).toEqual(before);
    expect(w.rest.calls.filter((c) => c.url.endsWith('/new_for_both')).length).toBe(3);
  });

  it('AC-61: when details cannot be fetched it ranks what it has and says "Some titles could not be checked"', async () => {
    await ready();
    w.tmdb.mode = 'down';
    await open(A);
    await done();
    expect(w.root.textContent).toContain(T.someUnchecked);
    // nothing well known could be stored, and A's seed has no listing: nothing to list, said plainly
    expect(w.root.textContent).toContain(T.noSuggestions);
  });

  it('AC-57: the heading says it did better than popular titles only when both people\'s tests pass', async () => {
    // B liked every film: B's test fails (no film not liked), so the heading says guesses
    await ready({ bLikesAll: true });
    await open(A);
    await done();
    expect(byKey('new-heading')!.textContent).toBe(T.guesses);
    // B did not like 13 to 20 after all: both tests pass (liked dramas with few votes, the rest with many)
    await w.rest.su(`update ${S}.marks set rating = 1 where user_id = $1 and tmdb_id between 300013 and 300020`, [B.id]);
    location.hash = '#/lists';
    await until(() => !byKey('new-heading'));
    location.hash = '#/new';
    await until(() => byKey('new-heading')?.textContent === T.tested, 'the tested heading');
  });

  it('AC-56: "Test my suggestions" shows the person\'s own numbers', async () => {
    await ready();
    await open(A);
    await done();
    click(byKey('test-mine'));
    await until(() => !!byKey('test-result'), 'the result');
    const text = byKey('test-result')!.textContent!;
    expect(text).toContain('a title you liked scored higher');
    expect(text).toMatch(/\d+%/);
    const r = await w.rest.rpc<{ liked: number; not_liked: number }>(A.id, 'test_suggestions', { p_media: 'movie' });
    expect([r.liked, r.not_liked]).toEqual([12, 8]);
  });

  it('films and series apart: the Series tab asks for series only', async () => {
    await ready({ kind: 'tv' });
    await open(A);
    await done();
    // films: nobody has rated any
    expect(byKey('new-need')!.textContent).toBe(needMore(20, 'movie'));
    click(byKey('new-tv'));
    await until(() => !!byKey('new-heading'), 'series drawn');
    expect(rows().length).toBeGreaterThan(0);
    for (const r of rows()) expect(r.dataset.row!.startsWith('tv:')).toBe(true);
    expect(topCalls().every((c) => c.path.includes('kind=tv'))).toBe(true);
  });

  it('a stored name that is markup shows as text in a reason and a row', async () => {
    await ready();
    await w.rest.su(`update ${S}.titles set name = '<img src=x onerror="window.__pwned=1">' where tmdb_id = 300001`);
    await open(A);
    await done();
    expect(w.root.querySelector('.suggestions img[src="x"]')).toBeNull();
    expect(w.root.textContent).toContain('<img src=x onerror="window.__pwned=1">');
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
  });
});

describe('AC-55: before both have rated enough', () => {
  it('says how many more the person needs', async () => {
    await ready({ count: 17 });
    await open(A);
    await done();
    expect(byKey('new-need')!.textContent).toBe(needMore(3, 'movie'));
    expect(topCalls()).toEqual([]);
  });

  it('says "<name> has not rated enough yet" without a number when the person has', async () => {
    await ready({ bCount: 5 });
    await open(A);
    await done();
    expect(byKey('new-need')!.textContent).toBe(partnerNotReady('Person B'));
    expect(byKey('new-need')!.textContent).not.toMatch(/\d/);
  });

  it('the partner left elsewhere: no_partner reads the status once and says so, with no loop', async () => {
    await ready();
    await open(A);
    await done();
    await w.rest.rpc(B.id, 'leave_group', { p_me: B.id });
    location.hash = '#/lists';
    await until(() => !byKey('new-heading'));
    location.hash = '#/new';
    await until(() => w.root.textContent!.includes(T.inviteFirst), 'alone');
    await turns(60);
    const asked = w.rest.calls.filter((c) => c.url.endsWith('/new_for_both')).length;
    await turns(60);
    expect(w.rest.calls.filter((c) => c.url.endsWith('/new_for_both')).length).toBe(asked);
    expect(asked).toBeLessThanOrEqual(4);
  });

  it('alone: "Invite the other person first"', async () => {
    await w.rest.rpc(A.id, 'remove_partner', { p_me: A.id });
    await open(A);
    await until(() => w.root.textContent!.includes(T.inviteFirst), 'alone');
  });
});

describe('AC-52: each visit completes the details of the person\'s own rated titles', () => {
  it('asks missing_details on load, fetches those titles\' details and saves them', async () => {
    // A rated three made-up films TMDB knows, stored without details
    for (const n of [1, 2, 3]) await w.rest.rpc(A.id, 'set_marks', { p_me: A.id, p_items: [{ media: 'movie', id: 100000 + n, seen: true, rating: 4, skipped: false, title: null }] });
    await open(A, '#/rate');
    await until(async () => Number((await w.rest.su<{ n: number }>(`select count(*)::int as n from ${S}.titles where details_at is not null`))[0].n) === 3, 'details saved');
    const row = (await w.rest.su<{ maker_ids: number[]; cast_ids: number[]; rec_ids: number[]; runtime: number }>(`select maker_ids, cast_ids, rec_ids, runtime from ${S}.titles where tmdb_id = 100001`))[0];
    expect(row).toEqual({ maker_ids: [900001], cast_ids: [800002, 800003, 800004, 800005, 800006], rec_ids: [100002, 100003], runtime: 91 });
    expect(detailIds().sort()).toEqual([100001, 100002, 100003]);
    // nothing of B's is asked
    expect(w.rest.calls.filter((c) => c.url.endsWith('/missing_details')).every((c) => c.who === A.id)).toBe(true);
  });

  it('a title TMDB does not know is asked once a visit, and the rounds stop', async () => {
    await w.rest.rpc(A.id, 'set_marks', { p_me: A.id, p_items: [{ media: 'movie', id: 999999, seen: true, rating: 4, skipped: false, title: null }] });
    await open(A, '#/rate');
    await until(() => detailIds().length > 0, 'the details asked');
    await turns(40);
    // the round saved nothing, so the visit asks no more
    expect(w.rest.calls.filter((c) => c.url.endsWith('/missing_details')).length).toBe(1);
    expect(detailIds()).toEqual([999999]);
  });
});

describe('AC-20: "New for both" after a change of person', () => {
  it('keeps nothing of A\'s after A signs out and B signs in, and drops A\'s answer in flight', async () => {
    await ready();
    await open(A);
    await done();
    expect(rows().length).toBe(30);
    const held = gate();
    let holding = false;
    w.rest.holdAnswer = (fn, who) => {
      if (fn !== 'new_for_both' || who !== A.id || holding) return;
      holding = true;
      return held.wait;
    };
    click(byKey('new-tv'));
    await until(() => holding, 'A\'s series read held');
    await w.signOut();
    await w.signIn(B);
    await until(() => w.app.person?.id === B.id && (!!byKey('new-heading') || !!byKey('new-need')), 'B\'s screen');
    held.open();
    w.rest.holdAnswer = undefined;
    await turns(40);
    // B's own list of films: the first tab again, nothing of A's series read drawn
    expect(byKey('new-movie')!.getAttribute('aria-pressed')).toBe('true');
    expect(w.rest.calls.filter((c) => c.url.endsWith('/new_for_both') && c.who === B.id).length).toBeGreaterThan(0);
    const bList = await w.rest.rpc<{ items: { id: number }[] }>(B.id, 'new_for_both', { p_media: 'movie' });
    expect(rows().map((r) => r.dataset.row)).toEqual(bList.items.map((x) => `movie:${x.id}`));
  });
});

describe('AC-61: the step that fetches candidates says how many', () => {
  it('"Checking the details of N titles"', async () => {
    await ready();
    const det = gate();
    let holding = false;
    w.tmdb.hold = (u) => {
      if (!/^\/3\/movie\/\d+$/.test(u.pathname) || holding) return undefined;
      holding = true;
      return det.wait;
    };
    await open(A);
    await until(() => holding && step() === newDetails(CANDIDATE_DETAILS), 'the details step');
    det.open();
    w.tmdb.hold = undefined;
    await done();
  });
});
