/**
 * The files around the app: AC-10's page title, favicon and `body` rule (S3-6), and AC-13's checks of the package
 * and of the shared files its first deploy changes (the CI job, target.yml, the app-hosts list, CLAUDE.md's scope).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(p, 'utf8');
// The platform, the shared CI workflow and CLAUDE.md sit beside this folder in the monorepo; a lone copy of the folder
// (its mirror, or AC-45's `git archive`) skips what reads them.
const MONOREPO = existsSync('../platform/supabase.json') && existsSync('../CLAUDE.md');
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

  it.skipIf(!MONOREPO)('has the HintWise favicon: the tag of platform/brand/favicon-link.html, percent-encoded, with no bare #', () => {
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

  it('has the top bar with the app\'s name, the links ("How it works" from milestone 6), the switch and then the sign-in slot (AC-32), the question\'s region, the page in <main id="app">, and "My data" after it', () => {
    const body = html.slice(html.indexOf('<body>'), html.indexOf('</body>'));
    expect(body).toMatch(
      /<header class="top-bar">\s*<a class="app-name" href="#\/">Nobody Said That<\/a>\s*<nav class="top-links" aria-label="Main"><a href="#\/cases">Cases<\/a> <a href="#\/make">Make your own<\/a> <a href="#\/how">How it works<\/a><\/nav>\s*<hw-theme-toggle><\/hw-theme-toggle>\s*<div id="signin" class="signin-slot" role="region" aria-label="Account"><\/div>\s*<\/header>\s*<div id="account-note" class="account-note" aria-live="polite"><\/div>\s*<main id="app"><\/main>\s*<nav class="app-foot" aria-label="More"><a href="#\/data">My data<\/a><\/nav>/,
    );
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

  it.skipIf(!MONOREPO)('deploy/target.yml: Netlify, supabase: true, customDomain nobody-said-that.pisan.me, no functions', () => {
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

  it.skipIf(!MONOREPO)('the generated app-hosts list has the app (`npm run app-hosts` was run; the platform job checks it is current)', () => {
    expect(read('../platform/src/signin/app-hosts.ts')).toMatch(/^ {2}'nobody-said-that',$/m);
  });

  it.skipIf(!MONOREPO)('the shared CI workflow has the job: lint, typecheck, coverage (with the Postgres tests), build and the walkthrough', () => {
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

  it.skipIf(!MONOREPO)("claude-built-apps CLAUDE.md lists the commit scope", () => {
    expect(read('../CLAUDE.md')).toMatch(/`nobody-said-that`/);
  });
});

describe("R1.1-1 the README's sentences about visits match what the deploy's analytics sends and keeps", () => {
  const readme = read('README.md').replace(/\s+/g, ' ');
  const events = MONOREPO ? read('../platform/src/analytics/hw-events.js') : '';
  const table = MONOREPO ? read('../platform/supabase/shared/0014_app_events.sql') : '';

  it.skipIf(!MONOREPO)('hw-events.js sends these four kinds of event, and the README names what each carries', () => {
    // The script's own list ("Sends, ..."): a fifth kind would fail here until the README names it.
    const header = events.slice(0, events.indexOf('*/'));
    expect([...header.matchAll(/^ \* {3}([a-z]+) {2,}/gm)].map((m) => m[1])).toEqual(['pageview', 'engaged', 'outbound', 'error']);
    expect(header).toMatch(/referring site's host on the first one/);
    expect(readme).toContain("the page's address without the part after the #"); // pageview: the path only
    expect(readme).toContain('the site you came from'); // pageview: the referring host
    expect(readme).toContain('how long the page was in view'); // engaged
    expect(readme).toContain('the site of any link you follow out of the page'); // outbound
    expect(readme).toContain('the first few error messages if the page breaks'); // error
    // AC-39: the app's own events go through one file, src/ui/track.ts, and the README says what they carry.
    expect(files('src').filter((f) => !f.includes('hw-theme') && /hintwise\??\.track/.test(read(f)))).toEqual([path.join('src', 'ui', 'track.ts')]);
    expect(readme).toContain('The game also counts when a case is opened, retrained, solved (and whether with the fewest lines), sent to a friend, and when a link to a notebook of your own is made or opened: each of these carries only the case\'s number, or "own" for a notebook of your own.');
  });

  it.skipIf(!MONOREPO)('the path is sent without the hash, and nothing is sent when the browser asks not to be tracked', () => {
    expect(events).toMatch(/canon\(location\.pathname\)/);
    expect(events).not.toMatch(/location\.hash/);
    expect(events).toMatch(/globalPrivacyControl === true \|\| nav\.doNotTrack === '1'/);
    expect(readme).toContain('Nothing is counted when your browser asks sites not to track you.');
  });

  it.skipIf(!MONOREPO)('what is stored: the device kind and no network address or browser string', () => {
    const create = table.slice(table.indexOf('create table if not exists platform.app_events ('));
    const columns = [...create.slice(0, create.indexOf(');')).matchAll(/^ {2}([a-z_]+) /gm)].map((m) => m[1]);
    expect(columns).toEqual(['id', 'at', 'app', 'name', 'path', 'visitor', 'referrer', 'device', 'value', 'props']);
    expect(readme).toContain('the kind of device (phone, tablet or computer)');
    expect(readme).toContain('Your network address and browser are read to tell that day\'s visits apart, and neither is stored.');
    // The old sentence, which the analytics did not bear out (R1.1-1), is gone.
    expect(readme).not.toMatch(/address only|nothing is sent anywhere|no tracking/i);
  });
});

describe('R5.1-2 the README names everything the browser keeps for this site', () => {
  const readme = read('README.md').replace(/\s+/g, ' ');
  // Each storage key the app or its sign-in template writes, and the README's words for it.
  const said: Record<string, string> = {
    "'hw-theme'": 'your choice of light or dark mode',
    PROGRESS_KEY: 'the cases you solved while signed out',
    DRAFT_KEY: '**Make your own** keeps what you write in this tab',
    BROWSER_ID_KEY: 'a random id for this browser, which the sign-in service uses against abuse and which stays until you clear this site\'s data',
    CODE_ASKED_KEY: 'when you last asked, until you sign in',
    // sessionStorage: a duplicated tab, or one the browser reopens, keeps it (R5.2-1, as R4.1-3 for the notebook).
    TAB_PERSON_KEY: 'in this tab, which account signed in here, until you press **Sign out** or close the tab (a tab your browser reopens, or a copy of it, keeps it)',
    RETURN_KEY: 'the page you were on while Google signs you in, until you are back',
  };

  it('each storage key in the source has its sentence', () => {
    const keys = files('src')
      .filter((f) => /\.(ts|js)$/.test(f))
      .flatMap((f) => [...read(f).matchAll(/export const (\w+_KEY) = '/g)].map((m) => m[1]))
      .filter((k) => k !== 'TURNSTILE_SITE_KEY');
    expect(new Set(keys)).toEqual(new Set(Object.keys(said).filter((k) => !k.startsWith("'"))));
    expect(read('src/lib/hw-theme.js')).toContain("var KEY = 'hw-theme';");
    for (const [key, words] of Object.entries(said)) expect(readme, key).toContain(words);
  });

  it('the sign-in, the records waiting with an id, and a No; and that "Yes" moves the cases out of the browser', () => {
    // supabase-js's session (`sb-<ref>-auth-token`): auth-js `_saveSession` stores the whole session, `user` object
    // included (its id, its email, and Google's profile in `user_metadata` and `identities`), as no `userStorage` is set
    // (R5.2-1); its PKCE keys (`sb-<ref>-auth-token-flow-<id>-code-verifier`, `-flows-code-verifier`, `-code-verifier`)
    // go when an exchange finds its flow id, else they stay (the Manager saw two after a stand-in Google sign-in), and
    // all of them at `signOut`. Then the key's `pending.user` and `declined`
    // (src/core/progress.ts).
    expect(readme).toContain('the sign-in itself, as the sign-in service sends it: the keys that keep you signed in, and your account as the service holds it, with its id, your email address and, if you used Google, what Google gave it about you, such as your name and the address of your Google picture; it stays until you press **Sign out**');
    expect(readme).toContain("for each Google sign-in you start, a random one-time key, which may stay until you press **Sign out** or clear this site's data");
    expect(readme).not.toContain('in this tab only');
    expect(readme).not.toContain('your name if you used Google');
    expect(readme).toContain("while a case you agreed to add waits to be saved, that case with your account's id");
    expect(readme).toContain("if you answer \"No\", which cases you were asked about, under a code made from your account's id that does not show the id");
    expect(readme).toContain('answer "Yes" to adding them to your account, which moves them there');
    expect(readme).not.toMatch(/Your browser remembers two things/);
  });
});
