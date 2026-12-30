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
import { MONOREPO } from './monorepo';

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

describe('AC-38 the link preview on the built page (milestone 5)', () => {
  const meta = (html: string, attr: 'name' | 'property', key: string) => html.match(new RegExp(`<meta ${attr}="${key.replace(/[.:]/g, '\\$&')}" content="([^"]*)"`))?.[1];

  it('the title, a one-sentence description, og:title, og:description, og:url and og:image as absolute live addresses, and a favicon', () => {
    const html = read(path.join(dist, 'index.html'));
    expect(html).toMatch(/<title>Two Losing Games<\/title>/);
    const description = meta(html, 'name', 'description')!;
    // One sentence: one stop, at the end.
    expect(description).toMatch(/^[A-Z][^.!?]*[.!?]$/);
    expect(meta(html, 'property', 'og:title')).toBe('Two Losing Games');
    expect(meta(html, 'property', 'og:description')).toBe(description);
    expect(meta(html, 'property', 'og:url')).toBe('https://two-losing-games.hintwise.org/');
    expect(meta(html, 'property', 'og:image')).toBe('https://two-losing-games.hintwise.org/og-image.png');
    expect(html).toMatch(/<link rel="icon" href="data:image\/svg\+xml,/);
    // S2-6: neither the description nor the preview names B's rule or odds, and the preview names no pattern.
    for (const text of [description, meta(html, 'property', 'og:description')!, meta(html, 'property', 'og:image:alt')!]) {
      expect(text).not.toMatch(/multiple of 3|(?<![\d.])9\.5%|74\.5%|\b[AB]{2,20}\b/);
    }
  });

  it('the image is a 1200 x 630 PNG shipped with the app, at the address og:image names', () => {
    const png = fs.readFileSync(path.join(dist, 'og-image.png'));
    expect(png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
    expect(png.subarray(12, 16).toString('latin1')).toBe('IHDR');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
    expect(fs.existsSync('public/og-image.png')).toBe(true);
  });
});

describe('AC-48 and AC-49 on the production build (milestone 6)', () => {
  let prod = '';
  beforeAll(() => {
    // Built as the deploy builds it: the two public values from deploy/target.yml.
    const target = read('deploy/target.yml');
    const value = (k: string) => target.match(new RegExp(`^ {2}${k}: (.+)$`, 'm'))![1].trim();
    prod = fs.mkdtempSync(path.join(os.tmpdir(), 'tlg-prod-'));
    execFileSync('npx', ['vite', 'build', '--outDir', prod, '--emptyOutDir', '--logLevel', 'error'], {
      env: { ...process.env, VITE_SUPABASE_URL: value('VITE_SUPABASE_URL'), VITE_SUPABASE_ANON_KEY: value('VITE_SUPABASE_ANON_KEY') },
      stdio: 'pipe',
    });
  }, 120_000);

  it('AC-48: the built files (source maps included) hold no price, payment word or payment script, no model key and no service-role key', () => {
    const files = walk(prod).filter((f) => /\.(html|js|css|map|json|txt)$/.test(f));
    expect(files.some((f) => f.endsWith('.js'))).toBe(true);
    const jwts: string[] = [];
    for (const f of files) {
      const text = read(f);
      expect(text, f).not.toMatch(/\bprice|\bpricing|\bpayments?\b|\bcheckout|stripe|paypal|paddle\.com|lemonsqueezy|buy now|[$€£]\s?\d+\.\d\d/i);
      expect(text, f).not.toMatch(/sk-ant-[\w-]{8,}|sk-proj-[\w-]{8,}|\bsk-[A-Za-z0-9]{32,}|AIza[0-9A-Za-z_-]{35}/);
      jwts.push(...(text.match(/eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/g) ?? []));
    }
    // The one key in the page is the public anon key; no token names the service role.
    expect(jwts.length).toBeGreaterThan(0);
    for (const t of jwts) expect(JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString('utf8')).role).toBe('anon');
  });

  it('AC-49: no footer of the app\'s own (the deploy adds it), body is never a row flexbox, and target.yml does not turn the footer off', () => {
    const html = read(path.join(prod, 'index.html'));
    const sources = [read('index.html'), ...walk('src').filter((f) => /\.(ts|css|js)$/.test(f)).map(read)].join('\n');
    expect(html).not.toMatch(/<footer|data-site-footer/);
    expect(sources).not.toMatch(/<footer|el\('footer'|createElement\('footer'\)/);
    const css = [html.match(/<style>([\s\S]*?)<\/style>/)![1], ...walk(prod).filter((f) => f.endsWith('.css')).map(read)].join('\n');
    for (const [, rule] of css.matchAll(/(?:^|[}\s,])body\s*\{([^}]*)\}/g)) {
      if (/display:\s*(inline-)?flex/.test(rule)) expect(rule).toMatch(/flex-direction:\s*column/);
    }
    expect(read('deploy/target.yml')).not.toMatch(/^footer:\s*false/m);
  });

  it("Manager's note on milestone 4: a build with the Supabase variables absent, not only empty, carries no sign-in chunk", () => {
    const absent = fs.mkdtempSync(path.join(os.tmpdir(), 'tlg-absent-'));
    const env = { ...process.env };
    delete env.VITE_SUPABASE_URL;
    delete env.VITE_SUPABASE_ANON_KEY;
    execFileSync('npx', ['vite', 'build', '--outDir', absent, '--emptyOutDir', '--logLevel', 'error'], { env, stdio: 'pipe' });
    expect(walk(absent).filter((f) => /signin-/.test(f))).toEqual([]);
    expect(walk(prod).filter((f) => /signin-[\w-]+\.js$/.test(f))).toHaveLength(1);
    fs.rmSync(absent, { recursive: true, force: true });
  }, 120_000);
});

describe('AC-42 ready to deploy', () => {
  const target = read('deploy/target.yml');

  it('deploy/target.yml: netlify, supabase, the pisan.me name the runner swaps, no functions, the two public values', () => {
    expect(target).toMatch(/^provider: netlify$/m);
    expect(target).toMatch(/^supabase: true$/m);
    expect(target).toMatch(/^directory: two-losing-games$/m);
    expect(target).toMatch(/^ {2}customDomain: two-losing-games\.pisan\.me$/m);
    expect(target).toMatch(/^ {2}functionsDir: ''$/m);
    expect(target).toMatch(/^ {2}siteName: two-losing-games$/m);
    expect(target).toMatch(/^ {2}accountSlug: yusuf-pisan$/m);
    // The two public values are the platform's (read from the monorepo only, R6.1-3).
    if (MONOREPO) {
      const supa = JSON.parse(read('../platform/supabase.json')) as { url: string; anonKey: string };
      expect(target).toContain(`  VITE_SUPABASE_URL: ${supa.url}\n`);
      expect(target).toContain(`  VITE_SUPABASE_ANON_KEY: ${supa.anonKey}\n`);
    }
    expect(target).not.toMatch(/service_role|SERVICE_ROLE|REPLACE_WITH/);
    expect(target).not.toMatch(/^footer: false/m);
  });

  it('.env.example and the one migration exist', () => {
    expect(read('.env.example')).toMatch(/^VITE_SUPABASE_URL=$/m);
    expect(read('.env.example')).toMatch(/^VITE_SUPABASE_ANON_KEY=$/m);
    expect(fs.readdirSync('supabase/migrations')).toEqual(['0001_init.sql']);
  });

  it.skipIf(!MONOREPO)('npm run app-hosts in platform/ changes nothing: the label is in app-hosts.ts', () => {
    expect(read('../platform/src/signin/app-hosts.ts')).toMatch(/^ {2}'two-losing-games',$/m);
    expect(execFileSync('node', ['app-hosts.mjs', '--check'], { cwd: '../platform', encoding: 'utf8' })).toMatch(/is current/);
  });

  it.skipIf(!MONOREPO)('the CI workflow has a job for the app: lint, typecheck, coverage with the database tests and their Postgres, build, the walkthrough', () => {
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
    expect(read('test/schema-race.test.ts')).toMatch(/it\.runIf\(IN_CI && MONOREPO\)\('TLG_PG_URL is set/);
    // The database tests run inside `npm run coverage`.
    expect(fs.existsSync('test/schema.test.ts')).toBe(true);
  });

  it.skipIf(!MONOREPO)('the commit-scope line of CLAUDE.md lists two-losing-games', () => {
    const line = read('../CLAUDE.md').split('\n').find((l) => l.startsWith('Scope is the affected package:'))!;
    expect(line).toContain('`two-losing-games`');
  });

  it.skipIf(!MONOREPO)('the root README\'s "Games and toys" table has a row for the app at its hintwise.org address', () => {
    const readme = read('../README.md');
    const start = readme.indexOf('### Games and toys');
    const table = readme.slice(start, readme.indexOf('\n## ', start));
    expect(table).toMatch(/^\| \[Two Losing Games\]\(https:\/\/two-losing-games\.hintwise\.org\/\) \(\[code\]\(\.\/two-losing-games\)\) \| .+ \|$/m);
  });
});
