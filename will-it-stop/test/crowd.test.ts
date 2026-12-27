/** The crowd counts' client (src/lib/crowd.ts, SPEC AC-27 and AC-28) and the browser's list of counted programs. */
import { describe, expect, it } from 'vitest';
import { COUNTED_KEY, crowdFor, httpCrowd, memoryCrowd, readCounted, tallyOf, writeCounted } from '../src/lib/crowd';
import type { KV } from '../src/lib/day-store';

const memory = (): KV & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return { map, get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v) };
};

function recorder(answer: () => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return answer();
  }) as unknown as typeof fetch;
  return { calls, fetchFn };
}

describe('httpCrowd: the two functions over the Data API, with the anon key only', () => {
  it('record_bet: POST to the rpc address with the puzzle and side, the anon key as apikey and bearer, no cookies', async () => {
    const r = recorder(() => new Response('[{"stops": 81, "forever": 49}]', { status: 200 }));
    const crowd = httpCrowd('https://auth.example.org/', 'anon-key', r.fetchFn);
    expect(await crowd.record(7, 'stops', new AbortController().signal)).toEqual({ stops: 81, forever: 49 });
    expect(r.calls).toHaveLength(1);
    const { url, init } = r.calls[0];
    expect(url).toBe('https://auth.example.org/rest/v1/rpc/record_bet');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ puzzle: 7, side: 'stops' });
    expect(init.credentials).toBe('omit');
    expect(init.headers).toEqual({
      apikey: 'anon-key',
      Authorization: 'Bearer anon-key',
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'Content-Profile': 'app_will_it_stop',
      'Accept-Profile': 'app_will_it_stop',
    });
  });

  it('puzzle_tally: the puzzle only; a row without the array also reads', async () => {
    const r = recorder(() => new Response('{"stops": 0, "forever": 0}', { status: 200 }));
    expect(await httpCrowd('https://a.example', 'k', r.fetchFn).tally(12, new AbortController().signal)).toEqual({ stops: 0, forever: 0 });
    expect(r.calls[0].url).toBe('https://a.example/rest/v1/rpc/puzzle_tally');
    expect(JSON.parse(r.calls[0].init.body as string)).toEqual({ puzzle: 12 });
  });

  it('a refusal or an answer that is not a tally is an error', async () => {
    const refused = recorder(() => new Response('{"code":"22023"}', { status: 400 }));
    await expect(httpCrowd('https://a.example', 'k', refused.fetchFn).tally(1, new AbortController().signal)).rejects.toThrow(/puzzle_tally: 400/);
    const odd = recorder(() => new Response('[]', { status: 200 }));
    await expect(httpCrowd('https://a.example', 'k', odd.fetchFn).record(1, 'forever', new AbortController().signal)).rejects.toThrow(/not a tally/);
  });

  it('passes the abort signal on', async () => {
    const r = recorder(() => new Response('[{"stops":1,"forever":1}]'));
    const ac = new AbortController();
    await httpCrowd('https://a.example', 'k', r.fetchFn).tally(1, ac.signal);
    expect(r.calls[0].init.signal).toBe(ac.signal);
  });

  it('by default it uses the global fetch', async () => {
    const real = globalThis.fetch;
    const r = recorder(() => new Response('[{"stops":2,"forever":3}]'));
    globalThis.fetch = r.fetchFn;
    try {
      expect(await httpCrowd('https://a.example', 'k').tally(1, new AbortController().signal)).toEqual({ stops: 2, forever: 3 });
    } finally {
      globalThis.fetch = real;
    }
  });
});

describe('tallyOf', () => {
  it.each([
    [[{ stops: 3, forever: 4 }], { stops: 3, forever: 4 }],
    [{ stops: '5', forever: '6' }, { stops: 5, forever: 6 }],
  ])('%j reads as %j', (json, t) => expect(tallyOf(json)).toEqual(t));

  it.each([[null], [[]], [{ stops: 1 }], [{ stops: -1, forever: 0 }], [{ stops: 1.5, forever: 0 }], [{ stops: 'x', forever: 0 }]])('%j is refused', (json) => {
    expect(() => tallyOf(json)).toThrow(/not a tally/);
  });
});

describe('memoryCrowd and crowdFor', () => {
  it('counts in the open page', async () => {
    const c = memoryCrowd();
    const s = new AbortController().signal;
    expect(await c.tally(1, s)).toEqual({ stops: 0, forever: 0 });
    expect(await c.record(1, 'stops', s)).toEqual({ stops: 1, forever: 0 });
    expect(await c.record(1, 'forever', s)).toEqual({ stops: 1, forever: 1 });
    expect(await c.tally(1, s)).toEqual({ stops: 1, forever: 1 });
    expect(await c.tally(2, s)).toEqual({ stops: 0, forever: 0 });
  });

  it('the Data API only with both public values; else counts in memory', async () => {
    const real = globalThis.fetch;
    const r = recorder(() => new Response('[{"stops":0,"forever":9}]'));
    globalThis.fetch = r.fetchFn;
    try {
      const s = new AbortController().signal;
      expect(await crowdFor({ VITE_SUPABASE_URL: 'https://a.example', VITE_SUPABASE_ANON_KEY: 'k' }).tally(1, s)).toEqual({ stops: 0, forever: 9 });
      expect(r.calls).toHaveLength(1);
      expect(await crowdFor({ VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: 'k' }).tally(1, s)).toEqual({ stops: 0, forever: 0 });
      expect(await crowdFor({ VITE_SUPABASE_URL: 'https://a.example' }).tally(1, s)).toEqual({ stops: 0, forever: 0 });
      expect(r.calls).toHaveLength(1);
    } finally {
      globalThis.fetch = real;
    }
  });
});

describe('the counted programs, kept by the browser', () => {
  it('reads and writes a sorted list; anything unreadable counts as none', () => {
    const store = memory();
    expect(readCounted(store)).toEqual(new Set());
    writeCounted(store, new Set([13, 1, 4]));
    expect(store.map.get(COUNTED_KEY)).toBe('[1,4,13]');
    expect(readCounted(store)).toEqual(new Set([1, 4, 13]));
    store.set(COUNTED_KEY, '{oops');
    expect(readCounted(store)).toEqual(new Set());
    store.set(COUNTED_KEY, '{"a":1}');
    expect(readCounted(store)).toEqual(new Set());
    store.set(COUNTED_KEY, '[1,"x",2.5,3]');
    expect(readCounted(store)).toEqual(new Set([1, 3]));
  });
});
