/**
 * The files the platform asks for: AC-31 (the theme switch), AC-32 (the built page), AC-33 (the host list), AC-34 (the
 * fonts) and AC-38 (the deploy files, the CI job, the commit scope, the sign-in host list, nothing of the template's
 * model client, no secret).
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { beforeAll, describe, expect, it } from 'vitest';
import { build } from 'vite';
import { allowedHost, APP_ORIGIN, HOSTS } from '../src/core/hosts';
import { FONTS } from '../src/ui/about';

const read = (f: string) => fs.readFileSync(f, 'utf8');
const sha = (f: string) => createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const ROOT = path.resolve('..');
const inMonorepo = fs.existsSync(path.join(ROOT, 'platform', 'app-hosts.mjs'));
const THEME_INIT = `<script>(function(){var t;try{t=localStorage.getItem('hw-theme')}catch{}if(t!=='light'&&t!=='dark')t=window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.setAttribute('data-theme',t)})();</script>`;

let dist = '';
beforeAll(async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'line-break-dist-'));
  await build({ logLevel: 'silent', build: { outDir: out, emptyOutDir: true, sourcemap: false } });
  dist = read(path.join(out, 'index.html'));
}, 60_000);

describe('AC-31: the theme switch', () => {
  it('is the platform’s hw-theme.js, unchanged', () => {
    expect(sha('src/lib/hw-theme.js')).toBe('8e78682bb6c0f0a30c20687122363ec3a5bf020df14faaa5235a99d065d71d9c');
    if (inMonorepo) expect(sha('src/lib/hw-theme.js')).toBe(sha(path.join(ROOT, 'platform/src/theme/hw-theme.js')));
  });

  it('applies the stored choice before the first paint: the head snippet comes first, before any stylesheet', () => {
    const html = read('index.html');
    const head = html.slice(html.indexOf('<head>') + 6, html.indexOf('</head>'));
    expect(head.trim().replace(/^<!--[^>]*-->\s*/, '').startsWith(THEME_INIT)).toBe(true);
    expect(dist.indexOf(THEME_INIT)).toBeGreaterThan(0);
    expect(dist.indexOf(THEME_INIT)).toBeLessThan(dist.indexOf('<link rel="stylesheet"'));
  });

  it('is in the header, defined before the app draws, 44 px, hidden in print, with both dark blocks', () => {
    expect(read('index.html')).toMatch(/<header class="top-bar">.*<hw-theme-toggle><\/hw-theme-toggle><div id="signin" role="region" aria-label="Account"><\/div><\/header>/);
    const main = read('src/main.ts');
    expect(main.indexOf("import './lib/hw-theme.js'")).toBeLessThan(main.indexOf("import './styles.css'"));
    const css = read('src/styles.css');
    expect(css).toContain("hw-theme-toggle:not([hidden]) { display: inline-flex; flex: none; width: 44px; height: 44px; }");
    expect(css).toMatch(/@media print \{ hw-theme-toggle \{ display: none !important; \} \}/);
    const blocks = [...css.matchAll(/@media screen(?: and \(prefers-color-scheme: dark\))? \{\s*:root(?:\[data-theme='dark'\]|:not\(\[data-theme='light'\]\)) \{([^}]*)\}/g)].map((m) => m[1]);
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toBe(blocks[1]);
  });
});

describe('AC-32: the built page', () => {
  it('has no footer of its own, a column body, #app with min-height 100vh and the first screen written statically', () => {
    for (const text of [dist, ...fs.readdirSync('src', { recursive: true }).filter((f) => String(f).endsWith('.ts') || String(f).endsWith('.css')).map((f) => read(path.join('src', String(f))))]) {
      expect(text).not.toContain('data-site-footer');
      expect(text).not.toContain('Want something like this');
    }
    expect(dist).not.toMatch(/body\s*\{[^}]*display:\s*(inline-)?flex(?![^}]*flex-direction:\s*column)/);
    expect(read('src/styles.css')).not.toMatch(/body\s*\{[^}]*display:\s*flex/);
    expect(dist).toMatch(/#app \{ min-height: 100vh; display: flex; flex-direction: column;/);
    expect(dist).toContain('<h1 id="home-title" tabindex="-1">Line Break</h1>');
    expect(dist).toContain('Play level 1</a>');
  });

  it('has a favicon and the title "Line Break"', () => {
    expect(dist).toMatch(/<link rel="icon" href="data:image\/svg\+xml,[^"#\s]+"/);
    expect(dist).toContain('<title>Line Break</title>');
  });
});

describe('AC-33: the hosts of section 6', () => {
  it('pins the list', () => {
    expect(HOSTS.map((h) => h.origin)).toEqual([APP_ORIGIN, 'https://auth.hintwise.org', 'https://challenges.cloudflare.com', 'https://*.challenges.cloudflare.com']);
    expect(APP_ORIGIN).toBe('https://line-break.hintwise.org');
  });

  it('allows those hosts and nothing else', () => {
    for (const u of ['https://line-break.hintwise.org/fonts/x.woff2', 'https://auth.hintwise.org/rest/v1/', 'https://challenges.cloudflare.com/turnstile', 'https://brunhild.challenges.cloudflare.com/x'])
      expect(allowedHost(u)).toBe(true);
    for (const u of ['http://line-break.hintwise.org/', 'https://fonts.googleapis.com/css', 'https://evilchallenges.cloudflare.com/', 'https://x.hintwise.org/', 'not a url', 'https://line-break.hintwise.org.evil.com/'])
      expect(allowedHost(u)).toBe(false);
  });
});

describe('AC-34: the fonts', () => {
  const PINNED: Record<string, string> = {
    'IBMPlexMono-Regular-Latin1.woff2': '10d3c7fa7eaf48e78db24f317b64f008a75e00f63a68bb3c2afc6ef51e58674f',
    'IBMPlexMono-SemiBold-Latin1.woff2': '1ce95cff1c5056cb0fed049c2912823293b158b816e193a6f937f2d92b1e0f39',
    // fonts/split/woff2 of @ibm/plex-serif 2.0.0 (D-48); scripts/levels/world2.json pins the same digest for the compiler
    'IBMPlexSerif-Regular-Latin1.woff2': '324a502545695a3e8dd9e9d9273ec56e3aa2a729689807756b9439e2c7a48071',
  };

  it('serves only release files of an OFL-1.1 font, byte for byte, with its licence', () => {
    const served = fs.readdirSync('public/fonts').sort();
    expect(served).toEqual(Object.keys(PINNED).sort());
    for (const f of served) expect([f, sha(path.join('public/fonts', f))]).toEqual([f, PINNED[f]]);
    expect(FONTS.flatMap((f) => [...f.files]).sort()).toEqual(served);
    const licence = read('public/licences/IBM-Plex-Mono-OFL.txt');
    expect(sha('public/licences/IBM-Plex-Mono-OFL.txt')).toBe('7e6b2818edbd8f6a01ae80641cc8f16a51080d08fb4e532be3a0b6f74adb07da'); // LICENSE.txt of @ibm/plex-mono 1.1.0
    expect(licence).toContain('This Font Software is licensed under the SIL Open Font License, Version 1.1.');
    expect(fs.existsSync(path.join('public', FONTS[0].licenceFile))).toBe(true);
    const serif = read('public/licences/IBM-Plex-Serif-OFL.txt');
    expect(sha('public/licences/IBM-Plex-Serif-OFL.txt')).toBe('7e6b2818edbd8f6a01ae80641cc8f16a51080d08fb4e532be3a0b6f74adb07da'); // LICENSE.txt of @ibm/plex-serif 2.0.0
    expect(serif).toContain('This Font Software is licensed under the SIL Open Font License, Version 1.1.');
    expect(serif).toContain('Reserved Font Name "Plex"');
    for (const f of FONTS) expect(fs.existsSync(path.join('public', f.licenceFile))).toBe(true);
    const compiled = JSON.parse(read('src/levels/compiled/world2.json')) as { font: { file: string; sha256: string } };
    expect(compiled.font).toMatchObject({ file: 'public/fonts/IBMPlexSerif-Regular-Latin1.woff2', sha256: PINNED['IBMPlexSerif-Regular-Latin1.woff2'] });
  });

  it('loads no font or script from another host', () => {
    const css = read('src/styles.css');
    for (const m of css.matchAll(/url\(([^)]*)\)/g)) expect(m[1]).toMatch(/^'\/fonts\//);
    expect(dist).not.toMatch(/<(script|link)[^>]+(src|href)="https?:/);
  });
});

describe('AC-38: the deploy files and the shared lists', () => {
  it('has deploy/target.yml with provider netlify, supabase, the custom domain, the functions folder and only public env', () => {
    const t = read('deploy/target.yml');
    expect(t).toMatch(/^provider: netlify$/m);
    expect(t).toMatch(/^supabase: true$/m);
    expect(t).toMatch(/^ {2}customDomain: line-break\.pisan\.me$/m);
    expect(t).toMatch(/^ {2}functionsDir: netlify\/functions$/m);
    expect(t).toMatch(/^ {2}siteName: line-break$/m);
    const env = t.slice(t.indexOf('\nenv:'), t.indexOf('\nenvPassthrough:')).trim().split('\n').slice(1).map((l) => l.trim().split(': ')[0]);
    expect(env).toEqual(['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY']);
    expect(t).toMatch(/^envPassthrough: \[\]$/m);
    const anon = /VITE_SUPABASE_ANON_KEY: (\S+)/.exec(t)?.[1] ?? '';
    const payload = JSON.parse(Buffer.from(anon.split('.')[1], 'base64url').toString());
    expect(payload.role).toBe('anon');
    if (inMonorepo) expect(anon).toBe(JSON.parse(read(path.join(ROOT, 'platform/supabase.json'))).anonKey);
  });

  it('has the function, .env.example and the migration, and nothing of the template’s model client', () => {
    for (const f of ['netlify/functions/api.ts', '.env.example', 'supabase/migrations/0001_init.sql']) expect([f, fs.existsSync(f)]).toEqual([f, true]);
    expect(fs.readdirSync('supabase/migrations')).toEqual(['0001_init.sql']);
    expect(fs.existsSync('src/lib/llm.ts')).toBe(false);
    expect(fs.existsSync('test/llm.test.ts')).toBe(false);
    const pkg = JSON.parse(read('package.json'));
    expect({ ...pkg.dependencies, ...pkg.devDependencies }).not.toHaveProperty('@anthropic-ai/sdk');
  });

  it('holds no service-role key and no model key in any file', () => {
    const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '.'], { encoding: 'utf8' }).split('\n').filter((f) => f && fs.existsSync(f) && !/\.(woff2|png)$/.test(f));
    expect(files.length).toBeGreaterThan(20);
    for (const f of files) {
      const text = read(f);
      expect([f, /sk-ant-[a-z0-9-]{10,}/i.test(text)]).toEqual([f, false]);
      expect([f, new RegExp(['SUPABASE', 'SERVICE', 'ROLE'].join('_') + '|' + ['service', 'role', 'key'].join('_'), 'i').test(text)]).toEqual([f, false]);
      for (const jwt of text.match(/eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/g) ?? []) {
        expect([f, JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).role]).toEqual([f, 'anon']);
      }
    }
  });

  it.skipIf(!inMonorepo)('has the app’s CI job, its commit scope, and a current sign-in host list', () => {
    const ci = read(path.join(ROOT, '.github/workflows/ci.yml'));
    const job = ci.slice(ci.indexOf('\n  line-break:\n'), ci.indexOf('\n  platform:\n'));
    for (const step of ['working-directory: line-break', 'npm run lint', 'npm run typecheck', 'npm run coverage', 'npm run build', 'npm run e2e']) expect(job).toContain(step);
    expect(read(path.join(ROOT, 'CLAUDE.md'))).toContain('`line-break`');
    execFileSync('node', ['app-hosts.mjs', '--check'], { cwd: path.join(ROOT, 'platform'), encoding: 'utf8' });
    expect(read(path.join(ROOT, 'platform/src/signin/app-hosts.ts'))).toContain("'line-break'");
  });
});
