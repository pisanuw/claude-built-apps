/**
 * AC-17: the TMDB token never appears in the built site. The real build (`vite build`, then scripts/build-function.mjs)
 * runs into a scratch folder with a sentinel value in TMDB_READ_TOKEN, as the deploy runner's build has the secret in
 * its environment; the test then searches every built file (dist/ and the function bundle) and the build's captured
 * output for the sentinel. It also checks that the bundle reads the token at run time, holds no model SDK (no model is
 * called anywhere, SPEC.md section 6), and that the function bundle answers /api/health with the token missing.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const run = promisify(execFile);
const SENTINEL = 'SENTINEL-tmdb-9c1e4f7a2b';
let dir: string;
let output = '';

function files(root: string): string[] {
  return fs.readdirSync(root, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(root, e.name)) : [path.join(root, e.name)]));
}

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mr-build-'));
  const env = { ...process.env, TMDB_READ_TOKEN: SENTINEL, VITE_SUPABASE_URL: 'https://auth.hintwise.org', VITE_SUPABASE_ANON_KEY: 'public-anon-key', MR_FUNCTIONS_DIR: path.join(dir, 'functions') };
  const vite = await run('npx', ['vite', 'build', '--outDir', path.join(dir, 'dist'), '--emptyOutDir'], { env, maxBuffer: 20e6 });
  const fn = await run('node', ['scripts/build-function.mjs'], { env, maxBuffer: 20e6 });
  output = vite.stdout + vite.stderr + fn.stdout + fn.stderr;
}, 180_000);

afterAll(() => {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

describe('AC-17: the token is in no built file and no build output', () => {
  it('builds the page and the function, and the sentinel is nowhere in them', () => {
    const all = files(dir);
    expect(all.some((f) => f.endsWith(path.join('functions', 'api.mjs')))).toBe(true);
    expect(all.some((f) => f.endsWith(path.join('functions', 'purge.mjs')))).toBe(true);
    expect(all.some((f) => f.endsWith('index.html'))).toBe(true);
    for (const f of all) expect([f, fs.readFileSync(f).includes(SENTINEL)]).toEqual([f, false]);
    expect(output).not.toContain(SENTINEL);
    expect(output).toContain('Built ');
  });

  it('bakes in only the public values, reads the token at run time, and carries no model SDK', () => {
    const bundle = fs.readFileSync(path.join(dir, 'functions', 'api.mjs'), 'utf8');
    expect(bundle).toContain('process.env.TMDB_READ_TOKEN');
    expect(bundle).toContain('public-anon-key');
    const page = files(path.join(dir, 'dist')).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
    expect(page).not.toContain('TMDB_READ_TOKEN');
    for (const text of [bundle, page]) {
      expect(text).not.toMatch(/api\.anthropic\.com|llm-gateway|@anthropic-ai/);
    }
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8')) as { dependencies: Record<string, string> };
    expect(Object.keys(pkg.dependencies)).toEqual(['@supabase/supabase-js']);
  });

  it('AC-59: no model SDK and no model host in the page, the function or the installed packages (milestone 4 included)', () => {
    const built = files(dir).filter((f) => /\.(m?js|html)$/.test(f)).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
    expect(built).not.toMatch(/anthropic|openai|llm-gateway|generativelanguage|\/v1\/messages|\/v1\/chat\/completions/i);
    const lock = fs.readFileSync('package-lock.json', 'utf8');
    expect(lock).not.toMatch(/"node_modules\/(@anthropic-ai\/[^"]*|openai|@google\/generative-ai|@mistralai\/[^"]*|cohere-ai)"/);
    // the scoring lives in the database only: no copy of it in the page or the function
    for (const f of files('src')) expect([f, /_weight|score\(|affinity/i.test(fs.readFileSync(f, 'utf8'))]).toEqual([f, false]);
  });

  it('AC-36: builds the scheduled purge with its daily schedule in the file, and it calls the purge as anon', async () => {
    const file = path.join(dir, 'functions', 'purge.mjs');
    const text = fs.readFileSync(file, 'utf8');
    expect(text.trimEnd().endsWith('export const config = { schedule: "@daily" };')).toBe(true);
    expect(text).toContain('public-anon-key');
    expect(text).toContain('purge_stale_titles');
    expect(text).not.toContain('TMDB_READ_TOKEN');
    expect(text).not.toMatch(/console\./);
    const mod = (await import(file)) as { default: () => Promise<Response>; config: { schedule: string } };
    expect(mod.config).toEqual({ schedule: '@daily' });
    const saved = globalThis.fetch;
    const calls: string[] = [];
    globalThis.fetch = (async (url: string) => {
      calls.push(url);
      return Response.json({ ok: true, blanked: 1, deleted: 2 });
    }) as unknown as typeof fetch;
    try {
      // whatever the database says besides ok, the function passes on no count (CR-14)
      expect(await (await mod.default()).json()).toEqual({ ok: true });
    } finally {
      globalThis.fetch = saved;
    }
    expect(calls).toEqual(['https://auth.hintwise.org/rest/v1/rpc/purge_stale_titles']);
  });

  it('the bundled function answers /api/health with 503 "missing" and no value when the token is not set', async () => {
    const mod = (await import(path.join(dir, 'functions', 'api.mjs'))) as { handler: (e: unknown) => Promise<{ statusCode: number; body: string }> };
    const saved = process.env.TMDB_READ_TOKEN;
    delete process.env.TMDB_READ_TOKEN;
    try {
      const r = await mod.handler({ rawUrl: 'https://movie-recommender.hintwise.org/api/health', httpMethod: 'GET' });
      expect(r).toEqual(expect.objectContaining({ statusCode: 503, body: '{"status":"error","tmdb":"missing"}' }));
    } finally {
      if (saved !== undefined) process.env.TMDB_READ_TOKEN = saved;
    }
  });
});
