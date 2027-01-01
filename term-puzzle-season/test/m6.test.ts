/**
 * Milestone 6 and 7 by reading files and drawing pages in jsdom: the README for the instructor and the privacy page
 * (AC-50), every screen's three states from src/core/messages.ts (AC-53), the scans of the built site, the source and
 * the README (AC-57: no lookalike words or star glyphs, only section 6's hosts, the template's Google button files), and
 * the finish files of the pull request (AC-58, AC-59). The privacy page drawn in jsdom is test/m6-privacy.test.ts; the
 * page-level checks are in e2e/m6*.spec.ts and e2e/walkthrough.spec.ts.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'vite';
import { parse } from 'yaml';
import { beforeAll, describe, expect, it } from 'vitest';
import { boardCsv, CSV_HEADER, parseCsv } from '../src/core/board';
import { ABOUT, CODE_MESSAGES, PRIVACY, SCREEN_STATES, TEXT } from '../src/core/messages';
import { parseRoute } from '../src/ui/app';
import { PRIVACY_MUST } from './privacy-must';

const MONOREPO = fs.existsSync('../platform/supabase.json') && fs.existsSync('../CLAUDE.md');
const readme = fs.readFileSync('README.md', 'utf8');


describe('AC-50: the README is written for an instructor, and the privacy page says what is kept', () => {
  it('has the five headings, in order, and no heading or sentence for a developer', () => {
    const headings = [...readme.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    const want = ['What it is', 'How to run a season in five steps', 'What is stored and where', 'Delete your data', 'One honest limit'];
    expect(want.every((h) => headings.includes(h))).toBe(true);
    expect(want.map((h) => headings.indexOf(h))).toEqual([...want.map((h) => headings.indexOf(h))].sort((a, b) => a - b));
    // Five numbered steps under their heading.
    const steps = readme.slice(readme.indexOf('## How to run a season in five steps'), readme.indexOf('### A puzzle of your own'));
    expect(steps.match(/^\d\. /gm)).toHaveLength(5);
    for (const dev of [/\bnpm\b/i, /\bvite\b/i, /command line/i, /\bterminal\b/i, /supabase/i, /\btables?\b/i, /app_term_puzzle_season/, /```(?:sh|bash)/, /\bnode\b/i]) expect(readme, String(dev)).not.toMatch(dev);
  });

  it('the honest limit: no stopping AI, so days not speed; the solvers are published, so per-player inputs stop sharing, not this', () => {
    const limit = readme.slice(readme.indexOf('## One honest limit')).replace(/\s+/g, ' ');
    expect(limit).toContain('The app cannot stop a player from asking an AI for help');
    expect(limit).toContain('That is why the board counts the days a player solves and their streaks, not speed');
    expect(limit).toContain('the library\'s solvers: they are published with the app\'s source, so a player who runs one on their own input gets their answer');
    expect(limit).toContain('Per-player inputs stop answers being shared between players, not this.');
  });

  it('review R6.1-4: the README and the privacy page say an unknown join code is kept until the next clean-up after 10 minutes, not "kept 10 minutes"', () => {
    const said = 'deleted at the next clean-up after it is 10 minutes old; the clean-up runs at least once a day, so it is kept at most about a day';
    expect(readme.replace(/\s+/g, ' ')).toContain(said);
    expect(PRIVACY.flatMap((p) => p.lines).join(' ')).toContain(said);
    for (const text of [readme.replace(/\s+/g, ' '), PRIVACY.flatMap((p) => p.lines).join(' ')]) expect(text).not.toMatch(/kept 10 minutes/);
  });

  it('top-tier recheck TR-tps-11 to 13: the page, the README and PROJECTS.md no longer say what the code does not do', () => {
    const page = PRIVACY.flatMap((p) => p.lines).join(' ');
    const flat = readme.replace(/\s+/g, ' ');
    // TR-tps-11: purge_expired deletes by group, after the latest close of any of its seasons, not per season.
    for (const text of [page, flat]) expect(text).toContain("the group's last puzzle closes, in any of its seasons");
    expect(page).not.toContain("the season's last puzzle closes that");
    if (MONOREPO) {
      const projects = fs.readFileSync('../PROJECTS.md', 'utf8').replace(/\s+/g, ' ');
      expect(projects).not.toContain("after the season's last puzzle closes");
      expect(projects).toContain("a number of days after the group's last puzzle closes in any of its seasons");
    }
    // TR-tps-12: the shared board is named; admins see no nicknames (admin_users and admin_groups return none).
    for (const text of [page, flat]) {
      expect(text).toContain('anyone with the link sees it without signing in');
      expect(text).not.toMatch(/organisers' emails and nicknames/);
      expect(text).toMatch(/do not see nicknames or answers/i);
    }
    // TR-tps-13: export_my_data has no input text for an own puzzle, and wrong answers as a count.
    expect(page).not.toContain('everything the app keeps for you');
    for (const text of [page, flat]) expect(text).toMatch(/own puzzle is not in it/);
    // The About page's short retention sentence, the same as TR-tps-11.
    const about = ABOUT.good.join(' ');
    expect(about).not.toContain('Player data is deleted after the season');
    expect(about).toContain("Player data is deleted by group: {days} days after the group's last puzzle closes, in any of its seasons");
    // Review r1. RPT.1: only puzzles added before the date move it. RPT.2: the setup page and README step 2 name the
    // group. RPT.3: the README does not count the export's gaps. Nit: the group's board shows days and streaks too.
    for (const text of [page, flat]) {
      expect(text).not.toContain('if the group runs another season after it');
      expect(text).toContain("if the organiser adds another season's puzzles before that date");
      // RPF1.1: the date is counted from the group's last puzzle, not from the added season's.
      expect(text).not.toContain('after the last of them closes');
      expect(text).toContain("after the group's last puzzle closes, counting the new ones");
    }
    expect(flat).not.toContain('how long player data is kept after the last puzzle closes');
    expect(flat).toContain("how long the group's player data is kept after its last puzzle closes, in any season");
    expect(flat).not.toContain('with two gaps');
    expect(CODE_MESSAGES.bad_retention).toContain("The group's player data");
    expect(page).toContain('Your group sees your nickname, days solved, streaks and stages solved on the board');
    expect(about).toContain('Their group sees their nickname, days solved, streaks and stages solved');
  });

  it('a sentence taken out of the privacy page is found missing (the check works); #/privacy is its route', () => {
    expect(parseRoute('#/privacy')).toEqual({ name: 'privacy' });
    const lines = PRIVACY.flatMap((p) => p.lines).join(' ');
    for (const s of PRIVACY_MUST) expect(lines.replace(s, '').includes(s), s).toBe(false);
  });
});

describe('AC-53: every screen has its empty, loading and error sentence in src/core/messages.ts', () => {
  const words = new Set<string>([...Object.values(TEXT), ...Object.values(CODE_MESSAGES)]);
  const screens = ['home', 'group', 'setup', 'season', 'puzzle', 'board', 'shared', 'admin'] as const;

  it('each of the eight screens that read data has three plain sentences from the file; the privacy page reads none (D-111)', () => {
    expect(Object.keys(SCREEN_STATES).sort()).toEqual([...screens, 'privacy', 'about'].sort());
    expect(SCREEN_STATES.privacy).toBeNull();
    // The About page reads nothing either (D-125).
    expect(SCREEN_STATES.about).toBeNull();
    for (const s of screens) {
      const st = SCREEN_STATES[s];
      for (const [k, v] of Object.entries(st)) {
        expect(words.has(v), `${s}.${k}`).toBe(true);
        expect(v, `${s}.${k}`).toMatch(/^[A-Z][^{}<>]*[.]$/);
        // Plain words: no code, no stack, no "error" jargon.
        expect(v, `${s}.${k}`).not.toMatch(/[a-z]+_[a-z]+|Error|undefined|null|\d{3}/);
      }
      expect(st.error, s).toMatch(/Try again\.$/);
      expect(st.loading, s).toMatch(/\.\.\.$/);
    }
  });

  it('the screens draw their sentences from the file: each loading and error sentence is used by the page code, never written there', () => {
    const ui = fs.readdirSync('src/ui').map((f) => fs.readFileSync(path.join('src/ui', f), 'utf8')).join('\n');
    for (const s of screens) {
      for (const v of [SCREEN_STATES[s].loading, SCREEN_STATES[s].error]) {
        const key = Object.entries(TEXT).find(([, t]) => t === v)?.[0];
        expect(key, v).toBeDefined();
        expect(ui, `${s}: TEXT.${key}`).toContain(`TEXT.${key}`);
        expect(ui, `${s}: the sentence written out`).not.toContain(`'${v}'`);
      }
    }
  });
});

/** Every host written in the built page's files, and why it may be there. */
const ALLOWED_HOSTS: Record<string, string> = {
  'auth.hintwise.org': 'SPEC section 6: Supabase Auth and the Data API (the build value VITE_SUPABASE_URL), and the preconnect to it',
  'challenges.cloudflare.com': 'SPEC section 6: the Turnstile script the sign-in panel loads when the platform asks for a check',
  'github.com': 'supabase-js: documentation links inside its warning messages; never requested',
  'supabase.com': 'supabase-js: documentation links inside its warning messages; never requested',
  localhost: "supabase-js: auth-js's default address for a local server, unused because the client is given auth.hintwise.org",
  'www.w3.org': 'XML namespace names (SVG and the XHTML of the Google G) in the sign-in icons and the theme switch; never requested',
};

describe('AC-57: the built site, the source and the README', () => {
  let files: Record<string, string>;

  beforeAll(async () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'term-puzzle-season-m6-'));
    const target = parse(fs.readFileSync('deploy/target.yml', 'utf8')) as { env: Record<string, string> };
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
        else files[`dist/${path.relative(out, p)}`] = fs.readFileSync(p, 'utf8');
      }
    };
    walk(out);
  }, 120_000);

  const sourceFiles = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? sourceFiles(path.join(dir, d.name)) : [path.join(dir, d.name)]));

  it('no file under dist/, src/ or README.md holds the whole words "advent" or "aoc", or a star glyph for a score', () => {
    const all: [string, string][] = [...Object.entries(files), ...sourceFiles('src').map((f) => [f, fs.readFileSync(f, 'utf8')] as [string, string]), ['README.md', readme]];
    expect(Object.keys(files).length).toBeGreaterThan(2);
    const found = all.filter(([, t]) => /\b(advent|aoc)\b/i.test(t) || /[\u2605\u2606\u2B50]/u.test(t)).map(([f]) => f);
    expect(found).toEqual([]);
    // The scan finds what it is for, in any case, and not inside a longer word.
    for (const bad of ['Advent of Code', 'an AoC clone', 'score: \u2605\u2605', 'ADVENT']) expect(/\b(advent|aoc)\b/i.test(bad) || /[\u2605\u2606\u2B50]/u.test(bad), bad).toBe(true);
    for (const fine of ['adventure', 'kaoc', 'inadvertent']) expect(/\b(advent|aoc)\b/i.test(fine), fine).toBe(false);
  });

  it('the built files write only the hosts of section 6, and the allow-list, each with its reason', () => {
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
    // No script, stylesheet or font from outside the page.
    const html = files['dist/index.html'];
    for (const r of [...html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="([^"]+)"/g)].map((m) => m[1])) expect(r, r).toMatch(/^(\.?\/|data:|https:\/\/auth\.hintwise\.org$)/);
    expect(html).toMatch(/<link rel="preconnect" href="https:\/\/auth\.hintwise\.org" crossorigin/);
  });

  it.skipIf(!MONOREPO)("the Google button's files are the template's, unchanged: the G, its text and its styles", () => {
    for (const f of ['google-g-light.svg', 'auth.ts', 'signin-styles.ts']) expect(fs.readFileSync(`src/lib/${f}`, 'utf8'), f).toBe(fs.readFileSync(`../platform/templates/app/src/lib/${f}`, 'utf8'));
  });

  it.skipIf(!MONOREPO)("src/lib/account.ts is the template's, byte for byte (the platform's words for what a deletion does not reach)", () => {
    expect(fs.readFileSync('src/lib/account.ts', 'utf8')).toBe(fs.readFileSync('../platform/templates/app/src/lib/account.ts', 'utf8'));
  });

  it('no sentence of the app or its README says a deletion reaches every HintWise app without naming the five it does not reach', () => {
    const texts = [...sourceFiles('src').filter((f) => /\.(ts|md|txt|json)$/.test(f)), 'README.md'];
    const claimed: string[] = [];
    for (const f of texts) {
      for (const m of fs.readFileSync(f, 'utf8').replace(/\s+/g, ' ').matchAll(/every HintWise app(.{0,60})/g)) {
        claimed.push(f);
        expect(m[1], f).toMatch(/^,? but UpvoteMe, PasteMD, YPai, Chess TD and MeetMe/);
      }
    }
    // The scan reads the three places that make the claim: the panel's words, the privacy page and the README.
    expect(claimed).toEqual(expect.arrayContaining(['src/lib/account.ts', 'src/core/messages.ts', 'README.md']));
    const rest = 'It does not reach those five: if you used any of them, delete what you made there, or email support@hintwise.org.';
    expect(PRIVACY.flatMap((s) => s.lines).join(' ')).toContain(rest);
    expect(readme.replace(/\s+/g, ' ')).toContain(rest);
  });

  it('the dark theme gives the Google button Google\'s Dark values, the light theme its Light values, in the token blocks', () => {
    const css = fs.readFileSync('src/styles.css', 'utf8');
    const block = (re: RegExp) => Object.fromEntries([...(css.match(re)?.[1] ?? '').matchAll(/--(g-[a-z]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim().toLowerCase()]));
    expect(block(/:root\s*\{([^}]*)\}/)).toEqual({ 'g-fill': '#ffffff', 'g-stroke': '#747775', 'g-text': '#1f1f1f', 'g-hover': '#f8f9fa' });
    expect(block(/:root\[data-theme="dark"\]\s*\{([^}]*)\}/)).toEqual({ 'g-fill': '#131314', 'g-stroke': '#8e918f', 'g-text': '#e3e3e3', 'g-hover': '#1e1f20' });
  });
});

describe('AC-58 and AC-59: the finish files', () => {
  it('the app folder has the LICENSE (the root one), the mirror\'s CI workflow with this app\'s scripts, four screenshots and a demo GIF', () => {
    if (MONOREPO) expect(fs.readFileSync('LICENSE', 'utf8')).toBe(fs.readFileSync('../LICENSE', 'utf8'));
    expect(fs.readFileSync('LICENSE', 'utf8')).toMatch(/^MIT License/);
    const ci = parse(fs.readFileSync('.github/workflows/ci.yml', 'utf8')) as { jobs: { check: { steps: { run?: string }[] } } };
    const runs = ci.jobs.check.steps.map((s) => s.run).filter(Boolean);
    expect(runs).toEqual(['npm ci', 'npm run lint', 'npm run typecheck', 'npm run coverage', 'npm run build']);
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> };
    for (const r of runs.slice(1)) expect(pkg.scripts[(r as string).replace('npm run ', '')], r).toBeDefined();
    for (const f of ['home', 'puzzle', 'board', 'setup']) {
      const png = fs.readFileSync(`docs/${f}.png`);
      expect(png.subarray(1, 4).toString('latin1'), f).toBe('PNG');
      expect(png.length, f).toBeGreaterThan(20_000);
    }
    const gif = fs.readFileSync('demo.gif');
    expect(gif.subarray(0, 6).toString('latin1')).toBe('GIF89a');
    expect(gif.length).toBeLessThan(1_000_000);
    expect(readme).toContain('](docs/board.png)');
  });

  it.skipIf(!MONOREPO)('the root README has the row, PROJECTS.md the write-up, CLAUDE.md the scope, mirrors.txt the line, the pisan-labs list the row, app-hosts the label, CHANGES.md the day', () => {
    const root = fs.readFileSync('../README.md', 'utf8');
    const teachers = root.slice(root.indexOf('### Tools for teachers'), root.indexOf('### Interactive CS lessons'));
    expect(teachers).toContain('| [Term Puzzle Season](https://term-puzzle-season.hintwise.org/) ([code](./term-puzzle-season)) |');
    const projects = fs.readFileSync('../PROJECTS.md', 'utf8');
    const at = projects.indexOf('### [`term-puzzle-season/`](./term-puzzle-season)');
    expect(at).toBeGreaterThanOrEqual(0);
    const next = projects.indexOf('\n### [', at + 1);
    const section = next === -1 ? projects.slice(at) : projects.slice(at, next);
    expect(section.replace(/\s+/g, ' ')).toContain('The honest limitation: it cannot stop a player from asking an AI');
    for (const never of [/\d+ (vitest )?tests/i, /coverage/i, /build (day|time)/i, /\badvent\b/i]) expect(section).not.toMatch(never);
    expect(fs.readFileSync('../CLAUDE.md', 'utf8')).toContain('`term-puzzle-season`');
    expect(fs.readFileSync('../.github/mirrors.txt', 'utf8').split('\n')).toContain('term-puzzle-season term-puzzle-season');
    const row = fs.readFileSync('../scripts/pisan-labs-repos.csv', 'utf8').split('\n').find((l) => l.startsWith('term-puzzle-season,'));
    expect(row).toBeDefined();
    expect(row).toContain(',https://term-puzzle-season.hintwise.org,');
    expect(row).toMatch(/ Built with Claude Code\.",/);
    expect(row!.slice(row!.lastIndexOf('",') + 2).split(' ')).toContain('claude-code');
    expect(fs.readFileSync('../platform/src/signin/app-hosts.ts', 'utf8')).toContain("'term-puzzle-season',");
    expect(fs.readFileSync('../CHANGES.md', 'utf8')).toMatch(/^2026-12-18 \[code\] term-puzzle-season day 7: /m);
  });
});

describe("Manager's note at m5: the board's CSV for Excel", () => {
  it('parseCsv reads a file with a byte order mark as the same rows as one without; the mark is not part of the first cell', () => {
    const text = boardCsv([{ rank: 1, nickname: 'Zoë', days_solved: 2, current_streak: 1, longest_streak: 2, stages_solved: 3, last_solved: null }]);
    expect(parseCsv(`\uFEFF${text}`)).toEqual(parseCsv(text));
    expect(parseCsv(`\uFEFF${text}`)[0]).toEqual([...CSV_HEADER]);
    expect(parseCsv(`\uFEFF${text}`)[1][1]).toBe('Zoë');
    // A mark anywhere else is text, as before.
    expect(parseCsv(`a,\uFEFFb\r\n`)).toEqual([['a', '\uFEFFb']]);
  });
});
