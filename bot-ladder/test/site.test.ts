/**
 * AC-28: the built page and the deploy file. A scan of the built files for
 * literal hosts passes against a short allow-list with a reason for each; the
 * page adds no "built by" footer (the deploy does); `body` is not a row
 * flexbox; the commit scopes are in claude-built-apps CLAUDE.md. Also: the
 * deploy file has the values BUILD_ROUTINE Step 4 names, and the app is on the
 * sign-in allow-list `npm run app-hosts` writes. The recorded requests of a
 * real walkthrough are e2e/hosts.spec.ts.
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
  'auth.hintwise.org': 'SPEC section 6: Supabase Auth and the data API (the build value VITE_SUPABASE_URL, and the template sign-in code)',
  'challenges.cloudflare.com': 'SPEC section 6: the Turnstile script the sign-in panel loads when the platform asks for a check',
  '*.hintwise.org': 'the sign-in code checks that a returning link is for a hintwise.org app; no request goes to it',
  'github.com': 'supabase-js: documentation links inside its warning messages; never requested',
  localhost: "supabase-js: auth-js's default address for a local server, unused because the client is given auth.hintwise.org",
  'www.w3.org': 'XML namespace names (SVG, XHTML) in the sign-in icons; never requested',
  // Milestone 5.
  'backend-hub-wk2e.onrender.com': "SPEC section 6, Hosts: the hub, from M5, for the admin's \"Run round now\" and \"Authorize the runner\" only",
  'bot-ladder.hintwise.org': "the app's own address, written in the file for coding agents (AC-71); the page requests nothing from it but itself",
};

let out: string;
let files: Record<string, string>;
let builtHtml: string;
let builtCss: string;

beforeAll(async () => {
  out = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-ladder-site-'));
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
  const walk = (dir: string) => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, d.name);
      if (d.isDirectory()) walk(p);
      else if (/\.(html|js|css|json|svg|txt)$/.test(d.name)) files[path.relative(out, p)] = fs.readFileSync(p, 'utf8');
    }
  };
  walk(out);
  builtHtml = files['index.html'];
  builtCss = Object.entries(files)
    .filter(([f]) => f.endsWith('.css'))
    .map(([, t]) => t)
    .join('\n');
}, 120_000);

describe('AC-28: the built page', () => {
  it('writes only allowed hosts, each with its reason', () => {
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
    // The interpreter and the worker are the page's own files, served from its origin.
    expect(Object.keys(files).some((f) => /match\.worker-[\w-]+\.js$/.test(f))).toBe(true);
    expect(fs.readdirSync(path.join(out, 'assets')).some((f) => f.endsWith('.wasm'))).toBe(true);
    // The scan catches a host it is for.
    expect('fetch("https://cdn.example.net/x")'.match(/\b(?:https?|wss?):\/\/([a-z0-9*][a-z0-9.*-]*)/i)?.[1]).toBe('cdn.example.net');
  });

  it('loads no font, no stylesheet and no script from outside the page', () => {
    const refs = [...builtHtml.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
    for (const r of refs) expect(r, r).toMatch(/^(\.?\/|data:)/);
    expect(builtCss).not.toMatch(/@import|url\(\s*['"]?https?:/);
  });

  it('adds no "built by" footer of its own (the deploy injects it)', () => {
    expect(builtHtml).not.toMatch(/data-site-footer|site-footer|Want something like this/i);
    for (const f of fs.readdirSync('src', { recursive: true }) as string[]) {
      if (!/\.(ts|js|css|html)$/.test(f)) continue;
      expect(fs.readFileSync(path.join('src', f), 'utf8'), f).not.toMatch(/data-site-footer|Want something like this|<footer/);
    }
  });

  it('body is not a row flexbox', () => {
    const rules = [...`${builtCss}\n${builtHtml}`.matchAll(/(?:^|[}\s,])body\s*\{([^}]*)\}/g)].map((m) => m[1]);
    expect(rules.length).toBeGreaterThan(0);
    for (const r of rules) {
      if (/display\s*:\s*(inline-)?flex/.test(r)) expect(r).toMatch(/flex-direction\s*:\s*column/);
    }
  });

  it('carries the head snippet, the title and the first words in the HTML', () => {
    expect(builtHtml).toContain("localStorage.getItem('hw-theme')");
    expect(builtHtml).toContain('<title>Bot Ladder</title>');
    expect(builtHtml).toContain('Write a bot for a tiny real-time strategy game');
  });

  it.skipIf(!MONOREPO)('the commit scopes bot-ladder and bot-ladder-worker are in claude-built-apps CLAUDE.md', () => {
    const md = fs.readFileSync('../CLAUDE.md', 'utf8');
    expect(md).toContain('`bot-ladder`');
    expect(md).toContain('`bot-ladder-worker`');
  });
});

describe('deploy/target.yml and the sign-in allow-list', () => {
  it('has the custom domain, supabase: true and the public client values', () => {
    expect(target).toMatchObject({ provider: 'netlify', projectName: 'bot-ladder', directory: 'bot-ladder', build: 'npm ci && npm run build', publish: 'dist', supabase: true });
    expect(target.netlify).toMatchObject({ customDomain: 'bot-ladder.pisan.me', siteName: 'bot-ladder', accountSlug: 'yusuf-pisan', functionsDir: '' });
    expect(target.env).toEqual({ VITE_SUPABASE_URL: supabaseJson.url, VITE_SUPABASE_ANON_KEY: supabaseJson.anonKey });
    expect(target.envPassthrough).toEqual([]);
    expect(target.footer).toBeUndefined();
  });

  it('.env.example lists every build value', () => {
    const names = fs.readFileSync('.env.example', 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => l.split('=')[0]);
    expect(names.sort()).toEqual(Object.keys(target.env).sort());
  });

  it.skipIf(!MONOREPO)('`npm run app-hosts` has been run: the app is on the sign-in allow-list', () => {
    expect(fs.readFileSync('../platform/src/signin/app-hosts.ts', 'utf8')).toContain("'bot-ladder',");
  });

  it('keeps the lockfile beside package.json for `npm ci`', () => {
    expect(fs.existsSync('package-lock.json')).toBe(true);
  });
});
