/**
 * AC-18 and the file checks of AC-1: a production build with the values deploy/target.yml sets; deploy/target.yml
 * itself; no service-role key in the built files; `npm run build` runs the type check and `vite build`; no "built by"
 * footer of the app's own and no row flexbox on `body`; and, in this repository, the commit scope, the app-hosts label
 * and the app's CI job with its Postgres service (S2-4).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'vite';
import { parse } from 'yaml';
import { beforeAll, describe, expect, it } from 'vitest';

const target = parse(fs.readFileSync('deploy/target.yml', 'utf8')) as Record<string, unknown> & { env: Record<string, string>; netlify: Record<string, string> };
const MONOREPO = fs.existsSync('../platform/supabase.json') && fs.existsSync('../CLAUDE.md');
const supabaseJson = (MONOREPO ? JSON.parse(fs.readFileSync('../platform/supabase.json', 'utf8')) : { url: 'https://auth.hintwise.org', anonKey: target.env.VITE_SUPABASE_ANON_KEY }) as { url: string; anonKey: string };

let built: Record<string, string>;

beforeAll(async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'term-puzzle-season-site-'));
  process.env.VITE_SUPABASE_URL = target.env.VITE_SUPABASE_URL;
  process.env.VITE_SUPABASE_ANON_KEY = target.env.VITE_SUPABASE_ANON_KEY;
  try {
    await build({ logLevel: 'silent', build: { outDir: out, emptyOutDir: true } });
  } finally {
    delete process.env.VITE_SUPABASE_URL;
    delete process.env.VITE_SUPABASE_ANON_KEY;
  }
  built = {};
  const walk = (dir: string) => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, d.name);
      if (d.isDirectory()) walk(p);
      else built[path.relative(out, p)] = fs.readFileSync(p, 'utf8');
    }
  };
  walk(out);
}, 120_000);

describe('AC-18: deploy/target.yml and the production build', () => {
  it('target.yml: supabase true, no functions, no passthrough, the pisan.me domain the runner swaps, and the public values of platform/supabase.json', () => {
    expect(target).toMatchObject({ provider: 'netlify', projectName: 'term-puzzle-season', directory: 'term-puzzle-season', build: 'npm ci && npm run build', publish: 'dist', supabase: true, envPassthrough: [] });
    expect(target.netlify).toEqual({ functionsDir: 'netlify/functions', siteName: 'term-puzzle-season', customDomain: 'term-puzzle-season.pisan.me', accountSlug: 'yusuf-pisan' });
    expect(target.env).toEqual({ VITE_SUPABASE_URL: supabaseJson.url, VITE_SUPABASE_ANON_KEY: supabaseJson.anonKey });
  });

  it('target.yml holds no secret value: the one key is the anon role', () => {
    const payload = JSON.parse(Buffer.from(target.env.VITE_SUPABASE_ANON_KEY.split('.')[1], 'base64url').toString('utf8')) as { role: string };
    expect(payload.role).toBe('anon');
    expect(fs.readFileSync('deploy/target.yml', 'utf8')).not.toMatch(/service_role|SERVICE_ROLE|sk-ant-|re_[A-Za-z0-9]{20}/);
  });

  it('the built files hold the public values and no service-role key', () => {
    const all = Object.values(built).join('\n');
    // The source maps carry supabase-js's own comments, which name the role to warn against it; the shipped code does not.
    const code = Object.entries(built).filter(([f]) => !f.endsWith('.map')).map(([, t]) => t).join('\n');
    expect(code).toContain(target.env.VITE_SUPABASE_ANON_KEY);
    expect(code).not.toMatch(/service_role/);
    for (const token of all.match(/eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g) ?? []) {
      const role = (JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')) as { role?: string }).role;
      expect(role).toBe('anon');
    }
  });

  it('npm run build runs the type check and vite build', () => {
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> };
    expect(pkg.scripts.build).toBe('tsc -p tsconfig.json --noEmit && vite build && node scripts/build-function.mjs');
  });

  it('the built page keeps the theme snippet first and links one stylesheet', () => {
    const html = built['index.html'];
    expect(html.indexOf("localStorage.getItem('hw-theme')")).toBeLessThan(html.indexOf('stylesheet'));
    expect(html).toMatch(/<link rel="stylesheet"/);
  });
});

describe('AC-1: the footer comes from the deploy, and body is not a row flexbox', () => {
  const sources = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? sources(path.join(dir, d.name)) : [path.join(dir, d.name)]));

  it('src/ and index.html contain no "built by" footer', () => {
    for (const f of [...sources('src'), 'index.html']) {
      const t = fs.readFileSync(f, 'utf8');
      expect(t, f).not.toContain('data-site-footer');
      expect(t, f).not.toContain('Want something like this');
    }
  });

  it('no stylesheet makes body a flexbox (the deploy puts the footer after #app)', () => {
    const css = [fs.readFileSync('src/styles.css', 'utf8'), fs.readFileSync('index.html', 'utf8')].join('\n');
    const bodyRules = [...css.matchAll(/(^|[\s,}])body\s*\{([^}]*)\}/g)].map((m) => m[2]);
    expect(bodyRules.length).toBeGreaterThan(0);
    for (const r of bodyRules) expect(r).not.toMatch(/display\s*:\s*(inline-)?flex/);
  });
});

describe.skipIf(!MONOREPO)('the shared files a new app touches in this repository', () => {
  it('CLAUDE.md lists the commit scope term-puzzle-season', () => {
    expect(fs.readFileSync('../CLAUDE.md', 'utf8')).toContain('`term-puzzle-season`');
  });

  it("the sign-in allow-list has the app's label", () => {
    expect(fs.readFileSync('../platform/src/signin/app-hosts.ts', 'utf8')).toContain("'term-puzzle-season',");
  });

  it("the CI workflow has the app's job, with a postgres:17.6 service and TPS_PG_URL for the race (S2-4), and the Playwright run", () => {
    const ci = parse(fs.readFileSync('../.github/workflows/ci.yml', 'utf8')) as { jobs: Record<string, { services?: Record<string, { image: string }>; steps: { run?: string; env?: Record<string, string> }[] }> };
    const job = ci.jobs['term-puzzle-season'];
    // The official image, from Docker Hub or its ECR Public copy (Docker Hub refused runners' anonymous pulls on 16 Dec 2026).
    expect(job.services?.postgres.image).toMatch(/^(public\.ecr\.aws\/docker\/library\/)?postgres:17\.6$/);
    const coverage = job.steps.find((s) => s.run === 'npm run coverage');
    expect(coverage?.env?.TPS_PG_URL).toMatch(/^postgres:\/\/postgres:race@127\.0\.0\.1:55432\/postgres$/);
    expect(job.steps.map((s) => s.run).filter(Boolean)).toEqual(['npm ci', 'npm run lint', 'npm run typecheck', 'npm run coverage', 'npm run build', 'npx playwright install --with-deps chromium', 'npm run e2e']);
  });
});
