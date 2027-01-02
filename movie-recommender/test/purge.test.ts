/**
 * AC-36, the scheduled side: the purge function calls purge_stale_titles through the Data API as anon, with the
 * public key and the app's schema, and answers {"ok":true} with no count (CR-14); it fails loudly on anything else. End to end through the
 * Data API stand-in (test/pglite-rest.ts) over every migration, where anon may run only that function.
 */
import { describe, expect, it } from 'vitest';
import { PURGE_TIMEOUT_MS, runPurge } from '../src/server/purge';
import { ANON_TOKEN, PgRest } from './pglite-rest';
import { S } from './db';

describe('AC-36: the daily purge', () => {
  it('posts to purge_stale_titles as anon, with the app\'s schema, and passes on no count', async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const fake = (async (url: string, init: RequestInit) => {
      seen.push({ url, init });
      return Response.json({ ok: true, blanked: 2, deleted: 5 });
    }) as unknown as typeof fetch;
    // an answer with counts (an older database) is still ok, and the counts go no further
    expect(await runPurge('https://auth.example.test/', 'public-anon-key', fake)).toEqual({ ok: true });
    expect(seen[0].url).toBe('https://auth.example.test/rest/v1/rpc/purge_stale_titles');
    expect(seen[0].init.method).toBe('POST');
    expect(seen[0].init.headers).toMatchObject({ apikey: 'public-anon-key', authorization: 'Bearer public-anon-key', 'content-profile': 'app_movie_recommender' });
    expect(seen[0].init.signal).toBeInstanceOf(AbortSignal);
    expect(PURGE_TIMEOUT_MS).toBeLessThan(30_000);
  });

  it('fails when it is not set up, when the database refuses, or on an answer it does not expect', async () => {
    const answer = (r: Response) => (async () => r) as unknown as typeof fetch;
    await expect(runPurge('', 'k', answer(Response.json({})))).rejects.toThrow(/not set/);
    await expect(runPurge('https://a.example.test', '', answer(Response.json({})))).rejects.toThrow(/not set/);
    await expect(runPurge('https://a.example.test', 'k', answer(new Response('no', { status: 401 })))).rejects.toThrow(/401/);
    await expect(runPurge('https://a.example.test', 'k', answer(Response.json({ ok: false, error: 'x' })))).rejects.toThrow(/unexpected/);
    await expect(runPurge('https://a.example.test', 'k', answer(Response.json(null)))).rejects.toThrow(/unexpected/);
    await expect(runPurge('https://a.example.test', 'k', answer(Response.json({ ok: 'true' })))).rejects.toThrow(/unexpected/);
  });

  it('end to end as anon over the migrations: deletes an old unmarked title', async () => {
    const rest = await PgRest.start();
    await rest.su(`insert into ${S}.titles (media, tmdb_id, name, original_name, fetched_at) values ('movie', 1, 'Old Invented', 'Old Invented', now() - interval '200 days'), ('movie', 2, 'New Invented', 'New Invented', now())`);
    const f = rest.fetch();
    expect(await runPurge('https://auth.example.test', ANON_TOKEN, f)).toEqual({ ok: true });
    expect(await rest.su(`select tmdb_id from ${S}.titles`)).toEqual([{ tmdb_id: 2 }]);
    // anon may run nothing else
    const other = await f('https://auth.example.test/rest/v1/rpc/export_my_data', { method: 'POST', headers: { apikey: ANON_TOKEN, authorization: `Bearer ${ANON_TOKEN}`, 'content-profile': S, 'content-type': 'application/json' }, body: '{}' });
    expect(other.ok).toBe(false);
  });
});

describe('AC-36: the scheduled function\'s wrapper', () => {
  it('reads the site\'s values and answers {"ok":true}, with no count', async () => {
    const saved = { fetch: globalThis.fetch, url: process.env.VITE_SUPABASE_URL, key: process.env.VITE_SUPABASE_ANON_KEY };
    const calls: string[] = [];
    globalThis.fetch = (async (url: string) => {
      calls.push(url);
      return Response.json({ ok: true, blanked: 0, deleted: 3 });
    }) as unknown as typeof fetch;
    process.env.VITE_SUPABASE_URL = 'https://auth.example.test';
    process.env.VITE_SUPABASE_ANON_KEY = 'public-anon-key';
    try {
      const { default: purge } = await import('../src/server/purge-netlify');
      expect(await (await purge()).json()).toEqual({ ok: true });
      expect(calls).toEqual(['https://auth.example.test/rest/v1/rpc/purge_stale_titles']);
    } finally {
      globalThis.fetch = saved.fetch;
      process.env.VITE_SUPABASE_URL = saved.url ?? '';
      process.env.VITE_SUPABASE_ANON_KEY = saved.key ?? '';
    }
  });
});
