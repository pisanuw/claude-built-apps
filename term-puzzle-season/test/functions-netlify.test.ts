/**
 * AC-37's scheduled function and S2-3's health check: scripts/build-function.mjs writes netlify/functions/purge.mjs and
 * api.mjs; the purge's handler, run against the Data API stand-in over the real migrations, purges a due group with the
 * public anon key and holds no secret; /api/health answers JSON with a status.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error a plain .mjs build script with no types
import { apiSource, purgeSource, SCHEDULE, writeFunctions } from '../scripts/build-function.mjs';
import { insertPool, poolFixtures, S, startDb, uid, type Db } from './db';

const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.c2ln';
let d: Db;
let dir: string;

beforeAll(async () => {
  d = await startDb();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tps-fn-'));
}, 60_000);

async function load<T>(name: string, source: string): Promise<T> {
  const file = path.join(dir, name);
  fs.writeFileSync(file, source);
  return (await import(pathToFileURL(file).href)) as T;
}

describe('AC-37: netlify/functions/purge.mjs', () => {
  it('is a daily Scheduled Function that calls rpc/purge_expired with the anon key and purges a due group', async () => {
    const A = uid(0xf1);
    const P = uid(0xf2);
    await d.addUser(A);
    await d.addUser(P);
    const g = await d.rpc<{ group_id: string; season_puzzle_id: string; join_code: string }>(A, 'create_group', ['Due', 'UTC', true]);
    await insertPool(d, g.season_puzzle_id, A, await poolFixtures('p01', [77]));
    await d.rpc(P, 'join_group', [g.join_code, 'Pat', true]);
    await d.su(`update ${S}.groups set retention_days = 7 where id = $1`, [g.group_id]);
    await d.su(`update ${S}.season_puzzles set open_at = now() - interval '9 days', close_at = now() - interval '8 days' where id = $1`, [g.season_puzzle_id]);
    const src = purgeSource('https://auth.hintwise.org', ANON);
    const mod = await load<{ purge(f: typeof fetch): Promise<{ status: number; body: Record<string, unknown> }>; default: () => Promise<Response>; config: { schedule: string } }>('purge.mjs', src);
    expect(mod.config).toEqual({ schedule: '@daily' });
    expect(SCHEDULE).toBe('@daily');
    const seen: string[] = [];
    const f = d.rest.fetch();
    const recording = (async (input: RequestInfo | URL, init?: RequestInit) => {
      seen.push(`${init?.method} ${String(input)} ${new Headers(init?.headers).get('Authorization')}`);
      return f(input, init);
    }) as typeof fetch;
    const r = await mod.purge(recording);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ ok: true, groups: 1, members: 1, inputs: 1 });
    expect(seen).toEqual([`POST https://auth.hintwise.org/rest/v1/rpc/purge_expired Bearer ${ANON}`]);
    expect(await d.su(`select 1 from ${S}.members where group_id = $1`, [g.group_id])).toHaveLength(0);
    // The default export (what Netlify runs) through the global fetch, answered by the stand-in.
    const real = globalThis.fetch;
    globalThis.fetch = f;
    try {
      const res = await mod.default();
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ ok: true, groups: 0 });
      globalThis.fetch = (async () => new Response('down', { status: 503 })) as typeof fetch;
      const down = await mod.default();
      expect(down.status).toBe(502);
    } finally {
      globalThis.fetch = real;
    }
    // No secret: the only token in the file is the anon key it was given, and the file names no service role.
    expect(src).not.toMatch(/service_role|SERVICE|secret/i);
  });

  it('npm run build writes both files with the build\'s public values', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tps-root-'));
    const out = writeFunctions(root, { VITE_SUPABASE_URL: 'https://auth.hintwise.org', VITE_SUPABASE_ANON_KEY: ANON });
    expect(fs.readdirSync(out).sort()).toEqual(['api.mjs', 'purge.mjs']);
    expect(fs.readFileSync(path.join(out, 'purge.mjs'), 'utf8')).toContain(JSON.stringify(ANON));
    const empty = writeFunctions(root, {});
    expect(fs.readFileSync(path.join(empty, 'purge.mjs'), 'utf8')).toContain('const ANON_KEY = "";');
  });
});

describe('S2-3: /api/health', () => {
  it('answers JSON with a status for GET and HEAD, and 404 for anything else', async () => {
    const mod = await load<{ handler(e: { path: string; httpMethod: string }): Promise<{ statusCode: number; headers: Record<string, string>; body: string }> }>('api.mjs', apiSource());
    for (const p of ['/.netlify/functions/api/health', '/api/health', '/health']) {
      const r = await mod.handler({ path: p, httpMethod: 'GET' });
      expect(r.statusCode, p).toBe(200);
      expect(JSON.parse(r.body)).toEqual({ status: 'ok', app: 'term-puzzle-season' });
      expect(r.headers['content-type']).toMatch(/application\/json/);
    }
    expect((await mod.handler({ path: '/api/health', httpMethod: 'HEAD' })).body).toBe('');
    expect((await mod.handler({ path: '/api/health', httpMethod: 'POST' })).statusCode).toBe(404);
    expect((await mod.handler({ path: '/api/other', httpMethod: 'GET' })).statusCode).toBe(404);
  });
});
