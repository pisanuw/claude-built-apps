/**
 * Milestone 4 in the function (src/server/api.ts, src/server/tmdb.ts), with made-up TMDB answers and invented titles
 * and people only: `/api/titles?kind=&list=top&page=` (TMDB's 500 most-voted titles of a kind, AC-52; AC-17's 400s)
 * and the details `/api/details` now carries (AC-52: running time, directors or creators, first 5 cast,
 * recommendations), brought inside the bounds of the database's _valid_details.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { handle, titleParams, type ApiDeps, type HealthMemo, type Membership } from '../src/server/api';
import { mapDetails } from '../src/server/tmdb';
import { makeBackend, type AppClient } from '../src/app/backend';
import { TOP_PAGES, validDetails, type DetailItem } from '../src/core/title';
import { fakeResult, fakeTmdb, GOOD_TOKEN, type FakeTmdb } from './fake-tmdb';

let tmdb: FakeTmdb;
let memo: HealthMemo;
let who: Membership;
const deps = (over: Partial<ApiDeps> = {}): ApiDeps => ({ token: () => GOOD_TOKEN, tmdbFetch: tmdb.fetch, membership: async () => who, now: () => 0, health: memo, ...over });
const get = (path: string, auth: string | null = 'Bearer signed.in.token') => handle({ method: 'GET', path, headers: auth ? { authorization: auth } : {} }, deps());
const body = (r: { body: string }) => JSON.parse(r.body) as Record<string, unknown>;

beforeEach(() => {
  tmdb = fakeTmdb(600);
  memo = {};
  who = 'member';
});

describe('AC-52, AC-17: /api/titles?list=top, TMDB\'s most-voted titles of a kind', () => {
  it('takes kind, list=top and a page from 1 to 25, and nothing else', async () => {
    expect(titleParams('kind=movie&list=top&page=1')).toEqual({ kind: 'movie', top: true, page: 1 });
    expect(titleParams(`kind=tv&list=top&page=${TOP_PAGES}`)).toEqual({ kind: 'tv', top: true, page: 25 });
    const bad = ['kind=movie&list=top', 'kind=movie&list=top&page=0', 'kind=movie&list=top&page=26', 'kind=movie&list=top&page=01', 'kind=movie&list=bottom&page=1',
      'kind=film&list=top&page=1', 'kind=movie&list=top&page=1&decade=1990', 'kind=movie&list=top&page=1&language=en', 'list=top&page=1', 'kind=movie&list=top&list=top&page=1'];
    for (const q of bad) expect([q, (await get(`/api/titles?${q}`)).status]).toEqual([q, 400]);
    expect(tmdb.calls).toEqual([]);
    expect((await get('/api/titles?kind=movie&list=top&page=1', null)).status).toBe(401);
    who = 'not_member';
    expect((await get('/api/titles?kind=movie&list=top&page=1')).status).toBe(403);
    expect(tmdb.calls).toEqual([]);
  });

  it('asks TMDB for the most-voted list of any year and language, adult titles left out, and maps it as the grid does', async () => {
    const r = await get('/api/titles?kind=tv&list=top&page=3');
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('private, max-age=86400');
    const b = body(r) as { page: number; more: boolean; items: { id: number }[] };
    expect([b.page, b.more, b.items.length]).toEqual([3, true, 20]);
    const u = new URL(tmdb.calls[0].url);
    expect(u.pathname).toBe('/3/discover/tv');
    expect(Object.fromEntries(u.searchParams)).toEqual({ include_adult: 'false', sort_by: 'vote_count.desc', page: '3' });
    // page 25 is the last one "New for both" reads, whatever TMDB has beyond it
    expect((body(await get('/api/titles?kind=movie&list=top&page=25')) as { more: boolean }).more).toBe(false);
    // a shorter list ends where TMDB's ends
    tmdb.total = 30;
    expect((body(await get('/api/titles?kind=movie&list=top&page=2')) as { more: boolean }).more).toBe(false);
  });
});

describe('AC-52: the details /api/details carries', () => {
  it('maps a film: its directors (no other crew), the first 5 cast by billing order, its recommendations, its running time', () => {
    const raw = {
      id: 10, runtime: 128,
      credits: {
        crew: [{ id: 1, job: 'Writer' }, { id: 2, job: 'Director' }, { id: 3, job: 'Director' }, { id: 2, job: 'Director' }, { id: 'x', job: 'Director' }],
        cast: [{ id: 50, order: 3 }, { id: 51, order: 0 }, { id: 52, order: 1 }, { id: 53, order: 2 }, { id: 54, order: 4 }, { id: 55, order: 5 }, { id: 51, order: 6 }],
      },
      recommendations: { results: [{ id: 20 }, { id: 21, adult: true }, { id: 10 }, { id: 22 }, { id: 20 }, { id: -1 }] },
    };
    expect(mapDetails('movie', raw)).toEqual({ runtime: 128, makers: [2, 3], cast: [51, 52, 53, 50, 54], recs: [20, 22] });
  });

  it('maps a series: its creators and the first episode run time', () => {
    expect(mapDetails('tv', { id: 5, episode_run_time: [42, 60], created_by: [{ id: 7 }, { id: 8 }], credits: { cast: [{ id: 9, order: 0 }], crew: [{ id: 99, job: 'Director' }] }, recommendations: { results: [{ id: 6 }] } }))
      .toEqual({ runtime: 42, makers: [7, 8], cast: [9], recs: [6] });
  });

  it('brings every value inside the database\'s bounds: no running time of another shape, at most 10 makers, 5 cast and 20 recommendations', () => {
    const many = (n: number, from: number) => Array.from({ length: n }, (_, i) => ({ id: from + i, job: 'Director', order: i }));
    const d = mapDetails('movie', { id: 1, runtime: 100001, credits: { crew: many(30, 100), cast: many(30, 200) }, recommendations: { results: Array.from({ length: 40 }, (_, i) => ({ id: 300 + i })) } });
    expect([d.runtime, d.makers.length, d.cast.length, d.recs.length]).toEqual([null, 10, 5, 20]);
    expect(validDetails(d)).toBe(true);
    for (const odd of [null, 'x', 7, [], { runtime: -5 }, { runtime: 9.5 }, { credits: 'x', recommendations: [] }, { episode_run_time: 'x' }, { credits: { cast: [{ order: 'x', id: 4 }, null] } }])
      for (const media of ['movie', 'tv'] as const) {
        const m = mapDetails(media, odd);
        expect([odd, validDetails(m)]).toEqual([odd, true]);
      }
    expect(mapDetails('movie', {})).toEqual({ runtime: null, makers: [], cast: [], recs: [] });
    expect(validDetails({ runtime: null, makers: [1, 1], cast: [], recs: [] })).toBe(false);
  });

  it('/api/details asks TMDB once a title, with credits and recommendations appended, and answers listing fields and details', async () => {
    const r = await get('/api/details?kind=tv&ids=200004,200002');
    expect(r.status).toBe(200);
    const items = (body(r) as { items: DetailItem[] }).items;
    expect(items.map((x) => x.id)).toEqual([200004, 200002]);
    expect(items[1]).toMatchObject({ media: 'tv', id: 200002, name: fakeResult('tv', 2).name, details: { runtime: 42, makers: [700002], recs: [200003, 200004] } });
    expect(items[1].details!.cast).toHaveLength(5);
    for (const c of tmdb.calls) expect(new URL(c.url).searchParams.get('append_to_response')).toBe('credits,recommendations');
    for (const x of items) expect(validDetails(x.details!)).toBe(true);
    expect((body(r) as { gone: number[] }).gone).toEqual([]);
  });

  it('R4.1-3: an id TMDB no longer knows (404) is listed in gone, in the order asked, and left out of items', async () => {
    // 200999 and 200998 are beyond the made-up list
    const r = await get('/api/details?kind=tv&ids=200999,200003,200998');
    expect(r.status).toBe(200);
    const b = body(r) as { items: DetailItem[]; gone: number[] };
    expect(b.items.map((x) => x.id)).toEqual([200003]);
    expect(b.gone).toEqual([200999, 200998]);
  });

  it('R4.1-3 reopened: an answer that is no usable title (another id, no name, not an object) is listed in gone too', async () => {
    tmdb.detailsOf = (media, id) => {
      if (id === 100005) return { ...fakeResult(media, 6), id: 100006 }; // another id: merged, or not the title asked for
      if (id === 100007) return { ...fakeResult(media, 7), title: '', original_title: '' }; // no name
      return undefined;
    };
    const plain = tmdb.fetch;
    tmdb.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      // a JSON answer that is no object
      if (String(input).includes('/3/movie/100009?')) return Response.json([1, 2]);
      return plain(input, init);
    }) as typeof fetch;
    const b = body(await get('/api/details?kind=movie&ids=100005,100007,100008,100009')) as { items: DetailItem[]; gone: number[] };
    expect(b.items.map((x) => x.id)).toEqual([100008]);
    expect(b.gone).toEqual([100005, 100007, 100009]);
  });

  it('Manager\'s re-check (D-109): one failing request no longer fails its call; the others come, and the failed id is in neither list', async () => {
    const plain = tmdb.fetch;
    tmdb.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const u = String(input);
      if (u.includes('/3/movie/100003?')) return new Response('{"status_message":"Internal error."}', { status: 500 });
      if (u.includes('/3/movie/100004?')) return new Response('x'.repeat(2_000_001), { status: 200 }); // over the 2 MB cap
      return plain(input, init);
    }) as typeof fetch;
    const r = await get('/api/details?kind=movie&ids=100002,100003,100004,100005');
    expect(r.status).toBe(200);
    const b = body(r) as { items: DetailItem[]; gone: number[] };
    expect(b.items.map((x) => x.id)).toEqual([100002, 100005]);
    expect(b.gone).toEqual([]);
    // every request failing is still the function's 503, and a refusal fails the whole call as before
    tmdb.fetch = plain;
    tmdb.mode = 'error';
    expect((await get('/api/details?kind=movie&ids=100002,100003')).status).toBe(503);
    tmdb.mode = 'refused';
    expect(body(await get('/api/details?kind=movie&ids=100002'))).toEqual({ error: 'tmdb', tmdb: 'refused' });
  });
});

describe('R4.1-3: the page\'s client reads gone', () => {
  const client = { auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) }, rpc: async () => ({ data: null, error: null }) } as unknown as AppClient;
  const answering = (b: unknown) => makeBackend(client, async () => Response.json(b));
  it('counts as gone only ids that were asked for, and no gone field as none', async () => {
    expect(await answering({ items: [], gone: [5, 99, '6'] }).details('movie', [5, 6])).toEqual({ items: [], gone: [5] });
    expect(await answering({ items: [] }).details('movie', [5])).toEqual({ items: [], gone: [] });
    await expect(answering({ gone: [5] }).details('movie', [5])).rejects.toThrow();
  });
});
