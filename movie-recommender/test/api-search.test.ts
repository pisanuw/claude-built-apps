/**
 * AC-51 and AC-45: `POST /api/search` (src/server/api.ts, src/server/tmdb.ts) with made-up TMDB answers and invented
 * names only. 401 without a signed-in token, 400 for any other body (the body capped before it is parsed), 403 to a
 * non-member, else at most 5 mapped results for each name, those with the same name first. The names never go in an
 * address the page asks for, and nothing is logged. Also the netlify wrapper's POST body, in base64 or not.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { API_DEADLINE_MS, TMDB_REQUEST_MS, handle, MAX_SEARCH_BODY, searchParams, withDeadline, type ApiDeps, type HealthMemo, type Membership } from '../src/server/api';
import { handler } from '../src/server/netlify';
import { normName, sameName, exactMatches } from '../src/core/match';
import { TITLE_FIELDS, validTitle } from '../src/core/title';
import { fakeTmdb, GOOD_TOKEN, namedResult, type FakeTmdb } from './fake-tmdb';

let tmdb: FakeTmdb;
let memo: HealthMemo;
let who: Membership;
let token: string | undefined;
const deps = (over: Partial<ApiDeps> = {}): ApiDeps => ({ token: () => token, tmdbFetch: tmdb.fetch, membership: async () => who, now: () => 0, health: memo, ...over });
const post = (body: unknown, auth: string | null = 'Bearer signed.in.token', d = deps()) =>
  handle({ method: 'POST', path: '/api/search', headers: auth ? { authorization: auth } : {}, body: typeof body === 'string' ? body : JSON.stringify(body) }, d);
const json = (r: { body: string }) => JSON.parse(r.body) as Record<string, unknown>;

beforeEach(() => {
  tmdb = fakeTmdb();
  memo = {};
  who = 'member';
  token = GOOD_TOKEN;
  tmdb.search = (media, q) => {
    if (q === 'The Lantern Keeper') return [
      namedResult(media, 11, 'The Lantern Keepers', 2001), namedResult(media, 12, 'Lantern', 1990), namedResult(media, 13, 'Keeper of Lanterns', 1985),
      namedResult(media, 14, 'A Lantern', 1970), namedResult(media, 15, 'Lanterns Again', 2010), namedResult(media, 16, 'the lantern-keeper', 1977),
      namedResult(media, 17, 'Unrelated Invented', 2020),
    ];
    if (q === 'Orchard Lane') return [namedResult(media, 21, 'Orchard Lane', 2004), namedResult(media, 21, 'Orchard Lane', 2004), { id: 22 }];
    return [];
  };
});
afterEach(() => vi.restoreAllMocks());

describe('AC-51: POST /api/search', () => {
  it('answers 401 without a signed-in token, 403 to a non-member, 503 when membership cannot be checked, 405 to a GET', async () => {
    expect((await post({ kind: 'movie', names: ['Orchard Lane'] }, null)).status).toBe(401);
    expect((await post({ kind: 'movie', names: ['Orchard Lane'] }, 'Basic x')).status).toBe(401);
    who = 'unauthorized';
    expect((await post({ kind: 'movie', names: ['Orchard Lane'] })).status).toBe(401);
    who = 'not_member';
    expect((await post({ kind: 'movie', names: ['Orchard Lane'] })).status).toBe(403);
    who = 'unavailable';
    expect((await post({ kind: 'movie', names: ['Orchard Lane'] })).status).toBe(503);
    const get = await handle({ method: 'GET', path: '/api/search?kind=movie&names=Orchard', headers: { authorization: 'Bearer x' } }, deps());
    expect([get.status, get.headers.allow]).toEqual([405, 'POST']);
    expect(tmdb.calls).toEqual([]);
  });

  it('answers 400, before it asks anyone, to any other body', async () => {
    const twenty = Array.from({ length: 20 }, (_, i) => `Invented Name ${i}`);
    const bad: unknown[] = [
      undefined, '', 'not json', '[]', 'null', '{"kind":"movie"}', { kind: 'book', names: ['x'] }, { kind: 'movie', names: [] },
      { kind: 'movie', names: [...twenty, 'one more'] }, { kind: 'movie', names: ['x'], extra: 1 }, { kind: 'movie', names: 'x' },
      { kind: 'movie', names: [3] }, { kind: 'movie', names: ['   '] }, { kind: 'movie', names: ['x'.repeat(301)] }, { kind: 'movie', names: [null] },
      { kind: ['movie', 'tv'], names: ['x'] }, 'x'.repeat(MAX_SEARCH_BODY + 1),
    ];
    let asked = 0;
    for (const b of bad) {
      const r = await handle({ method: 'POST', path: '/api/search', headers: { authorization: 'Bearer t' }, body: b === undefined ? undefined : typeof b === 'string' ? b : JSON.stringify(b) }, deps({ membership: async () => { asked += 1; return 'member'; } }));
      expect([b, r.status]).toEqual([b, 400]);
    }
    expect(asked).toBe(0);
    // the bounds themselves pass: 20 names, a name of 300 characters (accented letters count once each), and a body at the cap
    expect((await post({ kind: 'movie', names: twenty })).status).toBe(200);
    expect((await post({ kind: 'tv', names: ['é'.repeat(300)] })).status).toBe(200);
    const atCap = JSON.stringify({ kind: 'movie', names: ['x'] }).length;
    expect((await post(`${' '.repeat(MAX_SEARCH_BODY - atCap)}${JSON.stringify({ kind: 'movie', names: ['x'] })}`)).status).toBe(200);
    expect(searchParams(JSON.stringify({ names: ['y'], kind: 'tv' }))).toEqual({ kind: 'tv', names: ['y'] });
  });

  it('answers at most 5 mapped results for each name, in the names\' order, those with the same name first', async () => {
    const r = await post({ kind: 'movie', names: ['The Lantern Keeper', 'Orchard Lane', 'Nothing Like It'] });
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    const results = json(r).results as { id: number; name: string }[][];
    expect(results).toHaveLength(3);
    // "the lantern-keeper" (16) is the same name with case and punctuation ignored: it comes first, and 7 results become 5
    expect(results[0].map((x) => x.id)).toEqual([16, 11, 12, 13, 14]);
    // a result TMDB lists twice is given once; a result with no name is left out
    expect(results[1].map((x) => x.id)).toEqual([21]);
    expect(results[2]).toEqual([]);
    for (const x of results.flat()) {
      expect(Object.keys(x).sort()).toEqual([...TITLE_FIELDS].sort());
      expect(validTitle(x as never)).toBe(true);
    }
    // each name once to TMDB's search of that kind, adult titles left out
    const urls = tmdb.calls.map((c) => new URL(c.url));
    expect(urls.map((u) => [u.pathname, u.searchParams.get('query'), u.searchParams.get('include_adult')])).toEqual([
      ['/3/search/movie', 'The Lantern Keeper', 'false'], ['/3/search/movie', 'Orchard Lane', 'false'], ['/3/search/movie', 'Nothing Like It', 'false'],
    ]);
    const tv = await post({ kind: 'tv', names: ['Orchard Lane'] });
    expect((json(tv).results as { media: string }[][])[0][0].media).toBe('tv');
  });

  it('answers 503 with one word when TMDB refuses or cannot be reached, and never the token or TMDB\'s reply', async () => {
    token = undefined;
    expect(json(await post({ kind: 'movie', names: ['Orchard Lane'] }))).toEqual({ error: 'tmdb', tmdb: 'missing' });
    token = 'a-wrong-token';
    const refused = await post({ kind: 'movie', names: ['Orchard Lane'] });
    expect([refused.status, json(refused)]).toEqual([503, { error: 'tmdb', tmdb: 'refused' }]);
    expect(refused.body).not.toContain('a-wrong-token');
    token = GOOD_TOKEN;
    tmdb.mode = 'down';
    expect(json(await post({ kind: 'movie', names: ['Orchard Lane'] }))).toEqual({ error: 'tmdb', tmdb: 'unreachable' });
    tmdb.mode = 'error';
    expect(json(await post({ kind: 'movie', names: ['Orchard Lane'] }))).toEqual({ error: 'tmdb', tmdb: 'unreachable' });
    const odd = await handle({ method: 'POST', path: '/api/search', headers: { authorization: 'Bearer t' }, body: JSON.stringify({ kind: 'movie', names: ['x'] }) }, deps({ tmdbFetch: (async () => { throw new Error('odd'); }) as typeof fetch }));
    expect(json(odd)).toEqual({ error: 'tmdb', tmdb: 'unreachable' });
  });

  it('R3.1-8: runs at most 5 of TMDB\'s searches at once, and keeps the names\' order', async () => {
    let now_ = 0;
    let most = 0;
    const gates: (() => void)[] = [];
    const inner = tmdb.fetch;
    const held = (async (input: RequestInfo | URL, init?: RequestInit) => {
      now_ += 1;
      most = Math.max(most, now_);
      await new Promise<void>((r) => gates.push(r));
      now_ -= 1;
      return inner(input, init);
    }) as typeof fetch;
    const names = Array.from({ length: 12 }, (_, i) => (i === 7 ? 'Orchard Lane' : `Invented Name ${i}`));
    const p = handle({ method: 'POST', path: '/api/search', headers: { authorization: 'Bearer t' }, body: JSON.stringify({ kind: 'movie', names }) }, deps({ tmdbFetch: held }));
    while (true) {
      await new Promise((r) => setTimeout(r, 0));
      if (gates.length) gates.splice(0).forEach((g) => g());
      else if (now_ === 0 && most > 0) break;
    }
    const r = await p;
    expect(most).toBe(5);
    expect((json(r).results as { id: number }[][]).map((x) => x.map((t) => t.id))).toEqual(names.map((n) => (n === 'Orchard Lane' ? [21] : [])));
  });

  // R3.2-3 (review-m3-r2.md): one call's TMDB requests share a time limit, under Netlify's 10 seconds, so a slow TMDB
  // answers the function's own 503 (`tmdb: unreachable`) and never the platform's error
  it('R3.2-3: a TMDB that does not answer by the deadline gives 503 unreachable, and every request carried the signal', async () => {
    const stop = new AbortController();
    const signals: (AbortSignal | null | undefined)[] = [];
    let asked = 0;
    const hung = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      asked += 1;
      signals.push(init?.signal);
      // a request that never answers and ignores its signal: only the deadline ends it
      return new Promise<Response>(() => undefined);
    }) as typeof fetch;
    const names = Array.from({ length: 12 }, (_, i) => `Invented Name ${i}`);
    const p = handle({ method: 'POST', path: '/api/search', headers: { authorization: 'Bearer t' }, body: JSON.stringify({ kind: 'movie', names }) }, deps({ tmdbFetch: hung, deadline: () => stop.signal }));
    while (asked < 5) await new Promise((r) => setTimeout(r, 0));
    stop.abort();
    const r = await p;
    expect([r.status, json(r)]).toEqual([503, { error: 'tmdb', tmdb: 'unreachable' }]);
    // the first five were asked, then the deadline ended the call: no later batch started
    expect(asked).toBe(5);
    // each request's signal follows the call's deadline (it is combined with the request's own limit)
    expect(signals.every((s) => s?.aborted)).toBe(true);
  });

  it('R3.2-3: one TMDB request over its own limit ends the call with 503 unreachable, before the call\'s deadline', async () => {
    const limits: AbortController[] = [];
    let asked = 0;
    const hung = (async () => {
      asked += 1;
      return new Promise<Response>(() => undefined);
    }) as typeof fetch;
    const never = new AbortController();
    const p = handle({ method: 'POST', path: '/api/search', headers: { authorization: 'Bearer t' }, body: JSON.stringify({ kind: 'movie', names: ['Invented Name 1', 'Invented Name 2'] }) },
      deps({ tmdbFetch: hung, deadline: () => never.signal, requestLimit: () => { const c = new AbortController(); limits.push(c); return c.signal; } }));
    while (asked < 2) await new Promise((r) => setTimeout(r, 0));
    // the second request's own limit passes; the call's deadline never does
    limits[1].abort();
    const r = await p;
    expect([r.status, json(r)]).toEqual([503, { error: 'tmdb', tmdb: 'unreachable' }]);
    expect(never.signal.aborted).toBe(false);
  });

  // R3.2-3 reopened (review-m4-r1.md, the reviewer's probe): TMDB sends its headers at once and then the body does
  // not finish; the limits still end the call, and the request's signal is aborted
  for (const [which, deaf] of [['deadline', false], ['limit', false], ['deadline', true]] as const)
    it(`R3.2-3: a body that does not finish${deaf ? ' and ignores its signal' : ''} is cut off by the ${which === 'deadline' ? 'call\'s deadline' : 'request\'s own limit'}: 503 unreachable`, async () => {
      const deadline = new AbortController();
      const limit = new AbortController();
      let saw: AbortSignal | undefined;
      let sent = false;
      const slowBody = (async (_i: RequestInfo | URL, init?: RequestInit) => {
        saw = init?.signal ?? undefined;
        sent = true;
        // one byte, then nothing; like undici, the body errors when the request's signal aborts
        const stream = new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(new TextEncoder().encode('{'));
            if (!deaf) init?.signal?.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError')));
          },
        });
        return new Response(stream, { status: 200, headers: { 'content-type': 'application/json' } });
      }) as typeof fetch;
      let settled = false;
      const p = handle({ method: 'GET', path: '/api/details?kind=movie&ids=11', headers: { authorization: 'Bearer t' } },
        deps({ tmdbFetch: slowBody, deadline: () => deadline.signal, requestLimit: () => limit.signal })).then((r) => {
        settled = true;
        return r;
      });
      while (!sent) await new Promise((r) => setTimeout(r, 0));
      for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
      // the headers came; the body has not: nothing answered yet
      expect(settled).toBe(false);
      (which === 'deadline' ? deadline : limit).abort();
      const r = await p;
      expect([r.status, json(r)]).toEqual([503, { error: 'tmdb', tmdb: 'unreachable' }]);
      expect(saw?.aborted).toBe(true);
    });

  it('R3.2-3, the nearest case: a whole body that comes in pieces is read, and a 404 still leaves the title out', async () => {
    const pieces = (async () => {
      const text = JSON.stringify({ page: 1, results: [], total_pages: 1 });
      const stream = new ReadableStream<Uint8Array>({
        start(c) {
          for (const ch of text) c.enqueue(new TextEncoder().encode(ch));
          c.close();
        },
      });
      return new Response(stream, { status: 200 });
    }) as typeof fetch;
    expect(json(await post({ kind: 'movie', names: ['Orchard Lane'] }, 'Bearer t', deps({ tmdbFetch: pieces })))).toEqual({ results: [[]] });
    const gone = (async () => new Response('{"status_code":34}', { status: 404 })) as typeof fetch;
    const d = await handle({ method: 'GET', path: '/api/details?kind=movie&ids=5', headers: { authorization: 'Bearer t' } }, deps({ tmdbFetch: gone }));
    expect(d.status).toBe(200);
    expect(json(d)).toEqual({ items: [], gone: [5] });
  });

  it('R3.2-3: the default limit of one request is 3 seconds, well inside the call\'s 8', async () => {
    expect(TMDB_REQUEST_MS).toBe(3_000);
    expect(TMDB_REQUEST_MS * 2).toBeLessThan(API_DEADLINE_MS);
    const spy = vi.spyOn(AbortSignal, 'timeout');
    await post({ kind: 'movie', names: ['Orchard Lane'] });
    expect(spy).toHaveBeenCalledWith(TMDB_REQUEST_MS);
  });

  it('R3.2-3, the nearest case: a TMDB that answers before the deadline is unchanged, and titles, details and health share it', async () => {
    const stop = new AbortController();
    const seen: (AbortSignal | null | undefined)[] = [];
    const inner = tmdb.fetch;
    const watch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      seen.push(init?.signal);
      return inner(input, init);
    }) as typeof fetch;
    const d = deps({ tmdbFetch: watch, deadline: () => stop.signal });
    expect((await post({ kind: 'movie', names: ['Orchard Lane'] }, 'Bearer t', d)).status).toBe(200);
    expect((await handle({ method: 'GET', path: '/api/titles?kind=movie&decade=1990&page=1', headers: { authorization: 'Bearer t' } }, d)).status).toBe(200);
    expect((await handle({ method: 'GET', path: '/api/details?kind=movie&ids=100001', headers: { authorization: 'Bearer t' } }, d)).status).toBe(200);
    expect((await handle({ method: 'GET', path: '/api/health' }, d)).status).toBe(200);
    expect(seen.length).toBeGreaterThanOrEqual(4);
    expect(seen.every((s) => s instanceof AbortSignal && !s.aborted)).toBe(true);
    // a deadline already passed asks TMDB nothing
    stop.abort();
    const before = seen.length;
    const late = await handle({ method: 'GET', path: '/api/titles?kind=movie&decade=1990&page=2', headers: { authorization: 'Bearer t' } }, d);
    expect([late.status, json(late)]).toEqual([503, { error: 'tmdb', tmdb: 'unreachable' }]);
    expect(seen.length).toBe(before);
  });

  it('R3.2-3: the default deadline is AbortSignal.timeout of 8 seconds, below Netlify\'s 10; a body cut off reads as unreachable', async () => {
    expect(API_DEADLINE_MS).toBe(8_000);
    const spy = vi.spyOn(AbortSignal, 'timeout');
    await post({ kind: 'movie', names: ['Orchard Lane'] });
    expect(spy).toHaveBeenCalledWith(API_DEADLINE_MS);
    // a body whose reading fails (the deadline passing while it comes) is TMDB unreachable, as one word
    const cut = (async () => new Response(new ReadableStream({ start(c) { c.error(new Error('cut')); } }), { status: 200 })) as typeof fetch;
    expect(json(await post({ kind: 'movie', names: ['Orchard Lane'] }, 'Bearer t', deps({ tmdbFetch: cut })))).toEqual({ error: 'tmdb', tmdb: 'unreachable' });
    // withDeadline passes a request through unchanged while the deadline has not passed
    const ok = withDeadline((async () => new Response('{}')) as typeof fetch, new AbortController().signal);
    expect((await ok('https://api.themoviedb.org/3/x')).status).toBe(200);
  });

  it('AC-45: logs nothing, so no name, whatever happens', async () => {
    const logs: string[] = [];
    for (const k of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, k).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(' ')));
    await post({ kind: 'movie', names: ['The Lantern Keeper'] });
    tmdb.mode = 'down';
    await post({ kind: 'tv', names: ['Orchard Lane'] });
    await post('not json');
    expect(logs).toEqual([]);
  });

  it('reads the POST body from Netlify\'s event, in base64 or not', async () => {
    const prev = process.env.TMDB_READ_TOKEN;
    process.env.TMDB_READ_TOKEN = GOOD_TOKEN;
    try {
      const body = JSON.stringify({ kind: 'movie', names: ['x'] });
      // no Supabase values in the test build: membership is unavailable, so a parsed body answers 503 and a missing one 400
      const plain = await handler({ httpMethod: 'POST', path: '/api/search', headers: { authorization: 'Bearer t' }, body });
      const b64 = await handler({ httpMethod: 'POST', path: '/api/search', headers: { authorization: 'Bearer t' }, body: Buffer.from(body).toString('base64'), isBase64Encoded: true });
      const none = await handler({ httpMethod: 'POST', path: '/api/search', headers: { authorization: 'Bearer t' } });
      expect([plain.statusCode, b64.statusCode, none.statusCode]).toEqual([503, 503, 400]);
    } finally {
      process.env.TMDB_READ_TOKEN = prev;
    }
  });
});

describe('AC-43: the name comparison', () => {
  it('ignores case, accents and punctuation, keeps other scripts, and needs the same words', () => {
    expect(normName('  Café: The Return!  ')).toBe('cafe the return');
    expect(normName('ÉLAN — élan')).toBe('elan elan');
    expect(normName('東京 物語')).toBe('東京 物語');
    expect(normName('...')).toBe('');
    expect(sameName('the lantern-keeper', { name: 'The Lantern Keeper', originalName: 'x' })).toBe(true);
    expect(sameName('Lantern', { name: 'x', originalName: 'LANTERN' })).toBe(true);
    expect(sameName('Lantern Keeper', { name: 'Lantern Keepers', originalName: 'Lantern Keepers' })).toBe(false);
    expect(sameName('', { name: '', originalName: '' })).toBe(false);
    expect(exactMatches('!!', [{ name: '!', originalName: '!' }])).toEqual([]);
  });

  it('is linear: a name 64 times longer takes far less than 64 squared times as long', () => {
    const t = (n: number) => {
      const s = 'Á-b: c '.repeat(n);
      let best = Infinity;
      for (let i = 0; i < 5; i++) {
        const t0 = performance.now();
        normName(s);
        best = Math.min(best, performance.now() - t0);
      }
      return best;
    };
    const small = t(500);
    const large = t(32_000);
    expect(large).toBeLessThan(Math.max(small, 0.05) * 64 * 8);
  });
});
