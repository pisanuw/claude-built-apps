/**
 * AC-17 (the files of milestone 1's pull request: the deploy file, the app-hosts line, the CI job, the lockfile, the
 * footer left to the deploy and `body` not a row flexbox), with a real `vite build` made without Supabase env, and
 * the template pieces section 6 asks to delete (the model SDK). e2e/m1.spec.ts checks the layout in a browser.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

const read = (p: string) => fs.readFileSync(p, 'utf8');
const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

let dist = '';
beforeAll(() => {
  dist = fs.mkdtempSync(path.join(os.tmpdir(), 'wcw-dist-'));
  execFileSync('npx', ['vite', 'build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error'], {
    env: { ...process.env, VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' },
    stdio: 'pipe',
  });
}, 120_000);

/**
 * In claude-built-apps the files beside the app are read too (platform/, the root CI, CLAUDE.md, the catalog). The
 * app's mirror in pisan-labs runs this folder alone (knowledge, 2026-12-18), so those checks run only where the
 * monorepo is, and the public values come from deploy/target.yml.
 */
const MONOREPO = ['../platform/supabase.json', '../CLAUDE.md', '../.github/workflows/ci.yml', '../README.md'].every((f) => fs.existsSync(f));
const targetValue = (key: string) => read('deploy/target.yml').match(new RegExp(`^ {2}${key}: (\\S+)$`, 'm'))![1];

describe('AC-17 the deploy files', () => {
  const target = read('deploy/target.yml');
  const supa = (MONOREPO ? JSON.parse(read('../platform/supabase.json')) : { url: targetValue('VITE_SUPABASE_URL'), anonKey: targetValue('VITE_SUPABASE_ANON_KEY') }) as { url: string; anonKey: string };

  it('deploy/target.yml: netlify, supabase: true, the public values, the site name and the pisan.me name the runner swaps', () => {
    expect(target).toMatch(/^provider: netlify$/m);
    expect(target).toMatch(/^supabase: true$/m);
    expect(target).toMatch(/^directory: worst-case-workshop$/m);
    expect(target).toMatch(/^ {2}siteName: worst-case-workshop$/m);
    expect(target).toMatch(/^ {2}customDomain: worst-case-workshop\.pisan\.me$/m);
    expect(target).toMatch(/^ {2}functionsDir: ''$/m);
    expect(supa.url).toBe('https://auth.hintwise.org');
    expect(target).toContain(`  VITE_SUPABASE_URL: https://auth.hintwise.org\n`);
    expect(target).toContain(`  VITE_SUPABASE_ANON_KEY: ${supa.anonKey}\n`);
    expect(target).not.toMatch(/service_role|SERVICE_ROLE|REPLACE_WITH/);
    expect(fs.existsSync('deploy/target.yml.example')).toBe(false);
  });

  it.skipIf(!MONOREPO)('platform/src/signin/app-hosts.ts lists worst-case-workshop, and the stale check passes', () => {
    expect(read('../platform/src/signin/app-hosts.ts')).toMatch(/^ {2}'worst-case-workshop',$/m);
    expect(execFileSync('node', ['app-hosts.mjs', '--check'], { cwd: '../platform', encoding: 'utf8' })).toMatch(/is current/);
  });

  it.skipIf(!MONOREPO)('the CI workflow has a job for the app: lint, typecheck, coverage (thresholds 85), build and e2e', () => {
    const ci = read('../.github/workflows/ci.yml');
    const start = ci.indexOf('\n  worst-case-workshop:\n');
    expect(start).toBeGreaterThan(0);
    const end = ci.indexOf('\n  platform:\n', start);
    expect(end).toBeGreaterThan(start);
    const job = ci.slice(start, end);
    expect(job).toMatch(/working-directory: worst-case-workshop/);
    expect(job).toMatch(/cache-dependency-path: worst-case-workshop\/package-lock\.json/);
    const steps = ['npm ci', 'npm run lint', 'npm run typecheck', 'npm run coverage', 'npm run build', 'npx playwright install --with-deps chromium', 'npm run e2e'];
    let at = 0;
    for (const step of steps) {
      const i = job.indexOf(`run: ${step}\n`, at);
      expect(i, step).toBeGreaterThan(at - 1);
      at = i;
    }
    const thresholds = read('vitest.config.ts').match(/thresholds:\s*\{([^}]*)\}/)![1];
    for (const k of ['statements', 'branches', 'functions', 'lines']) expect(thresholds).toMatch(new RegExp(`${k}: 85\\b`));
  });

  it.skipIf(!MONOREPO)('package-lock.json is committed (force-added past the root .gitignore)', () => {
    const tracked = execFileSync('git', ['ls-files', 'package-lock.json'], { encoding: 'utf8' }).trim();
    expect(tracked).toBe('package-lock.json');
    const lock = JSON.parse(read('package-lock.json')) as { name: string; packages: Record<string, unknown> };
    expect(lock.name).toBe('worst-case-workshop');
  });

  it('the migration is the only one, and the commit-scope line of CLAUDE.md lists worst-case-workshop', () => {
    expect(fs.readdirSync('supabase/migrations')).toEqual(['0001_init.sql']);
    expect(fs.existsSync('package-lock.json')).toBe(true);
    if (!MONOREPO) return;
    const line = read('../CLAUDE.md').split('\n').find((l) => l.startsWith('Scope is the affected package:'))!;
    expect(line).toContain('`worst-case-workshop`');
  });

  it('the model SDK and the template llm.ts are gone: the app calls no model (section 6)', () => {
    const pkg = JSON.parse(read('package.json')) as { dependencies: Record<string, string>; devDependencies: Record<string, string> };
    expect(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter((d) => d.includes('anthropic'))).toEqual([]);
    expect(fs.existsSync('src/lib/llm.ts')).toBe(false);
    expect(fs.existsSync('test/llm.test.ts')).toBe(false);
  });
});

describe('AC-17 the footer and the layout are left to the deploy', () => {
  it('neither src/, index.html nor the build holds the footer', () => {
    const files = [...walk(dist), ...walk('src'), 'index.html'].filter((f) => !f.endsWith('.map'));
    expect(files.length).toBeGreaterThan(8);
    for (const f of files) {
      const text = read(f);
      expect(text.includes('data-site-footer'), f).toBe(false);
      expect(text.includes('Want something like this'), f).toBe(false);
    }
  });

  it('body is never a row flexbox, in the page or in any stylesheet', () => {
    const html = read(path.join(dist, 'index.html'));
    const css = [html.match(/<style>([\s\S]*?)<\/style>/)![1], read('src/styles.css'), ...walk(dist).filter((f) => f.endsWith('.css')).map(read)].join('\n');
    const bodies = [...css.matchAll(/(?:^|[}\s,])body\s*\{([^}]*)\}/g)];
    expect(bodies.length).toBeGreaterThan(0);
    for (const [, body] of bodies) expect(body).not.toMatch(/display:\s*(inline-)?flex/);
  });

  it('the built page has the title, the favicon, the header and the sentence in its HTML, and links one stylesheet', () => {
    const html = read(path.join(dist, 'index.html'));
    expect(html).toMatch(/<title>Worst Case Workshop<\/title>/);
    expect(html).toMatch(/<link rel="icon" href="data:image\/svg\+xml,/);
    expect(html).toContain('<header class="top-bar"><h1><a class="brand" href="#/">Worst Case Workshop</a></h1><div class="top-actions"><hw-theme-toggle></hw-theme-toggle></div></header>');
    expect(html).toContain('<p class="lede">Make quicksort work hard: swap two cards to raise the count. Beat 118.</p>');
    expect(html.match(/<link rel="stylesheet"[^>]*assets\/index-[^>]+\.css">/g)).toHaveLength(1);
    // No analytics tag, footer or third-party script of the app's own: the only script is the bundle (and the theme snippet).
    const scripts = [...html.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1]);
    expect(scripts.filter((a) => /src=/.test(a)).every((a) => /src="\.\/assets\/index-[^"]+\.js"/.test(a))).toBe(true);
    // The only absolute addresses are the app's own two in the link preview's tags (AC-44, D-78), which load nothing.
    const own = [
      '<meta property="og:image" content="https://worst-case-workshop.hintwise.org/og.png" />',
      '<meta property="og:url" content="https://worst-case-workshop.hintwise.org/" />',
    ];
    for (const tag of own) expect(html.split(tag)).toHaveLength(2);
    expect(own.reduce((h, tag) => h.replace(tag, ''), html)).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
  });

  it('a build without the Supabase values sends no Supabase or sign-in code to the page', () => {
    const js = walk(dist).filter((f) => f.endsWith('.js')).map(read).join('\n');
    expect(js).not.toMatch(/auth\.hintwise\.org|createClient|\/rest\/v1|\/auth\/v1|GoTrue/);
  });

  it('with the values (milestone 5), the sign-in library is a module of its own, loaded after the page; the first script has none of it', () => {
    const live = fs.mkdtempSync(path.join(os.tmpdir(), 'wcw-live-'));
    execFileSync('npx', ['vite', 'build', '--outDir', live, '--emptyOutDir', '--logLevel', 'error'], {
      env: { ...process.env, VITE_SUPABASE_URL: 'https://auth.hintwise.org', VITE_SUPABASE_ANON_KEY: 'anon-key' },
      stdio: 'pipe',
    });
    const html = read(path.join(live, 'index.html'));
    const entry = html.match(/<script type="module" crossorigin src="\.?\/assets\/([^"]+\.js)"/)![1];
    const files = walk(path.join(live, 'assets')).filter((f) => f.endsWith('.js'));
    const first = read(path.join(live, 'assets', entry));
    expect(first).not.toMatch(/GoTrue|createClient\(/);
    expect(first).toMatch(/account-boot-[\w-]+\.js/);
    const boot = files.find((f) => /account-boot-/.test(f))!;
    expect(read(boot)).toMatch(/GoTrue/);
  }, 120_000);
});

describe('AC-42 the finish files (BUILD_ROUTINE.md Step 5)', () => {
  it('in the app: the LICENSE, the mirror\'s own CI with this app\'s gates and walkthrough, and the demo GIF', () => {
    expect(read('LICENSE')).toBe(MONOREPO ? read('../LICENSE') : read('LICENSE'));
    expect(read('LICENSE')).toMatch(/^MIT License/m);
    const ci = read('.github/workflows/ci.yml');
    let at = 0;
    for (const step of ['npm ci', 'npm run lint', 'npm run typecheck', 'npm run coverage', 'npm run build', 'npx playwright install --with-deps chromium', 'npm run e2e']) {
      const i = ci.indexOf(`- run: ${step}\n`, at);
      expect(i, step).toBeGreaterThanOrEqual(at);
      at = i;
    }
    const gif = fs.readFileSync('demo.gif');
    expect(gif.subarray(0, 6).toString('latin1')).toBe('GIF89a');
    expect(gif.length).toBeLessThan(2_000_000);
  });

  it.skipIf(!MONOREPO)('in claude-built-apps: the mirror line, the pisan-labs row, the catalog row under its counted heading, and the PROJECTS.md section', () => {
    expect(read('../.github/mirrors.txt').split('\n')).toContain('worst-case-workshop worst-case-workshop');
    const row = read('../scripts/pisan-labs-repos.csv')
      .split('\n')
      .find((l) => l.startsWith('worst-case-workshop,'))!;
    expect(row).toMatch(/^worst-case-workshop,worst-case-workshop,https:\/\/worst-case-workshop\.hintwise\.org,"[^"]+ Built with Claude Code\.",[a-z0-9 -]*\bclaude-code\b/);
    const readme = read('../README.md');
    expect(readme.slice(readme.indexOf('## The catalog'))).toContain('| [Worst Case Workshop](https://worst-case-workshop.hintwise.org/) ([code](./worst-case-workshop)) |');
    // The count test's own verdict is its exit status, whatever reporter the Node in use prints (TAP in Node 22 when not
    // on a terminal, the spec reporter in Node 24: R6.1-1).
    const count = spawnSync(process.execPath, ['--test', 'scripts/readme-app-count.test.mjs'], { cwd: '..', encoding: 'utf8' });
    expect(count.status, `${count.stdout}${count.stderr}`).toBe(0);
    const projects = read('../PROJECTS.md');
    expect(projects).toContain('### [`worst-case-workshop/`](./worst-case-workshop)');
    expect(projects).toContain('See its [README](./worst-case-workshop/README.md).');
  });
});
