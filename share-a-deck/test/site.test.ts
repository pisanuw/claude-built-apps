/**
 * AC-9 (the parts a file can show: the footer left to the deploy, the static first-paint layout, the favicon, the
 * title) on a real `vite build` made without Supabase env, and AC-19 (the deploy files). e2e/m1.spec.ts checks the
 * computed layout and the horizontal scroll in a browser.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { GATEWAY_APP } from '../src/lib/llm';

const read = (p: string) => fs.readFileSync(p, 'utf8');
const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

let dist = '';
beforeAll(() => {
  dist = fs.mkdtempSync(path.join(os.tmpdir(), 'sad-dist-'));
  execFileSync('npx', ['vite', 'build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error'], {
    env: { ...process.env, VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' },
    stdio: 'pipe',
  });
}, 120_000);

describe('AC-9 the platform layout rules', () => {
  it('neither dist/ nor src/ holds the footer: the deploy adds it', () => {
    const files = [...walk(dist), ...walk('src'), 'index.html'].filter((f) => !f.endsWith('.map'));
    expect(files.length).toBeGreaterThan(10);
    for (const f of files) {
      const text = read(f);
      expect(text.includes('data-site-footer'), f).toBe(false);
      expect(text.includes('Want something like this'), f).toBe(false);
    }
  });

  it('the built page has the title, a favicon, and #app at min-height 100vh written in the head', () => {
    const html = read(path.join(dist, 'index.html'));
    expect(html).toMatch(/<title>Share-a-Deck<\/title>/);
    expect(html).toMatch(/<link rel="icon" href="data:image\/svg\+xml,/);
    const style = html.match(/<style>([\s\S]*?)<\/style>/)![1];
    expect(style).toMatch(/#app\s*\{[^}]*min-height:\s*100vh/);
    // The header is in the served HTML, so the first paint already has the bar.
    expect(html).toMatch(/<header class="top-bar"><a class="brand" href="#\/">Share-a-Deck<\/a><div class="top-actions"><hw-theme-toggle><\/hw-theme-toggle><div id="signin"/);
    expect(html).toMatch(/<link rel="stylesheet"[^>]*assets\/index-[^>]+\.css">/);
  });

  it('body is never a row flexbox', () => {
    const html = read(path.join(dist, 'index.html'));
    const css = [html.match(/<style>([\s\S]*?)<\/style>/)![1], ...walk(dist).filter((f) => f.endsWith('.css')).map(read)].join('\n');
    for (const [, body] of css.matchAll(/(?:^|[}\s,])body\s*\{([^}]*)\}/g)) {
      expect(body).not.toMatch(/display:\s*(inline-)?flex/);
    }
  });
});

describe('the link preview: what a crawler reads in the built page, without running a script', () => {
  const site = 'https://share-a-deck.hintwise.org/';
  const head = () => {
    const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
    return html.slice(0, html.indexOf('</head>')).replace(/<!--[\s\S]*?-->/g, '');
  };
  /** The value of a tag that must be there exactly once. */
  const one = (attr: 'property' | 'name', key: string) => {
    const found = [...head().matchAll(new RegExp(`<meta ${attr}="${key}" content="([^"]*)" />`, 'g'))];
    expect(found, `${attr}="${key}"`).toHaveLength(1);
    return found[0][1];
  };

  it('holds each og: and twitter: tag once, with the page\'s own title and description and absolute addresses', () => {
    const title = head().match(/<title>([^<]*)<\/title>/)![1];
    const description = one('name', 'description');
    expect(one('property', 'og:type')).toBe('website');
    expect(one('property', 'og:site_name')).toBe('HintWise');
    expect(one('property', 'og:url')).toBe(site);
    expect(one('property', 'og:title')).toBe(title);
    expect(one('property', 'og:description')).toBe(description);
    expect(one('property', 'og:image')).toBe(`${site}og.png`);
    expect(one('property', 'og:image:alt').length).toBeGreaterThan(40);
    expect(one('name', 'twitter:card')).toBe('summary_large_image');
    expect(one('name', 'twitter:title')).toBe(title);
    expect(one('name', 'twitter:description')).toBe(description);
    expect(one('name', 'twitter:image')).toBe(`${site}og.png`);
    expect(head().match(/<link rel="canonical"[^>]*>/g)).toEqual([`<link rel="canonical" href="${site}" />`]);
  });

  it('the image is in the build at the path the tags name: a PNG of the size they give, under 250 KB', () => {
    const png = fs.readFileSync(path.join(dist, new URL(one('property', 'og:image')).pathname));
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
    expect([one('property', 'og:image:width'), one('property', 'og:image:height')]).toEqual(['1200', '630']);
    expect(png.length).toBeLessThan(250 * 1024);
  });
});

/** R1.1-4: the app's mirror has none of the monorepo's files; the checks of them run in the monorepo only. */
const MONOREPO = fs.existsSync('../platform/supabase.json') && fs.existsSync('../CLAUDE.md');
/** platform/supabase.json's public values, pinned for the mirror (the monorepo's run compares them). */
const SUPABASE_PIN = {
  url: 'https://auth.hintwise.org',
  anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFya3R4bHJseWNlZmZ5b3pkd2hxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY4ODEwMTAsImV4cCI6MjA5MjQ1NzAxMH0.Vuku-irT3kAHZYibK23q6dpyOEqV_Eg5zB78I3dyshE',
};

describe('AC-19 ready to deploy', () => {
  const target = read('deploy/target.yml');
  const supa = MONOREPO ? (JSON.parse(read('../platform/supabase.json')) as { url: string; anonKey: string }) : SUPABASE_PIN;

  it.runIf(MONOREPO)('R1.1-4: the pinned public values are platform/supabase.json’s', () => {
    const real = JSON.parse(read('../platform/supabase.json')) as { url: string; anonKey: string };
    expect({ url: real.url, anonKey: real.anonKey }).toEqual(SUPABASE_PIN);
  });

  it('deploy/target.yml: netlify, supabase, the pisan.me name the runner swaps, no functions, the public values', () => {
    expect(target).toMatch(/^provider: netlify$/m);
    expect(target).toMatch(/^supabase: true$/m);
    expect(target).toMatch(/^directory: share-a-deck$/m);
    expect(target).toMatch(/^ {2}customDomain: share-a-deck\.pisan\.me$/m);
    expect(target).toMatch(/^ {2}functionsDir: ''$/m);
    expect(target).toMatch(/^ {2}siteName: share-a-deck$/m);
    expect(target).toContain(`  VITE_SUPABASE_URL: ${supa.url}\n`);
    expect(target).toContain(`  VITE_SUPABASE_ANON_KEY: ${supa.anonKey}\n`);
    expect(target).not.toMatch(/service_role|SERVICE_ROLE/);
  });

  it('.env.example and the migration exist; the template llm.ts and its test are kept for the gateway', () => {
    expect(read('.env.example')).toMatch(/^VITE_SUPABASE_URL=$/m);
    expect(read('.env.example')).toMatch(/^VITE_SUPABASE_ANON_KEY=$/m);
    expect(fs.existsSync('supabase/migrations/0001_init.sql')).toBe(true);
    expect(fs.readdirSync('supabase/migrations')).toEqual(['0001_init.sql']);
    expect(fs.existsSync('src/lib/llm.ts')).toBe(true);
    expect(fs.existsSync('test/llm.test.ts')).toBe(true);
    expect(GATEWAY_APP).toBe('share-a-deck');
  });

  it.runIf(MONOREPO)('the commit-scope line of CLAUDE.md lists share-a-deck', () => {
    const line = read('../CLAUDE.md').split('\n').find((l) => l.startsWith('Scope is the affected package:'))!;
    expect(line).toContain('`share-a-deck`');
  });

  it.runIf(MONOREPO)('npm run app-hosts in platform/ changes nothing: the label is in app-hosts.ts', () => {
    expect(read('../platform/src/signin/app-hosts.ts')).toMatch(/'share-a-deck'/);
    expect(execFileSync('node', ['app-hosts.mjs', '--check'], { cwd: '../platform', encoding: 'utf8' })).toMatch(/is current/);
  });

  it.runIf(MONOREPO)('the CI workflow has a job for the app: lint, typecheck, coverage with its Postgres, build, the walkthrough', () => {
    const ci = read('../.github/workflows/ci.yml');
    const start = ci.indexOf('\n  share-a-deck:\n');
    expect(start).toBeGreaterThan(0);
    const end = ci.indexOf('\n  platform:\n', start);
    const job = ci.slice(start, end);
    expect(job).toMatch(/working-directory: share-a-deck/);
    for (const step of ['npm ci', 'npm run lint', 'npm run typecheck', 'npm run coverage', 'npm run build', 'npm run e2e']) expect(job, step).toContain(`run: ${step}`);
    expect(job).toMatch(/uses: \.\/\.github\/actions\/postgres\n\s+with:\n\s+port: 55433\n/);
    expect(job).toMatch(/SAD_PG_URL: postgres:\/\/postgres:race@127\.0\.0\.1:55433\/postgres/);
    // The race test fails, not skips, in CI without the address.
    expect(read('test/schema-race.test.ts')).toMatch(/it\.runIf\(IN_CI\)\('SAD_PG_URL is set/);
  });
});
