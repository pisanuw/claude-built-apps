/**
 * The files around the app: AC-10's page title, favicon and `body` rule (S3-6), and AC-13's checks of the package
 * and of the shared files its first deploy changes (the CI job, target.yml, the app-hosts list, CLAUDE.md's scope).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(p, 'utf8');
const html = read('index.html');
const css = read('src/styles.css').replace(/\/\*[\s\S]*?\*\//g, '');

/** Every file under `dir`, skipping what npm and the tools write. */
function files(dir: string): string[] {
  const skip = new Set(['node_modules', 'dist', 'coverage', 'test-results', 'playwright-report']);
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (skip.has(e.name)) return [];
    const p = path.join(dir, e.name);
    return e.isDirectory() ? files(p) : [p];
  });
}

describe('AC-10 and S3-6 index.html', () => {
  it('has the title "Nobody Said That"', () => {
    expect(html.match(/<title>([^<]*)<\/title>/g)).toEqual(['<title>Nobody Said That</title>']);
  });

  it('has the HintWise favicon: the tag of platform/brand/favicon-link.html, percent-encoded, with no bare #', () => {
    const tag = read('../platform/brand/favicon-link.html').trim();
    expect(html).toContain(tag);
    const href = tag.match(/href="([^"]*)"/)![1];
    expect(href.startsWith('data:image/svg+xml,')).toBe(true);
    expect(href).not.toMatch(/[#<> ]/);
    expect(decodeURIComponent(href.slice('data:image/svg+xml,'.length))).toMatch(/^<svg[\s\S]*<\/svg>\s*$/);
  });

  it('keeps body a block, never a row flexbox, so the deploy\'s footer comes after the app', () => {
    const bodyRules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, sel]) => sel.split(',').some((s) => /(^|\s)body(\s|$|:)/.test(s.trim())));
    expect(bodyRules.length).toBeGreaterThan(0);
    for (const [, , body] of bodyRules) {
      const display = body.match(/display:\s*([^;]+)/)?.[1].trim();
      if (display && /flex/.test(display)) expect(body).toMatch(/flex-direction:\s*column/);
    }
    expect(html).not.toMatch(/<body[^>]*style=/);
    // The app adds no footer of its own.
    expect(html).not.toMatch(/data-site-footer|<footer/);
  });

  it('has the top bar with the app\'s name and the switch before the page, and the page in <main id="app">', () => {
    const body = html.slice(html.indexOf('<body>'), html.indexOf('</body>'));
    expect(body).toMatch(/<header class="top-bar">\s*<a class="app-name" href="#\/">Nobody Said That<\/a>\s*<hw-theme-toggle><\/hw-theme-toggle>\s*<\/header>\s*<main id="app"><\/main>/);
  });
});

describe('AC-13 the package and its first deploy', () => {
  it('has no llm.ts, no model SDK and no function folder; .env.example is present', () => {
    const all = files('.');
    expect(all.filter((f) => /(^|\/)llm\.ts$/.test(f))).toEqual([]);
    const pkg = JSON.parse(read('package.json')) as { dependencies?: object; devDependencies?: object };
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    expect(deps.filter((d) => /anthropic|openai|@google\/genai|mistral|cohere|ollama/i.test(d))).toEqual([]);
    const lock = read('package-lock.json');
    expect(lock).not.toMatch(/node_modules\/@anthropic-ai\//);
    expect(existsSync('netlify')).toBe(false);
    expect(existsSync('functions')).toBe(false);
    expect(all.filter((f) => /(^|\/)functions\//.test(f))).toEqual([]);
    expect(existsSync('.env.example')).toBe(true);
    expect(read('.env.example')).toMatch(/^VITE_SUPABASE_URL=$/m);
    // No code in src/ names a model service.
    for (const f of files('src')) expect(read(f), f).not.toMatch(/api\.anthropic\.com|llm-gateway/);
  });

  it('deploy/target.yml: Netlify, supabase: true, customDomain nobody-said-that.pisan.me, no functions', () => {
    const yml = read('deploy/target.yml');
    expect(yml).toMatch(/^provider: netlify$/m);
    expect(yml).toMatch(/^directory: nobody-said-that$/m);
    expect(yml).toMatch(/^supabase: true$/m);
    expect(yml).toMatch(/^ {2}siteName: nobody-said-that$/m);
    expect(yml).toMatch(/^ {2}customDomain: nobody-said-that\.pisan\.me$/m);
    expect(yml).toMatch(/^ {2}accountSlug: yusuf-pisan$/m);
    expect(yml).toMatch(/^ {2}functionsDir: ''$/m);
    expect(yml).not.toMatch(/^footer: false|^analytics: false|^sitemap: false/m);
    // The public client values are platform/supabase.json's; no service-role key.
    const pub = JSON.parse(read('../platform/supabase.json')) as { url: string; anonKey: string };
    expect(yml).toContain(`VITE_SUPABASE_URL: ${pub.url}`);
    expect(yml).toContain(`VITE_SUPABASE_ANON_KEY: ${pub.anonKey}`);
    expect(yml).not.toMatch(/service_role|SERVICE_ROLE/);
  });

  it('the generated app-hosts list has the app (`npm run app-hosts` was run; the platform job checks it is current)', () => {
    expect(read('../platform/src/signin/app-hosts.ts')).toMatch(/^ {2}'nobody-said-that',$/m);
  });

  it('the shared CI workflow has the job: lint, typecheck, coverage (with the Postgres tests), build and the walkthrough', () => {
    const ci = read('../.github/workflows/ci.yml');
    const start = ci.indexOf('\n  nobody-said-that:\n');
    expect(start).toBeGreaterThan(0);
    const rest = ci.slice(start + 1);
    const job = rest.slice(0, rest.search(/\n {2}[a-z0-9-]+:\n/) + 1 || undefined);
    expect(job).toMatch(/working-directory: nobody-said-that/);
    expect(job).toMatch(/cache-dependency-path: nobody-said-that\/package-lock\.json/);
    const steps = [...job.matchAll(/run: (.+)/g)].map((m) => m[1].trim());
    expect(steps).toEqual(['npm ci', 'npm run lint', 'npm run typecheck', 'npm run coverage', 'npm run build', 'npx playwright install --with-deps chromium', 'npm run e2e']);
    // The Postgres tests run inside `npm run coverage`.
    expect(read('vitest.config.ts')).toMatch(/include: \['test\/\*\*\/\*\.test\.ts'\]/);
    expect(existsSync('test/schema.test.ts')).toBe(true);
  });

  it('coverage is held at 85% or more', () => {
    expect(read('vitest.config.ts')).toMatch(/thresholds: \{ statements: 85, branches: 85, functions: 85, lines: 85 \}/);
  });

  it("claude-built-apps CLAUDE.md lists the commit scope", () => {
    expect(read('../CLAUDE.md')).toMatch(/`nobody-said-that`/);
  });
});
