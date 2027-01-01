/**
 * Milestone 6's files: the README for a player or a teacher (AC-44, R1.T-1, CR-13), the Google button's Light and Dark
 * values in the stylesheet (AC-42), and the finish files in the package (AC-45). The finish files outside the package
 * (mirrors.txt, the catalog row, the root README and PROJECTS.md) are read only in the monorepo.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DELETE_ACCOUNT_WORKS } from '../src/release';

const read = (p: string) => readFileSync(p, 'utf8');
const MONOREPO = existsSync('../platform/supabase.json') && existsSync('../.github/mirrors.txt');

describe('AC-44 the README, for a player or a teacher', () => {
  const md = read('README.md');
  const flat = md.replace(/\s+/g, ' ');
  const headings = [...md.matchAll(/^#{1,6} (.+)$/gm)].map((m) => m[1]);

  it('says what it is, how to play in three steps, make your own, what is stored and where, deleting an account, and one honest limit', () => {
    expect(headings).toEqual([
      'Nobody Said That',
      'What it is',
      'How to play',
      'Make your own',
      'For teachers',
      'How the AI works',
      'What is stored, and where',
      'If you sign in',
      'Download or delete',
      'Visits',
      'One honest limit',
    ]);
    const play = md.slice(md.indexOf('## How to play'), md.indexOf('## Make your own'));
    expect([...play.matchAll(/^(\d)\. /gm)].map((m) => m[1])).toEqual(['1', '2', '3']);
    expect(flat).toContain('The AI is a word counter, not a chatbot.');
    expect(flat).toContain('https://nobody-said-that.hintwise.org');
  });

  it('has no heading about npm, Vite or database tables', () => {
    for (const h of headings) expect(h).not.toMatch(/npm|vite|database|table|schema|develop|install|build|test/i);
  });

  it('R1.T-1: says how a person\'s record goes: with the account', () => {
    expect(flat).toContain('Deleting your progress keeps the record of when you first and last used this app; that record and your solved cases go when you delete your account.');
  });

  it('R6.1-5: does not promise the sign-in goes with the account: the platform keeps it when another app on the service uses it (data-deleted), and says so', () => {
    expect(flat).toContain('Your sign-in goes with them, unless another app on the same sign-in service still uses it or its removal fails: the page then says so, and how to have it removed.');
    expect(flat).not.toMatch(/your sign-in and your solved cases all go/);
    expect(flat).toContain('"Delete my account", on **My data** and in your account\'s panel, deletes your HintWise account and what HintWise apps keep for it, this one included. It does not reach UpvoteMe, PasteMD, YPai, Chess TD or MeetMe: delete what you made there first.');
    expect(flat).not.toMatch(/does not work here yet|Until that service is set up/);
    // RD.1-1: the README promises the control, so the switch that shows it cannot go back to false on its own.
    expect(DELETE_ACCOUNT_WORKS).toBe(true);
  });

  it('CR-13: agrees with P-1 and P-7 on what "Clear progress on this device" clears', () => {
    expect(flat).toContain('"Clear progress on this device" clears the cases this browser holds; it leaves the rest of this list, your theme and the notebook in the tab.');
  });

  it('its picture is in the package', () => {
    const img = /!\[[^\]]+\]\(([^)]+)\)/.exec(md);
    expect(img).not.toBeNull();
    expect(existsSync(img![1])).toBe(true);
  });
});

describe('AC-42 the sign-in buttons take Google\'s Light values on a light page and its Dark values on a dark one', () => {
  const css = read('src/styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const tokens = (block: string) => Object.fromEntries([...block.matchAll(/(--g-[a-z]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim().toLowerCase()]));
  const light = tokens(css.match(/:root\s*\{([^}]*)\}/)![1]);
  const dark = tokens(css.match(/:root\[data-theme="dark"\]\s*\{([^}]*)\}/)![1]);

  it('fill, stroke and text from Google\'s guidelines, in each theme', () => {
    expect([light['--g-fill'], light['--g-stroke'], light['--g-text']]).toEqual(['#ffffff', '#747775', '#1f1f1f']);
    expect([dark['--g-fill'], dark['--g-stroke'], dark['--g-text']]).toEqual(['#131314', '#8e918f', '#e3e3e3']);
  });

  it('the buttons use them, and the square behind the G takes the fill; nothing else of the G is styled', () => {
    expect(css).toMatch(/\.hw-signin-button \{\s*background: var\(--g-fill\);\s*border-color: var\(--g-stroke\);\s*color: var\(--g-text\);\s*\}/);
    expect(css).toMatch(/\.hw-signin-google-logo svg > path:first-of-type \{\s*fill: var\(--g-fill\);\s*\}/);
    expect(css.match(/hw-signin-google-logo[^{]*\{/g)).toEqual(['hw-signin-google-logo svg > path:first-of-type {']);
    // The asset's first path is the white square, the G's colours come after it.
    const svg = read('src/lib/google-g-light.svg');
    expect(svg.match(/<path [^>]*>/)![0]).toMatch(/fill="white"/);
  });
});

describe('AC-45 the finish files', () => {
  it('the package has its LICENSE (the root one) and the mirror\'s CI workflow', () => {
    expect(read('LICENSE')).toMatch(/MIT License/);
    if (MONOREPO) expect(read('LICENSE')).toBe(read('../LICENSE'));
    const ci = read('.github/workflows/ci.yml');
    expect([...ci.matchAll(/- run: (.+)/g)].map((m) => m[1].trim())).toEqual(['npm ci', 'npm run lint', 'npm run typecheck', 'npm run coverage', 'npm run build']);
  });

  it.skipIf(!MONOREPO)('mirrors.txt, the catalog row, the root README\'s row and PROJECTS.md\'s section', () => {
    expect(read('../.github/mirrors.txt').split('\n')).toContain('nobody-said-that nobody-said-that');
    const row = read('../scripts/pisan-labs-repos.csv')
      .split('\n')
      .find((l) => l.startsWith('nobody-said-that,'));
    expect(row).toBeDefined();
    expect(row).toMatch(/^nobody-said-that,nobody-said-that,https:\/\/nobody-said-that\.hintwise\.org,"[^"]+ Built with Claude Code\.",.*\bclaude-code\b/);
    expect(read('../README.md')).toMatch(/\| \[Nobody Said That\]\(https:\/\/nobody-said-that\.hintwise\.org\/?\)/);
    const projects = read('../PROJECTS.md');
    expect(projects).toMatch(/^### \[`nobody-said-that\/`\]\(\.\/nobody-said-that\)$/m);
    // No test counts, coverage or build time in the write-up.
    const section = projects.slice(projects.indexOf('### [`nobody-said-that/`]'));
    expect(section.slice(0, section.indexOf('\n### ', 5) === -1 ? undefined : section.indexOf('\n### ', 5))).not.toMatch(/\d+ tests|coverage|\d+(\.\d+)? ?(s|ms|seconds) to build|build time/i);
  });
});

describe('R6.1-8 every dependency is used', () => {
  const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string>; dependencies: Record<string, string>; devDependencies: Record<string, string> };
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(`${dir}/${d.name}`) : /\.(ts|js|mjs)$/.test(d.name) ? [`${dir}/${d.name}`] : []));
  const code = [...files('src'), ...files('test'), ...files('e2e'), 'vite.config.ts', 'vitest.config.ts', 'playwright.config.ts', 'eslint.config.js'].map(read).join('\n');
  const scripts = Object.values(pkg.scripts).join(' ');
  /** Used without an import: a command in the scripts, a type package in tsconfig, a coverage provider in vitest's config. */
  const notImported: Record<string, () => boolean> = {
    typescript: () => /\btsc\b/.test(scripts),
    eslint: () => /\beslint\b/.test(scripts),
    vite: () => /\bvite\b/.test(scripts),
    '@types/node': () => /"types":\s*\[[^\]]*"node"/.test(read('tsconfig.json')),
    '@vitest/coverage-v8': () => /provider:\s*'v8'/.test(read('vitest.config.ts')),
  };
  const imported = (name: string) => {
    const q = name.replace(/[/.@-]/g, (c) => `\\${c}`);
    return new RegExp(`(from |import\\(|require\\(|resolve\\()['"]${q}(/[^'"]*)?['"]|@vitest-environment ${q}\\b`).test(code);
  };

  it('each dependency in package.json is imported or resolved by the package, or run by its scripts or configs', () => {
    const unused = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter((n) => !(notImported[n]?.() ?? imported(n)));
    expect(unused).toEqual([]);
  });

  it('the check sees an import and misses a name that only a lock file or a dependency brings', () => {
    expect(imported('@playwright/test')).toBe(true);
    expect(imported('puppeteer-core')).toBe(false);
  });
});

describe('R6.1-6 the merge of milestone 6 deploys', () => {
  it('deploy/target.yml, which the Deploy workflow watches, has a line for each milestone, the sixth included', () => {
    const yml = read('deploy/target.yml');
    expect(yml).toMatch(/^# Milestone 1 \(/m);
    expect(yml).toMatch(/^# Milestone 6 \(2026-12-28\): /m);
    expect(yml).toMatch(/^provider: netlify$/m);
  });
});
