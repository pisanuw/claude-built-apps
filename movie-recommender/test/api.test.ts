/**
 * The function `api` (src/server/api.ts, src/server/tmdb.ts, src/server/netlify.ts) with made-up TMDB answers
 * (test/fake-tmdb.ts): AC-17 (`/api/titles`: 401, 400, 403, the mapped fields only, the token in no answer or log
 * line), AC-18 (`/api/health`, remembered 10 minutes), and S3-1 (the mapping brings every value inside the title
 * bounds: every mapped item passes tap_marks without bad_input, and a nameless result is left out). Membership is
 * asked of migration 0001 itself, through a small Data API stand-in (test/pglite-rest.ts).
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { bearerOf, detailParams, handle, HEALTH_MEMO_MS, membershipVia, routeOf, titleParams, type ApiDeps, type HealthMemo, type Membership } from '../src/server/api';
import { cleanText, cut, discover, mapResult } from '../src/server/tmdb';
import { envValues, handler } from '../src/server/netlify';
import { TITLE_FIELDS, validTitle, type TitleItem } from '../src/core/title';
import { fakeResult, fakeTmdb, GOOD_TOKEN, type FakeTmdb } from './fake-tmdb';
import { PgRest, tokenFor } from './pglite-rest';
import { S, titleItem, uid } from './db';

const A = uid(1);
const B = uid(2);
const C = uid(3);
let tmdb: FakeTmdb;
let memo: HealthMemo;
let now: number;
let who: Membership;
let token: string | undefined;

const deps = (over: Partial<ApiDeps> = {}): ApiDeps => ({
  token: () => token,
  tmdbFetch: tmdb.fetch,
  membership: async () => who,
  now: () => now,
  health: memo,
  ...over,
});
const titles = (query: string, auth: string | null = 'Bearer signed.in.token', d = deps()) =>
  handle({ method: 'GET', path: `/api/titles?${query}`, headers: auth ? { Authorization: auth } : {} }, d);
const body = (r: { body: string }) => JSON.parse(r.body) as Record<string, unknown>;

beforeEach(() => {
  tmdb = fakeTmdb();
  memo = {};
  now = 1_000_000;
  who = 'member';
  token = GOOD_TOKEN;
});

describe('AC-17: /api/titles', () => {
  it('answers 401 without a signed-in token, before it reads anything else', async () => {
    for (const auth of [null, 'Basic abc', 'Bearer ', 'bearer', `Bearer ${'x'.repeat(4097)}`, 'Bearer a b']) {
      const r = await titles('kind=movie&decade=1990&page=1', auth);
      expect([auth, r.status]).toEqual([auth, 401]);
    }
    expect(tmdb.calls).toEqual([]);
    who = 'unauthorized';
    expect((await titles('kind=movie&decade=1990&page=1')).status).toBe(401);
  });

  it('answers 403 to a non-member, and 503 when membership cannot be checked', async () => {
    who = 'not_member';
    const r = await titles('kind=movie&decade=1990&page=1');
    expect([r.status, body(r)]).toEqual([403, { error: 'not_member' }]);
    who = 'unavailable';
    expect((await titles('kind=tv&decade=1990&page=1')).status).toBe(503);
    expect(tmdb.calls).toEqual([]);
  });

  it('answers 400 to any other parameter or value, and to a parameter given twice', async () => {
    const bad = [
      '', 'kind=movie', 'kind=movie&decade=1990', 'kind=film&decade=1990&page=1', 'kind=movie&decade=1940&page=1', 'kind=movie&decade=2030&page=1', 'kind=movie&decade=1995&page=1',
      'kind=movie&decade=1990&page=0', 'kind=movie&decade=1990&page=501', 'kind=movie&decade=1990&page=01', 'kind=movie&decade=1990&page=1.5',
      'kind=movie&decade=1990&page=-1', 'kind=movie&decade=1990&page=1&language=xx', 'kind=movie&decade=1990&page=1&language=FR',
      'kind=movie&decade=1990&page=1&language=fr&language=en', 'kind=movie&decade=1990&page=1&language=', 'kind=movie&decade=1990&page=1&kind=tv', 'kind=movie&kind=tv&page=1',
      'kind=MOVIE&decade=1990&page=1', `kind=movie&decade=1990&page=1&x=${'y'.repeat(300)}`, 'kind=movie&decade=1990&page=',
    ];
    for (const q of bad) expect([q, (await titles(q)).status]).toEqual([q, 400]);
    expect(tmdb.calls).toEqual([]);
    expect(titleParams('page=500&kind=tv&decade=1990')).toEqual({ kind: 'tv', decade: 1990, page: 500, language: null });
  });

  it('answers a member the mapped fields only, asking TMDB for the decade, most votes first, without adult titles', async () => {
    const r = await titles('kind=movie&decade=1990&page=2');
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('private, max-age=86400');
    const b = body(r) as { page: number; more: boolean; items: TitleItem[] };
    expect(Object.keys(b).sort()).toEqual(['items', 'more', 'page']);
    expect(b.page).toBe(2);
    expect(b.more).toBe(true);
    expect(b.items).toHaveLength(20);
    for (const it of b.items) expect(Object.keys(it).sort()).toEqual([...TITLE_FIELDS].sort());
    expect(b.items[0]).toEqual({ media: 'movie', id: 100021, name: 'Invented Film 0021', originalName: 'Invented Film 0021', year: 1991, poster: '/invmovie21.jpg', language: 'fr', genreIds: [18, 35], voteCount: 99979 });
    const u = new URL(tmdb.calls[0].url);
    expect(u.origin + u.pathname).toBe('https://api.themoviedb.org/3/discover/movie');
    expect(Object.fromEntries(u.searchParams)).toEqual({ include_adult: 'false', 'primary_release_date.gte': '1990-01-01', 'primary_release_date.lte': '1999-12-31', sort_by: 'vote_count.desc', page: '2' });
    await titles('kind=tv&decade=1990&page=10');
    const t = new URL(tmdb.calls[1].url);
    expect(t.pathname).toBe('/3/discover/tv');
    expect(Object.fromEntries(t.searchParams)).toEqual({ include_adult: 'false', 'first_air_date.gte': '1990-01-01', 'first_air_date.lte': '1999-12-31', sort_by: 'vote_count.desc', page: '10' });
    expect(body(await titles('kind=tv&decade=1990&page=10')).more).toBe(false);
  });

  it('answers 503 with one word when the token is missing or TMDB fails, and never TMDB\'s reply', async () => {
    token = undefined;
    expect(body(await titles('kind=movie&decade=1990&page=1'))).toEqual({ error: 'tmdb', tmdb: 'missing' });
    token = 'a-wrong-token';
    const refused = await titles('kind=movie&decade=1990&page=1');
    expect([refused.status, body(refused)]).toEqual([503, { error: 'tmdb', tmdb: 'refused' }]);
    expect(refused.body).not.toContain('Invalid API key');
    token = GOOD_TOKEN;
    tmdb.mode = 'down';
    expect(body(await titles('kind=movie&decade=1990&page=1'))).toEqual({ error: 'tmdb', tmdb: 'unreachable' });
    tmdb.mode = 'error';
    expect(body(await titles('kind=movie&decade=1990&page=1'))).toEqual({ error: 'tmdb', tmdb: 'unreachable' });
    tmdb.mode = 'ok';
    tmdb.override = () => undefined;
    const broken = fakeTmdb();
    broken.fetch = (async () => new Response('not json', { status: 200 })) as typeof fetch;
    expect(body(await titles('kind=movie&decade=1990&page=1', 'Bearer t', deps({ tmdbFetch: broken.fetch })))).toEqual({ error: 'tmdb', tmdb: 'unreachable' });
    const huge = (async () => new Response(' '.repeat(2_000_001), { status: 200 })) as typeof fetch;
    expect(body(await titles('kind=movie&decade=1990&page=1', 'Bearer t', deps({ tmdbFetch: huge })))).toEqual({ error: 'tmdb', tmdb: 'unreachable' });
  });

  it('sends the token only to TMDB, and never in an answer or a log line, whatever happens', async () => {
    const SENTINEL = 'SENTINEL-token-7f3a9c';
    const logs: string[] = [];
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((k) => vi.spyOn(console, k).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(' '))));
    try {
      const out: string[] = [];
      for (const mode of ['ok', 'refused', 'down', 'error'] as const) {
        tmdb.mode = mode;
        for (const t of [SENTINEL, GOOD_TOKEN]) {
          token = t;
          memo.state = undefined;
          for (const r of [await titles('kind=movie&decade=1990&page=1'), await handle({ method: 'GET', path: '/api/health' }, deps()), await titles('bad=1')])
            out.push(JSON.stringify(r));
        }
      }
      expect(out.join('\n')).not.toContain(SENTINEL);
      expect(out.join('\n')).not.toContain(GOOD_TOKEN);
      expect(logs.join('\n')).not.toContain(SENTINEL);
      expect(tmdb.calls.every((c) => c.url.startsWith('https://api.themoviedb.org/3/') && !c.url.includes(SENTINEL))).toBe(true);
    } finally {
      for (const s of spies) s.mockRestore();
    }
  });

  it('answers 404 to another path and 405 to another method', async () => {
    expect((await handle({ method: 'GET', path: '/api/people' }, deps())).status).toBe(404);
    expect((await handle({ method: 'POST', path: '/api/titles?kind=movie&decade=1990&page=1', headers: { authorization: 'Bearer x' } }, deps())).status).toBe(405);
    expect((await handle({ method: 'POST', path: '/api/health' }, deps())).status).toBe(405);
    expect(routeOf('/.netlify/functions/api/titles/')).toBe('/titles');
    expect(routeOf('/api')).toBe('/');
    expect(bearerOf({ AUTHORIZATION: 'Bearer abc.def' })).toBe('abc.def');
  });

  it('marks every answer noindex itself, whatever Netlify does with _headers', async () => {
    const answers = [
      await handle({ method: 'GET', path: '/api/health' }, deps()),
      await handle({ method: 'GET', path: '/api/people' }, deps()),
      await handle({ method: 'GET', path: '/api/titles?kind=movie&decade=1990&page=1' }, deps()),
      await titles('kind=movie&decade=1990&page=1'),
    ];
    expect(answers.map((r) => r.status)).toEqual([200, 404, 401, 200]);
    for (const r of answers) expect(r.headers['x-robots-tag']).toBe('noindex, nofollow');
  });
});

describe('AC-27, AC-28, AC-36: decades, the language filter and /api/details', () => {
  it('asks TMDB for any decade from the 1950s to the 2020s, and for one original language from the fixed list', async () => {
    for (const decade of [1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020]) expect([decade, (await titles(`kind=tv&decade=${decade}&page=1`)).status]).toEqual([decade, 200]);
    const u = new URL(tmdb.calls[0].url);
    expect([u.searchParams.get('first_air_date.gte'), u.searchParams.get('first_air_date.lte')]).toEqual(['1950-01-01', '1959-12-31']);
    expect(u.searchParams.has('with_original_language')).toBe(false);
    expect((await titles('kind=movie&decade=2020&page=3&language=ko')).status).toBe(200);
    const k = new URL(tmdb.calls.at(-1)!.url);
    expect(Object.fromEntries(k.searchParams)).toEqual({ include_adult: 'false', 'primary_release_date.gte': '2020-01-01', 'primary_release_date.lte': '2029-12-31', sort_by: 'vote_count.desc', page: '3', with_original_language: 'ko' });
    expect(titleParams('kind=movie&decade=1950&page=1&language=ja')).toEqual({ kind: 'movie', decade: 1950, page: 1, language: 'ja' });
  });

  it('/api/details: 401, 400 and 403 as /api/titles; then the mapped listing fields of at most 20 ids', async () => {
    const det = (query: string, auth: string | null = 'Bearer signed.in.token', d = deps()) =>
      handle({ method: 'GET', path: `/api/details?${query}`, headers: auth ? { Authorization: auth } : {} }, d);
    expect((await det('kind=movie&ids=1', null)).status).toBe(401);
    const bad = ['', 'kind=movie', 'ids=1', 'kind=film&ids=1', 'kind=movie&ids=', 'kind=movie&ids=0', 'kind=movie&ids=1,1', 'kind=movie&ids=1,,2', 'kind=movie&ids=01',
      'kind=movie&ids=a', 'kind=movie&ids=1&x=1', 'kind=movie&kind=tv&ids=1', `kind=movie&ids=${Array.from({ length: 21 }, (_, i) => i + 1).join(',')}`, 'kind=movie&ids=2147483648'];
    for (const q of bad) expect([q, (await det(q)).status]).toEqual([q, 400]);
    expect(detailParams(`kind=tv&ids=${Array.from({ length: 20 }, (_, i) => i + 1).join(',')}`)?.ids).toHaveLength(20);
    who = 'not_member';
    expect((await det('kind=movie&ids=1')).status).toBe(403);
    expect(tmdb.calls).toEqual([]);
    who = 'member';
    const r = await det('kind=movie&ids=100003,100001,999999');
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('private, max-age=86400');
    const items = (body(r) as { items: TitleItem[] }).items;
    // an id TMDB does not know (999999) is left out; genres come from the details' objects
    expect(items.map((i) => i.id)).toEqual([100003, 100001]);
    // M4 adds the details beside the listing fields (AC-52; test/api-m4.test.ts maps them)
    expect(items[1]).toEqual({ media: 'movie', id: 100001, name: 'Invented Film 0001', originalName: 'Invented Film 0001', year: 1991, poster: '/invmovie1.jpg', language: 'en', genreIds: [18, 35], voteCount: 99999,
      details: { runtime: 91, makers: [900001], cast: [800002, 800003, 800004, 800005, 800006], recs: [100002, 100003] } });
    for (const it of items) expect(Object.keys(it).sort()).toEqual([...TITLE_FIELDS, 'details'].sort());
    expect(tmdb.calls.map((c) => new URL(c.url).pathname).sort()).toEqual(['/3/movie/100001', '/3/movie/100003', '/3/movie/999999']);
    const tv = body(await det('kind=tv&ids=200002')) as { items: TitleItem[] };
    expect(tv.items[0]).toMatchObject({ media: 'tv', id: 200002, name: 'Invented Series 0002' });
    tmdb.mode = 'refused';
    expect(body(await det('kind=movie&ids=100001'))).toEqual({ error: 'tmdb', tmdb: 'refused' });
    tmdb.mode = 'ok';
    token = undefined;
    expect(await det('kind=movie&ids=100001')).toMatchObject({ status: 503, body: '{"error":"tmdb","tmdb":"missing"}' });
  });
});

describe('S3-1: the mapping brings every TMDB value inside the title bounds', () => {
  const odd = [
    { ...fakeResult('movie', 1), title: 'N'.repeat(400), original_title: '🎬'.repeat(350) },
    { ...fakeResult('movie', 2), genre_ids: Array.from({ length: 12 }, (_, i) => i + 1) },
    { ...fakeResult('movie', 3), release_date: '1869-12-31' },
    { ...fakeResult('movie', 4), release_date: '2101-01-01' },
    { ...fakeResult('movie', 5), release_date: 'soon' },
    { ...fakeResult('movie', 6), poster_path: 'https://elsewhere.example/x.jpg' },
    { ...fakeResult('movie', 7), poster_path: '/x.gif' },
    { ...fakeResult('movie', 8), original_language: 'eng' },
    { ...fakeResult('movie', 9), title: '', original_title: '' },
    { ...fakeResult('movie', 10), title: '   ', original_title: null },
    { ...fakeResult('movie', 11), title: '', original_title: 'Only Original' },
    { ...fakeResult('movie', 12), title: 'A\u0000B\ud800C', vote_count: -5, genre_ids: [0, -1, 1.5, '7', 9] },
    { ...fakeResult('movie', 13), vote_count: 1e12 },
    { ...fakeResult('movie', 14), id: 0 },
    { ...fakeResult('movie', 15), poster_path: `/${'a'.repeat(97)}.jpg` },
    null,
    'not a result',
  ];

  it('cuts, nulls and leaves out as the rule says', () => {
    const got = odd.map((r) => mapResult('movie', r));
    expect(Array.from(got[0]!.name)).toHaveLength(300);
    expect(Array.from(got[0]!.originalName)).toHaveLength(300);
    expect(got[0]!.originalName).toBe('🎬'.repeat(300));
    expect(got[1]!.genreIds).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect([got[2]!.year, got[3]!.year, got[4]!.year]).toEqual([null, null, null]);
    expect([got[5]!.poster, got[6]!.poster, got[14]!.poster]).toEqual([null, null, null]);
    expect(got[7]!.language).toBeNull();
    expect([got[8], got[9], got[13], got[15], got[16]]).toEqual([null, null, null, null, null]);
    expect(got[10]).toMatchObject({ name: 'Only Original', originalName: 'Only Original' });
    expect(got[11]).toMatchObject({ name: 'ABC', voteCount: 0, genreIds: [9] });
    expect(got[12]!.voteCount).toBe(2147483647);
    for (const t of got) if (t) expect([t.id, validTitle(t)]).toEqual([t.id, true]);
    expect(cleanText('\udc00x\ud83c\udfac')).toBe('x🎬');
    expect(cut('abc', 5)).toBe('abc');
  });

  it('gives items that tap_marks takes without bad_input, and leaves the nameless one out of the answer', async () => {
    tmdb.override = (_media, page) => (page === 1 ? odd.map((r) => (r && typeof r === 'object' ? { ...r, id: (r as { id: number }).id } : r)) : undefined);
    const r = body(await titles('kind=movie&decade=1990&page=1')) as { items: TitleItem[] };
    expect(r.items.map((i) => i.id)).toEqual([100001, 100002, 100003, 100004, 100005, 100006, 100007, 100008, 100011, 100012, 100013, 100015]);
    const rest = await PgRest.start();
    await rest.pair(A, B);
    const saved = await rest.rpc(A, 'tap_marks', { p_me: A, p_items: r.items.map((t) => ({ media: t.media, id: t.id, seen: true, title: t })) });
    expect(saved).toEqual({ ok: true, saved: 12 });
    // a series page maps the same way
    tmdb.override = undefined;
    const tv = await discover('tv', 1990, 1, GOOD_TOKEN, tmdb.fetch);
    expect(tv.items[0]).toMatchObject({ media: 'tv', name: 'Invented Series 0001', year: 1991 });
  });

  it('R1.1-4: gives a title TMDB lists twice on one page once, so the page\'s batch names each key once', async () => {
    tmdb.override = (media, page) => (page === 1 ? [fakeResult(media, 1), fakeResult(media, 2), fakeResult(media, 1), fakeResult(media, 3)] : undefined);
    const got = await discover('movie', 1990, 1, GOOD_TOKEN, tmdb.fetch);
    expect(got.items.map((i) => i.id)).toEqual([100001, 100002, 100003]);
    const rest = await PgRest.start();
    await rest.pair(A, B);
    expect(await rest.rpc(A, 'my_marks', { p_keys: got.items.map((t) => ({ media: t.media, id: t.id })) })).toMatchObject({ ok: true });
  });
});

describe('AC-18: /api/health', () => {
  it('answers 200 {"status":"ok","tmdb":"ok"} when TMDB accepts the token', async () => {
    const r = await handle({ method: 'GET', path: '/api/health' }, deps());
    expect([r.status, r.body, r.headers['cache-control']]).toEqual([200, '{"status":"ok","tmdb":"ok"}', 'no-store']);
    expect(new URL(tmdb.calls[0].url).pathname).toBe('/3/authentication');
    expect((await handle({ method: 'HEAD', path: '/.netlify/functions/api/health' }, deps())).body).toBe('');
  });

  it('answers 503 with tmdb missing, refused or unreachable, and never the token or TMDB\'s reply', async () => {
    const cases: [string | undefined, FakeTmdb['mode'], string][] = [[undefined, 'ok', 'missing'], ['', 'ok', 'missing'], ['wrong', 'ok', 'refused'], [GOOD_TOKEN, 'refused', 'refused'], [GOOD_TOKEN, 'down', 'unreachable'], [GOOD_TOKEN, 'error', 'unreachable']];
    for (const [t, mode, want] of cases) {
      token = t;
      tmdb.mode = mode;
      memo = {};
      const r = await handle({ method: 'GET', path: '/api/health' }, deps());
      expect([t, mode, r.status, r.body]).toEqual([t, mode, 503, `{"status":"error","tmdb":"${want}"}`]);
    }
    const odd = (async () => Response.json({ success: false })) as typeof fetch;
    token = GOOD_TOKEN;
    expect((await handle({ method: 'GET', path: '/api/health' }, deps({ tmdbFetch: odd, health: {} }))).body).toBe('{"status":"error","tmdb":"refused"}');
  });

  it('remembers the check for 10 minutes, then asks again', async () => {
    await handle({ method: 'GET', path: '/api/health' }, deps());
    tmdb.mode = 'down';
    now += HEALTH_MEMO_MS - 1;
    expect((await handle({ method: 'GET', path: '/api/health' }, deps())).status).toBe(200);
    expect(tmdb.calls).toHaveLength(1);
    now += 1;
    expect((await handle({ method: 'GET', path: '/api/health' }, deps())).body).toBe('{"status":"error","tmdb":"unreachable"}');
    expect(tmdb.calls).toHaveLength(2);
  });
});

describe('membership through the Data API, with the caller\'s own token', () => {
  let rest: PgRest;
  beforeAll(async () => {
    rest = await PgRest.start();
    await rest.pair(A, B);
    await rest.addUser(C);
  });

  it('is member for a member, not_member for a stranger, unauthorized without a person, unavailable when down', async () => {
    const m = membershipVia('https://auth.example.test', 'anon-key', rest.fetch());
    expect(await m(tokenFor(A))).toBe('member');
    expect(await m(tokenFor(B))).toBe('member');
    expect(await m(tokenFor(C))).toBe('not_member');
    expect(await m('not-a-jwt')).toBe('unauthorized');
    const last = rest.calls[rest.calls.length - 1];
    expect(last.url).toBe('https://auth.example.test/rest/v1/rpc/my_status');
    expect(last.headers['content-profile']).toBe(S);
    expect(last.headers.apikey).toBe('anon-key');
    expect(await membershipVia('', 'k', rest.fetch())(tokenFor(A))).toBe('unavailable');
    const down = (async () => {
      throw new TypeError('fetch failed');
    }) as typeof fetch;
    expect(await membershipVia('https://x.test', 'k', down)(tokenFor(A))).toBe('unavailable');
    const err = (async () => new Response('{}', { status: 500 })) as typeof fetch;
    expect(await membershipVia('https://x.test', 'k', err)(tokenFor(A))).toBe('unavailable');
    const junk = (async () => new Response('junk', { status: 200 })) as typeof fetch;
    expect(await membershipVia('https://x.test', 'k', junk)(tokenFor(A))).toBe('unavailable');
    const long = (async () => new Response(' '.repeat(10_001), { status: 200 })) as typeof fetch;
    expect(await membershipVia('https://x.test', 'k', long)(tokenFor(A))).toBe('unavailable');
    const refusal = (async () => Response.json({ ok: false, error: 'x' })) as typeof fetch;
    expect(await membershipVia('https://x.test', 'k', refusal)(tokenFor(A))).toBe('unavailable');
  });

  it('end to end: a member gets titles, a stranger 403, with the real membership check', async () => {
    const d = deps({ membership: membershipVia('https://auth.example.test', 'anon-key', rest.fetch()) });
    expect((await titles('kind=movie&decade=1990&page=1', `Bearer ${tokenFor(A)}`, d)).status).toBe(200);
    expect((await titles('kind=movie&decade=1990&page=1', `Bearer ${tokenFor(C)}`, d)).status).toBe(403);
    // a stored title cannot be browsed by a member either
    await rest.rpc(A, 'tap_marks', { p_me: A, p_items: [{ media: 'movie', id: 1, seen: true, title: titleItem(1) }] });
    expect((await rest.su(`select count(*)::int n from ${S}.titles`))[0]).toEqual({ n: 1 });
  });
});

describe('the Netlify handler', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
    vi.unstubAllGlobals();
  });

  it('turns Netlify\'s event into a request and reads the token from the environment', async () => {
    process.env.TMDB_READ_TOKEN = '';
    const r = await handler({ path: '/api/health', httpMethod: 'GET', rawUrl: 'https://movie-recommender.hintwise.org/api/health' });
    expect(r).toMatchObject({ statusCode: 503, body: '{"status":"error","tmdb":"missing"}' });
    const t = await handler({ path: '/api/titles', httpMethod: 'GET', rawQuery: 'kind=movie&decade=1990&page=1', headers: {} });
    expect(t.statusCode).toBe(401);
    const bad = await handler({ rawUrl: '::not a url', path: '/api/nothing' });
    expect(bad.statusCode).toBe(404);
    expect(envValues({ VITE_SUPABASE_URL: 'https://a.test' }, { url: 'https://b.test', key: 'k' })).toEqual({ url: 'https://a.test', key: 'k' });
  });

  it('answers a member with titles through the real membership request when the site has its values', async () => {
    const rest = await PgRest.start();
    await rest.pair(A, B);
    process.env.VITE_SUPABASE_URL = 'https://auth.example.test';
    process.env.VITE_SUPABASE_ANON_KEY = 'anon';
    process.env.TMDB_READ_TOKEN = GOOD_TOKEN;
    const db = rest.fetch();
    vi.stubGlobal('fetch', (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      return url.startsWith('https://api.themoviedb.org/') ? tmdb.fetch(input, init) : db(input, init);
    }) as typeof fetch);
    const r = await handler({ rawUrl: 'https://x.test/api/titles?kind=tv&decade=1990&page=1', httpMethod: 'GET', headers: { authorization: `Bearer ${tokenFor(B)}` } });
    expect(r.statusCode).toBe(200);
    expect((JSON.parse(r.body) as { items: unknown[] }).items).toHaveLength(20);
  });
});
