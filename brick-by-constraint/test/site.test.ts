/**
 * AC-16 and AC-17: the built page and the deploy files. The built JavaScript
 * names only the hosts of SPEC section 6 (an address inside a bundled
 * library's own message is on the allow-list with its reason); no "built by"
 * footer of the app's own and no row flexbox on `body`; deploy/target.yml,
 * .env.example and the favicon; the model-call files gone; no `.dat` file
 * shipped; and, in this repository, the commit scope, the app-hosts label and
 * the app's CI job. The footer injected below the app at two widths is a
 * Playwright step (e2e/walkthrough.spec.ts).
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

/** Every host written in the built page's files, and why it may be there. */
const ALLOWED_HOSTS: Record<string, string> = {
  'auth.hintwise.org': 'SPEC section 6: Supabase Auth and the data API (the build value VITE_SUPABASE_URL), and the analytics the deploy adds',
  'challenges.cloudflare.com': 'SPEC section 6: the Turnstile script the sign-in panel loads when the platform asks for a check',
  'github.com': 'supabase-js: documentation links inside its warning messages; never requested',
  localhost: "supabase-js: auth-js's default address for a local server, unused because the client is given auth.hintwise.org",
  'www.w3.org': 'XML namespace names (SVG) in the sign-in icons and the theme switch; never requested',
};

let out: string;
let files: Record<string, string>;
let builtHtml: string;
let builtCss: string;
let allFiles: string[];

beforeAll(async () => {
  out = fs.mkdtempSync(path.join(os.tmpdir(), 'brick-by-constraint-site-'));
  // The production values of deploy/target.yml, so the scan sees what the deploy builds.
  process.env.VITE_SUPABASE_URL = target.env.VITE_SUPABASE_URL;
  process.env.VITE_SUPABASE_ANON_KEY = target.env.VITE_SUPABASE_ANON_KEY;
  try {
    await build({ logLevel: 'silent', build: { outDir: out, emptyOutDir: true, sourcemap: false } });
  } finally {
    delete process.env.VITE_SUPABASE_URL;
    delete process.env.VITE_SUPABASE_ANON_KEY;
  }
  files = {};
  allFiles = [];
  const walk = (dir: string) => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, d.name);
      if (d.isDirectory()) walk(p);
      else {
        allFiles.push(path.relative(out, p));
        if (/\.(html|js|css|json|svg|txt)$/.test(d.name)) files[path.relative(out, p)] = fs.readFileSync(p, 'utf8');
      }
    }
  };
  walk(out);
  builtHtml = files['index.html'];
  builtCss = Object.entries(files)
    .filter(([f]) => f.endsWith('.css'))
    .map(([, t]) => t)
    .join('\n');
}, 120_000);

describe('AC-17: the built page', () => {
  it('makes dist/index.html and no file with the extension .dat', () => {
    expect(builtHtml).toContain('<div id="app">');
    expect(allFiles.filter((f) => f.toLowerCase().endsWith('.dat'))).toEqual([]);
  });

  it('writes only the hosts of SPEC section 6, and library messages on the allow-list, each with its reason', () => {
    const found = new Map<string, string[]>();
    for (const [f, text] of Object.entries(files)) {
      for (const m of text.matchAll(/\b(?:https?|wss?):\/\/([a-z0-9*][a-z0-9.*-]*)/gi)) {
        const host = m[1].toLowerCase().replace(/\.$/, '');
        found.set(host, [...(found.get(host) ?? []), f]);
      }
    }
    const unexpected = [...found].filter(([h]) => !(h in ALLOWED_HOSTS)).map(([h, fs]) => `${h} in ${[...new Set(fs)].join(', ')}`);
    expect(unexpected).toEqual([]);
    for (const reason of Object.values(ALLOWED_HOSTS)) expect(reason.length).toBeGreaterThan(20);
    expect(found.has('auth.hintwise.org')).toBe(true);
    // The scan catches a host it is for.
    expect('fetch("https://cdn.example.net/x")'.match(/\b(?:https?|wss?):\/\/([a-z0-9*][a-z0-9.*-]*)/i)?.[1]).toBe('cdn.example.net');
  });

  it('loads no font, stylesheet or script from outside the page', () => {
    const refs = [...builtHtml.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
    for (const r of refs) expect(r, r).toMatch(/^(\.?\/|data:)/);
    expect(builtCss).not.toMatch(/@import|url\(\s*['"]?https?:/);
  });

  it('carries the head snippet, the title and the first words in the HTML, and the favicon tag of platform/brand, byte for byte', () => {
    expect(builtHtml).toContain("localStorage.getItem('hw-theme')");
    expect(builtHtml).toContain('<title>Brick by Constraint</title>');
    expect(builtHtml).toContain('Turn a shape made of cubes into standard bricks');
    const favicon = MONOREPO ? fs.readFileSync('../platform/brand/favicon-link.html', 'utf8').trim() : null;
    const source = fs.readFileSync('index.html', 'utf8');
    const tag = source.match(/<link rel="icon"[^>]*>/)![0];
    if (favicon) expect(tag).toBe(favicon);
    expect(tag).toContain('fill=\'%23312E81\'');
  });
});

describe('AC-80 (f) and AC-49: the turning view and the search are files of their own', () => {
  const js = () => allFiles.filter((f) => f.endsWith('.js'));
  it('the turning view is a chunk the page imports only on demand: no tag in index.html and no static import', () => {
    const turn = js().filter((f) => /(^|\/)turn-view-[\w-]+\.js$/.test(f));
    expect(turn).toHaveLength(1);
    const name = path.basename(turn[0]);
    // Its code (the camera, the scene, the turning) is in that file and not in the entry. Since CR-4 the frame (the
    // canvas's size, the Pause button's words, the hint) is the entry's, so the box keeps its height while it loads (D-111).
    expect(files[turn[0]]).toContain('turning by itself');
    const entry = [...builtHtml.matchAll(/<script[^>]*src="\.?\/?([^"]+)"/g)].map((m) => m[1]);
    expect(entry).toHaveLength(1);
    expect(files[entry[0]]).not.toContain('turning by itself');
    expect(files[entry[0]]).toContain('Drag it to turn it');
    expect(builtHtml).not.toContain('turn-view');
    for (const f of js()) {
      if (f === turn[0]) continue;
      // Only a dynamic import() names it; no `import ... from` and no bare `import "..."` does.
      const text = files[f];
      expect(text, f).not.toMatch(new RegExp(`(from|import)\\s*["'][^"']*${name.replace('.', '\\.')}`));
    }
    expect(files[entry[0]]).toMatch(new RegExp(`import\\([^)]*${name.split('-')[0]}`));
  });

  it("the search's Web Worker is a file of its own on the same origin", () => {
    const worker = js().filter((f) => /improve\.worker-[\w-]+\.js$/.test(f));
    expect(worker).toHaveLength(1);
    expect(files[worker[0]]).not.toMatch(/https?:\/\//);
  });
});

describe('AC-74: the brick maker\'s name only in About\'s one disclaimer line', () => {
  it('a case-blind search of the built files finds "lego" only inside the disclaimer, once, and in no file name', async () => {
    const { DISCLAIMER } = await import('../src/ui/about-view');
    let inDisclaimer = 0;
    for (const [f, t] of Object.entries(files)) {
      const all = [...t.matchAll(/lego/gi)].length;
      const ok = t.split(DISCLAIMER).length - 1;
      expect(all, f).toBe(ok);
      inDisclaimer += ok;
    }
    expect(inDisclaimer).toBe(1);
    for (const f of allFiles) expect(f.toLowerCase(), f).not.toContain('lego');
    expect(builtHtml.match(/<title>[^<]*<\/title>/)![0].toLowerCase()).not.toContain('lego');
    // The search finds the word in any case and inside a longer word, so it can fail.
    expect('An ALLEGORY'.match(/lego/gi)).toHaveLength(1);
  });

  it('never in the LDraw file or the CSV of any sample, nor in a heading or a button of the source', async () => {
    const { SAMPLES } = await import('../src/samples');
    const { parseLayerText } = await import('../src/core/layer-text');
    const { tileGreedy } = await import('../src/core/tiling');
    const { toLDraw } = await import('../src/core/ldraw');
    const { partsCsv, partsList } = await import('../src/core/parts');
    for (const s of SAMPLES) {
      const r = parseLayerText(s.text);
      if (!r.ok) throw new Error(s.id);
      const bricks = tileGreedy(r.model);
      expect(`${toLDraw(bricks, s.name)}\n${partsCsv(partsList(bricks))}`.toLowerCase(), s.id).not.toContain('lego');
    }
    const sources = (fs.readdirSync('src', { recursive: true }) as string[]).filter((p) => /\.(ts|css|html|json|txt)$/.test(p));
    const hits = sources.filter((p) => /lego/i.test(fs.readFileSync(path.join('src', p), 'utf8')));
    expect(hits).toEqual([path.join('ui', 'about-view.ts')]);
  });

  it('the live build ships no source maps (D-96)', async () => {
    expect(allFiles.filter((f) => f.endsWith('.map'))).toEqual([]);
    const config = (await import('../vite.config')).default as { build: { sourcemap: unknown } };
    expect(config.build.sourcemap).toBe(false);
  });
});

describe('the finish files on the branch (AC-78\'s catalog, write-up and mirror, prepared in M6)', () => {
  it.skipIf(!MONOREPO)('the root README has the row, PROJECTS.md the write-up, mirrors.txt the line and the pisan-labs list the row', () => {
    const readme = fs.readFileSync('../README.md', 'utf8');
    expect(readme).toContain('| [Brick by Constraint](https://brick-by-constraint.hintwise.org/) ([code](./brick-by-constraint)) |');
    const projects = fs.readFileSync('../PROJECTS.md', 'utf8');
    // Brick's write-up found by its heading, up to the next write-up or the end: a later write-up may follow it.
    const at = projects.indexOf('### [`brick-by-constraint/`]');
    expect(at).toBeGreaterThanOrEqual(0);
    const next = projects.indexOf('\n### [', at);
    const section = next === -1 ? projects.slice(at) : projects.slice(at, next + 1);
    expect(section).toMatch(/^### \[`brick-by-constraint\/`\]/);
    // The honest limitation of AC-44, in the write-up's words.
    expect(section.replace(/\s+/g, ' ')).toContain('it checks how the bricks connect, stud to stud, not physics');
    for (const never of [/\d+ (vitest )?tests/i, /coverage/i, /build (day|time)/i, /lego/i]) expect(section).not.toMatch(never);
    // R6.1-4: About is made from the page's tables; the README is not (only its word list is checked against About's).
    expect(section.replace(/\s+/g, ' ')).toContain('About is made from the same tables the page uses');
    expect(section.replace(/\s+/g, ' ')).not.toMatch(/README (are|is) made from/);
    expect(fs.readFileSync('../.github/mirrors.txt', 'utf8').split('\n')).toContain('brick-by-constraint brick-by-constraint');
    const row = fs.readFileSync('../scripts/pisan-labs-repos.csv', 'utf8').split('\n').find((l) => l.startsWith('brick-by-constraint,'));
    expect(row).toBeDefined();
    expect(row).toContain('https://brick-by-constraint.hintwise.org');
    expect(row).toContain('Built with Claude Code.');
    const topics = row!.slice(row!.lastIndexOf('",') + 2).split(' ');
    expect(topics).toContain('claude-code');
    expect(topics).not.toContain('small-business');
  });

  it('AC-78: the draft publicNotes is on the branch, docs/public-notes.txt: two to four plain sentences on what it does and for whom, then the honest limitation of AC-44, and none of the build\'s own facts', () => {
    const notes = fs.readFileSync('docs/public-notes.txt', 'utf8').trim();
    const limit = 'It checks how the bricks connect, stud to stud. It does not know weight, how hard studs grip, or glue. Treat it as a guide, not a guarantee.';
    const at = notes.indexOf('One honest limitation: ');
    expect(at).toBeGreaterThan(0);
    expect(notes.slice(at)).toBe(`One honest limitation: ${limit.charAt(0).toLowerCase()}${limit.slice(1)}`);
    const before = notes.slice(0, at).trim().split(/(?<=\.)\s+/);
    expect(before.length).toBeGreaterThanOrEqual(2);
    expect(before.length).toBeLessThanOrEqual(4);
    expect(notes).toMatch(/hobby builders/);
    for (const never of [/\d+ (vitest )?tests/i, /coverage/i, /build (day|time)|took \d/i, /typescript|vite|supabase|playwright/i, /lego/i, /\n/]) expect(notes).not.toMatch(never);
  });

  it('L-1: every Playwright step that reads a file of the monorepo skips where the monorepo is absent (the mirror runs this folder alone)', () => {
    const outside = /'\.\.\/\.\.\/|'\.\.', '\.\.'/;
    const found: string[] = [];
    for (const f of fs.readdirSync('e2e').filter((n) => n.endsWith('.ts'))) {
      const lines = fs.readFileSync(`e2e/${f}`, 'utf8').split('\n');
      lines.forEach((l, i) => {
        if (!outside.test(l) || f === 'monorepo.ts') return;
        const guarded = lines.slice(Math.max(0, i - 3), i).some((b) => b.includes('test.skip(!MONOREPO, NOT_IN_MIRROR)'));
        if (!guarded) found.push(`${f}:${i + 1}`);
      });
    }
    expect(found).toEqual([]);
    // The four files with such steps (AC-16, AC-63, AC-68 twice) each use the guard.
    for (const f of ['walkthrough.spec.ts', 'm5b.spec.ts', 'm6.spec.ts', 'm6-account.spec.ts']) expect(fs.readFileSync(`e2e/${f}`, 'utf8'), f).toContain('test.skip(!MONOREPO, NOT_IN_MIRROR)');
  });

  it('the mirror has its LICENSE and its own CI workflow, which runs the gates, the perf guards and the walkthrough', () => {
    expect(fs.readFileSync('LICENSE', 'utf8')).toMatch(/MIT License/);
    const ci = parse(fs.readFileSync('.github/workflows/ci.yml', 'utf8')) as { jobs: { check: { steps: { run?: string }[] } } };
    expect(ci.jobs.check.steps.filter((s) => s.run).map((s) => s.run)).toEqual(['npm ci', 'npm run lint', 'npm run typecheck', 'npm run coverage', 'npm run perf', 'npm run build', 'npx playwright install --with-deps chromium firefox webkit', 'npm run e2e']);
  });
});

describe('AC-16: no footer of its own, and body is not a row flexbox', () => {
  it('adds no "built by" footer (the deploy injects it)', () => {
    expect(builtHtml).not.toMatch(/data-site-footer|site-footer|Want something like this/i);
    for (const f of ['index.html', ...(fs.readdirSync('src', { recursive: true }) as string[]).map((p) => path.join('src', p))]) {
      if (!/\.(ts|js|css|html)$/.test(f)) continue;
      expect(fs.readFileSync(f, 'utf8'), f).not.toMatch(/data-site-footer|Want something like this|<footer|createElement\(['"]footer/);
    }
  });

  it('body is not a row flexbox, in the source stylesheet and in the built page', () => {
    const rules = [...`${builtCss}\n${builtHtml}\n${fs.readFileSync('src/styles.css', 'utf8')}`.matchAll(/(?:^|[}\s,])body\s*\{([^}]*)\}/g)].map((m) => m[1]);
    expect(rules.length).toBeGreaterThan(0);
    for (const r of rules) {
      if (/display\s*:\s*(inline-)?flex/.test(r)) expect(r).toMatch(/flex-direction\s*:\s*column/);
    }
  });
});

describe('AC-17: deploy/target.yml, .env.example, the model-call files and the shared lists', () => {
  it('has provider netlify, supabase: true, the custom domain, the site name and the public client values, and no other secret', () => {
    expect(target).toMatchObject({ provider: 'netlify', projectName: 'brick-by-constraint', directory: 'brick-by-constraint', build: 'npm ci && npm run build', publish: 'dist', supabase: true });
    expect(target.netlify).toMatchObject({ customDomain: 'brick-by-constraint.pisan.me', siteName: 'brick-by-constraint', accountSlug: 'yusuf-pisan', functionsDir: '' });
    expect(target.env).toEqual({ VITE_SUPABASE_URL: supabaseJson.url, VITE_SUPABASE_ANON_KEY: supabaseJson.anonKey });
    expect(target.envPassthrough).toEqual([]);
    expect(target.footer).toBeUndefined();
    expect(fs.readFileSync('deploy/target.yml', 'utf8')).not.toMatch(/service_role|SERVICE_ROLE|sk-ant|RESEND/);
  });

  it('.env.example exists and lists every build value', () => {
    const names = fs.readFileSync('.env.example', 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => l.split('=')[0]);
    expect(names.sort()).toEqual(Object.keys(target.env).sort());
  });

  it("the template's model-call files and the @anthropic-ai/sdk dependency are gone: the app calls no model", () => {
    expect(fs.existsSync('src/lib/llm.ts')).toBe(false);
    expect(fs.existsSync('test/llm.test.ts')).toBe(false);
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8')) as { dependencies: Record<string, string>; devDependencies: Record<string, string> };
    expect(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter((d) => d.startsWith('@anthropic-ai'))).toEqual([]);
    expect(fs.readFileSync('package-lock.json', 'utf8')).not.toContain('@anthropic-ai/sdk');
    for (const f of Object.values(files)) expect(f).not.toMatch(/api\.anthropic\.com|anthropic-version/);
  });

  it('keeps the lockfile beside package.json for `npm ci`', () => {
    expect(fs.existsSync('package-lock.json')).toBe(true);
  });

  it.skipIf(!MONOREPO)('the commit scope brick-by-constraint is in claude-built-apps CLAUDE.md', () => {
    expect(fs.readFileSync('../CLAUDE.md', 'utf8')).toContain('`brick-by-constraint`');
  });

  it.skipIf(!MONOREPO)('`npm run app-hosts` has been run: the app is on the sign-in allow-list', () => {
    expect(fs.readFileSync('../platform/src/signin/app-hosts.ts', 'utf8')).toContain("'brick-by-constraint',");
  });

  it.skipIf(!MONOREPO)("the app's own CI job runs lint, typecheck, coverage (with the Postgres tests), build and the walkthrough", () => {
    const ci = parse(fs.readFileSync('../.github/workflows/ci.yml', 'utf8')) as { jobs: Record<string, { defaults: { run: { 'working-directory': string } }; steps: { run?: string }[] }> };
    const job = ci.jobs['brick-by-constraint'];
    expect(job.defaults.run['working-directory']).toBe('brick-by-constraint');
    const runs = job.steps.map((s) => s.run).filter(Boolean);
    // From M4: the growth guards outside coverage (AC-51, S3-3), and Firefox and WebKit for AC-47's projects.
    expect(runs).toEqual(['npm ci', 'npm run lint', 'npm run typecheck', 'npm run coverage', 'npm run perf', 'npm run build', 'npx playwright install --with-deps chromium firefox webkit', 'npm run e2e']);
    // The Postgres tests run inside `npm run coverage`: vitest takes every test/*.test.ts.
    expect(fs.existsSync('test/schema.test.ts')).toBe(true);
  });
});
