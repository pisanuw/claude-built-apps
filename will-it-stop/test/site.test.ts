/**
 * AC-22 (the deploy files and the shared lists, read from the branch) and the platform's layout rules on a real
 * `vite build` made without Supabase env: no footer of the app's own, `body` never a row flexbox, the title and the
 * favicon, and no request, sign-in or model code in the first page (sign-in is its own chunk, milestone 5).
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

const read = (p: string) => fs.readFileSync(p, 'utf8');
/** In this repository; in the pisan-labs mirror (this folder alone) the checks of the shared files are skipped (R6.1-2). */
const MONOREPO = fs.existsSync('../platform/supabase.json') && fs.existsSync('../CLAUDE.md');
const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

let dist = '';
beforeAll(() => {
  dist = fs.mkdtempSync(path.join(os.tmpdir(), 'wis-dist-'));
  execFileSync('npx', ['vite', 'build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error'], {
    env: { ...process.env, VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' },
    stdio: 'pipe',
  });
}, 120_000);

describe('the platform layout rules on the built page', () => {
  it('neither dist/ nor src/ holds a footer: the deploy adds it', () => {
    const files = [...walk(dist), ...walk('src'), 'index.html'].filter((f) => !f.endsWith('.map'));
    expect(files.length).toBeGreaterThan(10);
    for (const f of files) {
      const text = read(f);
      expect(text.includes('data-site-footer'), f).toBe(false);
      expect(text.includes('Want something like this'), f).toBe(false);
    }
  });

  it('has the title, a favicon, and the header and the line in the served HTML', () => {
    const html = read(path.join(dist, 'index.html'));
    expect(html).toMatch(/<title>Will It Stop\?<\/title>/);
    expect(html).toMatch(/<link rel="icon" href="data:image\/svg\+xml,/);
    expect(html).toContain('<header class="top-bar"><h1>Will it stop?</h1>');
    expect(html).toContain('<p class="intro">Read the little program. Bet whether it ever stops. <a href="#/about" class="intro-about">What is this?</a></p>');
    expect(html).toMatch(/<link rel="stylesheet"[^>]*assets\/index-[^>]+\.css">/);
  });

  it('the book face: two files of one open-licensed font, served from the page\'s own address with the licence, and light', () => {
    // As published in @fontsource/charis-sil 6.0.2 (files/charis-sil-latin-<weight>-normal.woff2), unchanged.
    const FONTS = {
      'charis-sil-latin-400-normal.woff2': 'a43660ec86eff8d630b68ddf19af2a4f49dfad2ba7951aa8be74af43895658ce',
      'charis-sil-latin-700-normal.woff2': '13fe7b491a7c92c95a670d9bb7f03b955311f50405aef521ea13cb5173db3cf6',
    };
    const dir = path.join(dist, 'fonts');
    expect(fs.readdirSync(dir).sort()).toEqual(['FONTS.txt', 'OFL-CharisSIL.txt', ...Object.keys(FONTS)].sort());
    let bytes = 0;
    for (const [name, sha] of Object.entries(FONTS)) {
      const file = fs.readFileSync(path.join(dir, name));
      expect(createHash('sha256').update(file).digest('hex'), name).toBe(sha);
      bytes += file.length;
    }
    expect(bytes).toBeLessThan(50_000);
    expect(read(path.join(dir, 'OFL-CharisSIL.txt'))).toContain('SIL OPEN FONT LICENSE Version 1.1');
    const html = read(path.join(dist, 'index.html'));
    const css = walk(dist).filter((f) => f.endsWith('.css')).map(read).join('\n');
    const faces = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]);
    const own = faces.filter((f) => f.includes('.woff2'));
    expect(own).toHaveLength(2);
    for (const f of own) expect(f).toMatch(/font-display:\s*swap/);
    for (const name of Object.keys(FONTS)) expect(own.filter((f) => f.includes(`../fonts/${name}`))).toHaveLength(1);
    // The regular weight is asked for with the page; the bold one when the stylesheet names it (R196.1-3).
    expect([...html.matchAll(/<link rel="preload" href="([^"]+)" as="font" type="font\/woff2" crossorigin/g)].map((m) => m[1])).toEqual(['./fonts/charis-sil-latin-400-normal.woff2']);
    // The other faces are the device's own serifs, scaled to this one; they load nothing.
    for (const f of faces.filter((x) => !own.includes(x))) {
      expect(f).toMatch(/src:\s*local\(/);
      expect(f).not.toMatch(/url\(/);
      for (const d of ['size-adjust', 'ascent-override', 'descent-override', 'line-gap-override']) expect(f).toContain(`${d}:`);
    }
    expect(read('package.json')).not.toMatch(/fontsource/);
  });

  it('the meta description promises a new five each day, as milestone 2 makes true (R1a.2-4)', () => {
    const html = read(path.join(dist, 'index.html'));
    const description = html.match(/<meta name="description" content="([^"]*)"/)![1];
    expect(description).toContain('Five new programs to call each day, the same for everyone.');
  });

  it('body is never a row flexbox', () => {
    const html = read(path.join(dist, 'index.html'));
    const css = [html.match(/<style>([\s\S]*?)<\/style>/)![1], ...walk(dist).filter((f) => f.endsWith('.css')).map(read)].join('\n');
    const bodies = [...css.matchAll(/(?:^|[}\s,])body\s*\{([^}]*)\}/g)];
    expect(bodies.length).toBeGreaterThan(0);
    for (const [, body] of bodies) expect(body).not.toMatch(/display:\s*(inline-)?flex/);
  });

  it('the first page carries no sign-in, no Data API call and no model SDK: sign-in is a chunk loaded only with the public values (milestone 5)', () => {
    const html = read(path.join(dist, 'index.html'));
    const scripts = [...html.matchAll(/<script[^>]*src="\.\/([^"]+)"/g)].map((m) => m[1]);
    expect(scripts).toHaveLength(1);
    expect(html).not.toMatch(/modulepreload/);
    const entry = read(path.join(dist, scripts[0]));
    // Case-sensitive: the privacy note names "Supabase" and the empty VITE_SUPABASE_* values are inlined; the client
    // library's package name, classes and calls are what must not be here.
    expect(entry).not.toMatch(/supabase|GoTrueClient|PostgrestClient|createClient|signInWith|XMLHttpRequest|WebSocket/);
    expect(entry).not.toMatch(/auth\.hintwise\.org|anthropic/i);
    // No address but the SVG namespace, the app's own (the share text and a program's link, AC-26 and AC-31) and the
    // source of the Collatz bound, a link the visitor may follow (AC-33). Built without Supabase env, the crowd
    // counts' address (AC-27) is not in the page at all.
    expect(new Set([...entry.matchAll(/https?:\/\/[^\s"'`)]+/g)].map((m) => m[0]))).toEqual(
      new Set(['http://www.w3.org/2000/svg', 'https://will-it-stop.hintwise.org', 'https://doi.org/10.1007/s11227-025-07337-0']),
    );
    // The sign-in chunk is reached only through the dynamic import in main.ts, behind supabaseEnv().
    const chunks = walk(dist).filter((f) => f.endsWith('.js'));
    const signin = chunks.filter((f) => /signin-boot/.test(path.basename(f)));
    expect(signin).toHaveLength(1);
    expect(read(signin[0])).toMatch(/supabase/);
    expect(read('src/main.ts')).toMatch(/const env = supabaseEnv\(\);[\s\S]*if \(env\)\s+void import\('\.\/signin-boot'\)/);
    // The app's own code asks for the email with sendMagicLink (the code and the link), never signInWithOtp.
    for (const f of walk('src').filter((x) => x.endsWith('.ts'))) {
      expect(read(f).replace(/^\s*(\*|\/\/).*$/gm, '')).not.toMatch(/\.signInWithOtp\(/);
    }
    for (const f of chunks) expect(read(f)).not.toMatch(/anthropic|auth\.hintwise\.org/i);
    expect(fs.existsSync('src/lib/llm.ts')).toBe(false);
    expect(read('package.json')).not.toMatch(/anthropic/);
  });
});

describe('AC-22 ready to deploy', () => {
  const target = read('deploy/target.yml');
  // In the mirror, the values of platform/supabase.json on 2026-12-26, which target.yml must still hold.
  const supa = (MONOREPO
    ? JSON.parse(read('../platform/supabase.json'))
    : { url: 'https://auth.hintwise.org', anonKey: target.match(/^ {2}VITE_SUPABASE_ANON_KEY: (\S+)$/m)![1] }) as { url: string; anonKey: string };

  it('deploy/target.yml: netlify, supabase, the two public values, the pisan.me name the runner swaps, no functions', () => {
    expect(target).toMatch(/^provider: netlify$/m);
    expect(target).toMatch(/^supabase: true$/m);
    expect(target).toMatch(/^directory: will-it-stop$/m);
    expect(target).toMatch(/^ {2}customDomain: will-it-stop\.pisan\.me$/m);
    expect(target).toMatch(/^ {2}functionsDir: ''$/m);
    expect(target).toMatch(/^ {2}siteName: will-it-stop$/m);
    expect(target).toMatch(/^ {2}accountSlug: yusuf-pisan$/m);
    expect(target).toContain(`  VITE_SUPABASE_URL: ${supa.url}\n`);
    expect(target).toContain(`  VITE_SUPABASE_ANON_KEY: ${supa.anonKey}\n`);
    expect(target).toMatch(/^envPassthrough: \[\]$/m);
    expect(target).not.toMatch(/service_role|SERVICE_ROLE|REPLACE_WITH/);
    expect(target).not.toMatch(/^(footer|analytics|sitemap): false/m);
    expect(fs.existsSync('netlify')).toBe(false);
  });

  it('.env.example and the one migration exist', () => {
    expect(read('.env.example')).toMatch(/^VITE_SUPABASE_URL=$/m);
    expect(read('.env.example')).toMatch(/^VITE_SUPABASE_ANON_KEY=$/m);
    expect(fs.readdirSync('supabase/migrations')).toEqual(['0001_init.sql']);
  });

  it.skipIf(!MONOREPO)('npm run app-hosts in platform/ changes nothing: the label is in app-hosts.ts', () => {
    expect(read('../platform/src/signin/app-hosts.ts')).toMatch(/^ {2}'will-it-stop',$/m);
    expect(execFileSync('node', ['app-hosts.mjs', '--check'], { cwd: '../platform', encoding: 'utf8' })).toMatch(/is current/);
  });

  it.skipIf(!MONOREPO)('the CI workflow has a job for the app: lint, typecheck, coverage with the database tests and their Postgres, build, the walkthrough', () => {
    const ci = read('../.github/workflows/ci.yml');
    const start = ci.indexOf('\n  will-it-stop:\n');
    expect(start).toBeGreaterThan(0);
    const end = ci.indexOf('\n  platform:\n', start);
    const job = ci.slice(start, end);
    expect(job).toMatch(/working-directory: will-it-stop/);
    for (const step of ['npm ci', 'npm run lint', 'npm run typecheck', 'npm run coverage', 'npm run build', 'npm run e2e']) expect(job, step).toContain(`run: ${step}`);
    expect(job).toMatch(/uses: \.\/\.github\/actions\/postgres\n\s+with:\n\s+port: 55437\n/);
    expect(job).toMatch(/WIS_PG_URL: postgres:\/\/postgres:race@127\.0\.0\.1:55437\/postgres/);
    expect(ci.match(/port: 55437\n/g)).toHaveLength(1);
    expect(read('test/schema-race.test.ts')).toMatch(/it\.runIf\(IN_CI\)\('WIS_PG_URL is set/);
  });

  it('the coverage thresholds are 85%', () => {
    expect(read('vitest.config.ts')).toMatch(/thresholds: \{ statements: 85, branches: 85, functions: 85, lines: 85 \}/);
  });

  it.skipIf(!MONOREPO)('the commit-scope line of CLAUDE.md lists will-it-stop', () => {
    const line = read('../CLAUDE.md').split('\n').find((l) => l.startsWith('Scope is the affected package:'))!;
    expect(line).toContain('`will-it-stop`');
  });

  it.skipIf(!MONOREPO)('the root README\'s "Games and toys" table has a row for the app at its hintwise.org address', () => {
    const readme = read('../README.md');
    const start = readme.indexOf('### Games and toys');
    const table = readme.slice(start, readme.indexOf('\n## ', start));
    expect(table).toMatch(/^\| \[Will It Stop\?\]\(https:\/\/will-it-stop\.hintwise\.org\/\) \(\[code\]\(\.\/will-it-stop\)\) \| .+ \|$/m);
  });
});
