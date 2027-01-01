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
