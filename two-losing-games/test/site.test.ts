/**
 * AC-42 (the deploy files and the shared lists, read from the branch) and the platform's layout rules on a real
 * `vite build` made without Supabase env: no footer of the app's own, `body` never a row flexbox, the title and the
 * favicon, and no request or sign-in code in the milestone 1 page.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

const read = (p: string) => fs.readFileSync(p, 'utf8');
const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

let dist = '';
beforeAll(() => {
  dist = fs.mkdtempSync(path.join(os.tmpdir(), 'tlg-dist-'));
  execFileSync('npx', ['vite', 'build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error'], {
    env: { ...process.env, VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' },
    stdio: 'pipe',
  });
}, 120_000);

describe('the platform layout rules on the built page', () => {
  it('neither dist/ nor src/ holds the footer: the deploy adds it', () => {
    const files = [...walk(dist), ...walk('src'), 'index.html'].filter((f) => !f.endsWith('.map'));
    expect(files.length).toBeGreaterThan(10);
    for (const f of files) {
      const text = read(f);
      expect(text.includes('data-site-footer'), f).toBe(false);
      expect(text.includes('Want something like this'), f).toBe(false);
    }
  });

  it('has the title, a favicon, the header in the served HTML and #app at min-height 100vh', () => {
    const html = read(path.join(dist, 'index.html'));
    expect(html).toMatch(/<title>Two Losing Games<\/title>/);
    expect(html).toMatch(/<link rel="icon" href="data:image\/svg\+xml,/);
    expect(html).toMatch(/<header class="top-bar"><h1>Two Losing Games<\/h1><hw-theme-toggle><\/hw-theme-toggle><\/header><main id="main">/);
    const style = html.match(/<style>([\s\S]*?)<\/style>/)![1];
    expect(style).toMatch(/#app\s*\{[^}]*min-height:\s*100vh/);
    expect(html).toMatch(/<link rel="stylesheet"[^>]*assets\/index-[^>]+\.css">/);
    // The description keeps game B's rule hidden (S2-6).
    expect(html).not.toMatch(/multiple of 3|(?<![\d.])9\.5%|74\.5%/);
  });

  it('body is never a row flexbox', () => {
    const html = read(path.join(dist, 'index.html'));
    const css = [html.match(/<style>([\s\S]*?)<\/style>/)![1], ...walk(dist).filter((f) => f.endsWith('.css')).map(read)].join('\n');
    for (const [, body] of css.matchAll(/(?:^|[}\s,])body\s*\{([^}]*)\}/g)) expect(body).not.toMatch(/display:\s*(inline-)?flex/);
  });

  it('a build without the Supabase values carries no sign-in, no Data API call and no model SDK at all', () => {
    const js = walk(dist)
      .filter((f) => f.endsWith('.js'))
      .map(read)
      .join('\n');
    // About names Supabase in words (where visits are counted); the client library and its calls are absent.
    expect(js).not.toMatch(/auth\.hintwise\.org|supabase\.co|@supabase|createClient|\/rest\/v1|signInWith|anthropic/i);
    expect(js).toContain("visits are counted without cookies in HintWise's database at Supabase.");
    expect(fs.existsSync('src/lib/llm.ts')).toBe(false);
  });

  it('a build with them keeps sign-in in a module of its own, which the page loads after drawing the game (AC-25)', () => {
    const live = fs.mkdtempSync(path.join(os.tmpdir(), 'tlg-live-'));
    execFileSync('npx', ['vite', 'build', '--outDir', live, '--emptyOutDir', '--logLevel', 'error'], {
      env: { ...process.env, VITE_SUPABASE_URL: 'https://auth.hintwise.org', VITE_SUPABASE_ANON_KEY: 'anon-key' },
      stdio: 'pipe',
    });
    const files = walk(live).filter((f) => f.endsWith('.js'));
    const entry = read(path.join(live, 'index.html')).match(/<script type="module"[^>]*src="\.?\/?(assets\/[^"]+\.js)"/)![1];
    const main = read(path.join(live, entry));
    expect(main).not.toMatch(/createClient|\/rest\/v1|signInWithOAuth/);
    const signin = files.filter((f) => /signin-[\w-]+\.js$/.test(f));
    expect(signin).toHaveLength(1);
    expect(read(signin[0])).toMatch(/signInWithOAuth/);
    expect(main).toContain(path.basename(signin[0]));
    fs.rmSync(live, { recursive: true, force: true });
  }, 120_000);
});

describe('AC-42 ready to deploy', () => {
  const target = read('deploy/target.yml');
  const supa = JSON.parse(read('../platform/supabase.json')) as { url: string; anonKey: string };

  it('deploy/target.yml: netlify, supabase, the pisan.me name the runner swaps, no functions, the two public values', () => {
    expect(target).toMatch(/^provider: netlify$/m);
    expect(target).toMatch(/^supabase: true$/m);
    expect(target).toMatch(/^directory: two-losing-games$/m);
    expect(target).toMatch(/^ {2}customDomain: two-losing-games\.pisan\.me$/m);
    expect(target).toMatch(/^ {2}functionsDir: ''$/m);
    expect(target).toMatch(/^ {2}siteName: two-losing-games$/m);
    expect(target).toMatch(/^ {2}accountSlug: yusuf-pisan$/m);
    expect(target).toContain(`  VITE_SUPABASE_URL: ${supa.url}\n`);
    expect(target).toContain(`  VITE_SUPABASE_ANON_KEY: ${supa.anonKey}\n`);
    expect(target).not.toMatch(/service_role|SERVICE_ROLE|REPLACE_WITH/);
    expect(target).not.toMatch(/^footer: false/m);
  });

  it('.env.example and the one migration exist', () => {
    expect(read('.env.example')).toMatch(/^VITE_SUPABASE_URL=$/m);
    expect(read('.env.example')).toMatch(/^VITE_SUPABASE_ANON_KEY=$/m);
    expect(fs.readdirSync('supabase/migrations')).toEqual(['0001_init.sql']);
  });

  it('npm run app-hosts in platform/ changes nothing: the label is in app-hosts.ts', () => {
    expect(read('../platform/src/signin/app-hosts.ts')).toMatch(/^ {2}'two-losing-games',$/m);
    expect(execFileSync('node', ['app-hosts.mjs', '--check'], { cwd: '../platform', encoding: 'utf8' })).toMatch(/is current/);
  });

  it('the CI workflow has a job for the app: lint, typecheck, coverage with the database tests and their Postgres, build, the walkthrough', () => {
    const ci = read('../.github/workflows/ci.yml');
    const start = ci.indexOf('\n  two-losing-games:\n');
    expect(start).toBeGreaterThan(0);
    const end = ci.indexOf('\n  platform:\n', start);
    const job = ci.slice(start, end);
    expect(job).toMatch(/working-directory: two-losing-games/);
    for (const step of ['npm ci', 'npm run lint', 'npm run typecheck', 'npm run coverage', 'npm run build', 'npm run e2e']) expect(job, step).toContain(`run: ${step}`);
    expect(job).toMatch(/services:\n\s+postgres:\n\s+image: [^\n]*postgres:17/);
    expect(job).toMatch(/- 55434:5432/);
    expect(job).toMatch(/TLG_PG_URL: postgres:\/\/postgres:race@127\.0\.0\.1:55434\/postgres/);
    // No other job uses the same host port.
    expect(ci.match(/- 55434:5432/g)).toHaveLength(1);
    expect(read('test/schema-race.test.ts')).toMatch(/it\.runIf\(IN_CI\)\('TLG_PG_URL is set/);
    // The database tests run inside `npm run coverage`.
    expect(fs.existsSync('test/schema.test.ts')).toBe(true);
  });

  it('the commit-scope line of CLAUDE.md lists two-losing-games', () => {
    const line = read('../CLAUDE.md').split('\n').find((l) => l.startsWith('Scope is the affected package:'))!;
    expect(line).toContain('`two-losing-games`');
  });

  it('the root README\'s "Games and toys" table has a row for the app at its hintwise.org address', () => {
    const readme = read('../README.md');
    const start = readme.indexOf('### Games and toys');
    const table = readme.slice(start, readme.indexOf('\n## ', start));
    expect(table).toMatch(/^\| \[Two Losing Games\]\(https:\/\/two-losing-games\.hintwise\.org\/\) \(\[code\]\(\.\/two-losing-games\)\) \| .+ \|$/m);
  });
});
