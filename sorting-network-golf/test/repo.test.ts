// AC-16: the first-deploy files. Steps that read the rest of claude-built-apps (../) are
// skipped in the mirrored copy, where the app's folder stands alone.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');
const inRepo = existsSync('../CLAUDE.md') && existsSync('../.github/workflows/ci.yml');

describe('the deploy file', () => {
  const target = read('deploy/target.yml').replace(/#.*$/gm, '');

  it('builds a static Netlify site: no supabase, no functions, its own name and domain', () => {
    expect(target).toMatch(/^provider: netlify$/m);
    expect(target).toMatch(/^directory: sorting-network-golf$/m);
    expect(target).toMatch(/^build: npm ci && npm run build$/m);
    expect(target).toMatch(/^publish: dist$/m);
    expect(target).not.toMatch(/supabase/i);
    expect(target).toMatch(/^ {2}functionsDir: ''$/m);
    expect(target).toMatch(/^ {2}siteName: sorting-network-golf$/m);
    expect(target).toMatch(/^ {2}customDomain: sorting-network-golf\.pisan\.me$/m);
    expect(target).toMatch(/^ {2}accountSlug: yusuf-pisan$/m);
    // No footer, analytics or sitemap switch turned off: the deploy adds all three.
    expect(target).not.toMatch(/^(footer|analytics|sitemap):/m);
  });
});

describe('the package', () => {
  const pkg = JSON.parse(read('package.json'));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies, ...pkg.optionalDependencies };

  it('depends on neither the Supabase client nor the Anthropic SDK', () => {
    expect(Object.keys(deps)).not.toContain('@supabase/supabase-js');
    expect(Object.keys(deps)).not.toContain('@anthropic-ai/sdk');
    expect(pkg.name).toBe('sorting-network-golf');
  });

  it('has the scripts CI runs, and coverage thresholds of 85%', () => {
    for (const s of ['lint', 'typecheck', 'coverage', 'build', 'e2e']) expect(pkg.scripts[s], s).toBeTruthy();
    const vitest = read('vitest.config.ts');
    expect(vitest).toMatch(/thresholds: \{ statements: 85, branches: 85, functions: 85, lines: 85 \}/);
    // Playwright runs on a port of the app's own and never reuses another session's server.
    const pw = read('playwright.config.ts');
    expect(pw).toMatch(/reuseExistingServer: false/);
    expect(pw).not.toMatch(/4173/);
  });
});

describe('index.html', () => {
  const html = read('index.html');
  const css = read('src/styles.css').replace(/\/\*[\s\S]*?\*\//g, '');

  it('has a favicon, no "built by" footer, and no row-flex body', () => {
    expect(html).toMatch(/<link rel="icon" href="data:image\/svg\+xml,[^"#\s]+" \/>/);
    expect(html).not.toMatch(/data-site-footer|<site-footer|built by|Want something like this/i);
    expect(html).not.toMatch(/<body[^>]*style=/);
    const bodyRules = [...css.matchAll(/(?:^|[},])\s*body\s*\{([^}]*)\}/g)].map((m) => m[1]).join(';');
    expect(bodyRules).toBeTruthy();
    if (/display:\s*(?:inline-)?flex/.test(bodyRules)) expect(bodyRules).toMatch(/flex-direction:\s*column/);
  });

  it('loads nothing from another host', () => {
    // The canonical link (the link preview) names this app's own address and loads nothing; no other tag may hold one.
    const canonical = '<link rel="canonical" href="https://sorting-network-golf.hintwise.org/" />';
    expect(html.split(canonical)).toHaveLength(2);
    expect(html.replace(canonical, '')).not.toMatch(/(?:src|href)="(?:https?:)?\/\//);
  });
});

describe.skipIf(!inRepo)('the shared files of claude-built-apps', () => {
  it('CLAUDE.md lists the commit scope', () => {
    expect(read('../CLAUDE.md')).toMatch(/`sorting-network-golf`/);
  });

  it("ci.yml has the app's job: lint, typecheck, coverage, build, Chromium and the walkthrough", () => {
    const ci = read('../.github/workflows/ci.yml');
    const start = ci.indexOf('\n  sorting-network-golf:\n');
    expect(start).toBeGreaterThan(0);
    const rest = ci.slice(start + 1);
    const end = rest.slice(1).search(/\n {2}[a-z0-9-]+:\n/);
    const job = end === -1 ? rest : rest.slice(0, end + 1);
    expect(job).toMatch(/working-directory: sorting-network-golf\n/);
    expect(job).toMatch(/cache-dependency-path: sorting-network-golf\/package-lock\.json/);
    const runs = [...job.matchAll(/run: (.+)/g)].map((m) => m[1].trim());
    expect(runs).toEqual([
      'npm ci',
      'npm run lint',
      'npm run typecheck',
      'npm run coverage',
      'npm run build',
      'npx playwright install --with-deps chromium',
      'npm run e2e',
    ]);
  });

  it('the sign-in host list names the app (npm run app-hosts in platform/)', () => {
    expect(read('../platform/src/signin/app-hosts.ts')).toMatch(/'sorting-network-golf'/);
  });
});

// AC-40: the finish files. The licence and the mirror's CI travel with the app's folder; the rest are
// claude-built-apps' shared lists, read only in the monorepo.
describe('the finish files (AC-40)', () => {
  it('the app has the root licence, and the mirror\'s CI runs the gates and the walkthrough', () => {
    expect(existsSync('LICENSE')).toBe(true);
    expect(read('LICENSE')).toMatch(/^MIT License\n\nCopyright \(c\) 2026 Yusuf Pisan\n/);
    if (existsSync('../LICENSE')) expect(read('LICENSE')).toBe(read('../LICENSE'));
    const ci = read('.github/workflows/ci.yml');
    const runs = [...ci.matchAll(/- run: (.+)/g)].map((m) => m[1].trim());
    expect(runs).toEqual(['npm ci', 'npm run lint', 'npm run typecheck', 'npm run coverage', 'npm run build', 'npx playwright install --with-deps chromium', 'npm run e2e']);
  });

  it.skipIf(!inRepo)('.github/mirrors.txt lists it, and scripts/pisan-labs-repos.csv has its row', () => {
    expect(read('../.github/mirrors.txt').split('\n')).toContain('sorting-network-golf sorting-network-golf');
    const row = read('../scripts/pisan-labs-repos.csv')
      .split('\n')
      .find((l) => l.startsWith('sorting-network-golf,')) as string;
    expect(row).toMatch(/^sorting-network-golf,sorting-network-golf,https:\/\/sorting-network-golf\.hintwise\.org,"[^"]+ Built with Claude Code\.",/);
    expect(row.slice(row.lastIndexOf('",') + 2).split(' ')).toContain('claude-code');
  });

  it.skipIf(!inRepo)('the root README has its row in "Games and toys", and PROJECTS.md has its write-up once', () => {
    const readme = read('../README.md');
    const games = readme.slice(readme.indexOf('### Games and toys'), readme.indexOf('\n## ', readme.indexOf('### Games and toys')));
    expect(games).toContain('| [Sorting Network Golf](https://sorting-network-golf.hintwise.org/) ([code](./sorting-network-golf)) |');
    expect(readme.split('sorting-network-golf.hintwise.org').length - 1).toBe(1);
    const projects = read('../PROJECTS.md');
    const own = projects.split(/(?=\n### )/).filter((s) => s.startsWith('\n### [`sorting-network-golf/`]'));
    expect(own).toHaveLength(1);
    const section = own[0];
    expect(section).toMatch(/^\n### \[`sorting-network-golf\/`\]\(\.\/sorting-network-golf\)\n/);
    expect(section).toContain('The honest limitation:');
    expect(section).toMatch(/Live: \[sorting-network-golf\.hintwise\.org\]\(https:\/\/sorting-network-golf\.hintwise\.org\)\.\nSee its \[README\]\(\.\/sorting-network-golf\/README\.md\)\.\n$/);
  });
});
