// @vitest-environment jsdom
/**
 * Milestone 6, the parts a file can show: AC-78 (each screen's empty, loading and error sentence from
 * src/core/messages.ts), AC-81 (the README for a teacher or parent, and the privacy page), AC-82 (no trademark in
 * dist/ or src/), AC-83 (no price, payment or upgrade) and AC-86 (the gates and where each kind of test runs). The
 * browser sides are in e2e/m6.spec.ts and e2e/m6-live.spec.ts.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import trademarks from '../src/data/trademarks.json';
import { MESSAGES, PRIVACY, SCREEN_STATES } from '../src/core/messages';
import { privacyScreen } from '../src/ui/privacy';

const read = (p: string) => fs.readFileSync(p, 'utf8');
const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

let dist = '';
beforeAll(() => {
  dist = fs.mkdtempSync(path.join(os.tmpdir(), 'sad-m6-dist-'));
  execFileSync('npx', ['vite', 'build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error'], { env: { ...process.env, VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' }, stdio: 'pipe' });
}, 120_000);

const values = new Set<string>((Object.values(MESSAGES) as unknown[]).filter((v): v is string => typeof v === 'string'));

describe('AC-78 honest states from one file', () => {
  it('lists the eight screens that read data, each with an empty, a loading and an error sentence from MESSAGES', () => {
    expect(Object.keys(SCREEN_STATES)).toEqual(['home', 'deckPage', 'makeDeck', 'editor', 'myDecks', 'sharedDeck', 'myData', 'admin']);
    for (const [screen, s] of Object.entries(SCREEN_STATES)) {
      for (const [state, text] of Object.entries(s)) {
        if (text === null) continue;
        expect(values.has(text), `${screen}.${state}: ${text}`).toBe(true);
        // Plain words: no error codes, stack traces or programmer's words.
        expect(text, `${screen}.${state}`).not.toMatch(/undefined|null|NaN|Error:|exception|stack|\bat \w+ \(|https?:/i);
      }
      if (screen !== 'home') {
        expect(s.empty, `${screen}.empty`).not.toBeNull();
        expect(s.loading, `${screen}.loading`).not.toBeNull();
      }
      expect(s.error, `${screen}.error`).toBeTruthy();
    }
  });

  it('home is never empty and never loads, because its decks are bundled (section 4); its failure has a sentence', () => {
    expect(SCREEN_STATES.home).toEqual({ empty: null, loading: null, error: MESSAGES.signInUnfinished });
  });

  it('every error sentence on a screen that reads the network is followed by "Try again" or says what to do', () => {
    for (const s of Object.values(SCREEN_STATES)) expect(s.error).toMatch(/try again|could not|did not finish/i);
    expect(MESSAGES.tryAgain).toBe('Try again');
  });
});

describe('AC-81 the README for a teacher or parent, and the privacy page', () => {
  const readme = read('README.md');
  const headings = [...readme.matchAll(/^#{2,3} (.+)$/gm)].map((m) => m[1]);

  it('has the six headings, in order, and no heading or sentence about npm, Vite, Supabase tables or the command line', () => {
    expect(headings).toEqual(['What it is', 'Make a deck and play in five steps', 'Play on a phone, a projector or paper', 'What is stored and where', 'Delete your data', 'One honest limit']);
    expect(readme).not.toMatch(/\bnpm\b|\bnpx\b|\bVite\b|vitest|playwright|\btables?\b|command line|terminal|```|\$ /i);
    expect(readme).not.toMatch(/no tracking|nothing is sent anywhere/i);
  });

  it('the honest limit says the check is a word list and a model’s care, not a promise, names the languages and the scripts it does not check, and that a deck can be reported', () => {
    const limit = readme.slice(readme.indexOf('## One honest limit'));
    expect(limit).toMatch(/word list/);
    expect(limit).toMatch(/English and the most common Spanish and French terms/);
    expect(limit).toMatch(/model's care, not a promise/);
    expect(limit).toMatch(/other scripts is not checked/);
    expect(limit).toMatch(/Report this deck/);
  });

  it('the privacy page says each thing AC-81 lists, and neither says "no tracking" or "nothing is sent anywhere"', () => {
    const page = privacyScreen().textContent ?? '';
    const musts: [string, RegExp][] = [
      ['what a player does stays private', /What players do stays on the device/],
      ['the topic typed into the deck maker', /The topic you type into the deck maker is sent to the model provider, Anthropic/],
      ['through the gateway, or with an own key straight to it', /through HintWise’s gateway when you are signed in, or with your own key straight from your browser to Anthropic/],
      ['not kept except in the title (filled from it) or the topic note', /HintWise does not keep the topic, except as far as you keep it yourself: the deck maker puts it in the deck’s title, which you can change, and you may write it in the topic note/],
      ['seen once shared', /Once a deck is shared, anyone with its link sees both/],
      ['an unsaved deck stays in the page until the tab closes', /do not save stays in this page until you close the tab/],
      ['a shared deck’s title, note, cards and clues are public', /its title, topic note, cards and clues, and its play count, are public to anyone with the link/],
      ['decks and the first and last use are kept', /the dates they first and last used the app.*and the decks they save/],
      ['plays counted per round', /Plays of a shared deck, counted per round/],
      ['a hashed random reporter id and the note, cleared when dismissed', /a code made from a random number.*hashed.*The note is cleared when an admin dismisses the reports/],
      ['accounts are for adults', /Accounts are for adults/],
      ['visits counted without cookies', /Visits are counted without cookies/],
      ['how to delete', /How to delete.*Delete my account/],
      ['the kid-safe limit', /word list \(English and the most common Spanish and French terms; text in other scripts is not checked by it\) and a model’s care, not a promise/],
      ['a shared deck can be reported', /report a shared deck/],
    ];
    for (const [what, re] of musts) expect(page, what).toMatch(re);
    for (const text of [page, readme]) expect(text).not.toMatch(/no tracking|nothing is sent anywhere/i);
    expect(PRIVACY.sections.map((s) => s.heading)).toEqual(['What stays private', 'What is public', 'What HintWise keeps', 'How to delete', 'One honest limit']);
  });

  it('the home page links to the privacy page', async () => {
    const { homeScreen } = await import('../src/ui/home');
    expect(homeScreen(() => undefined).querySelector('a[href="#/privacy"]')?.textContent).toBe('Privacy');
  });
});

describe('RC-2 the built page is the one the policy allows', () => {
  it('the inline script and style of dist/index.html are those of index.html, whose hashes public/_headers lists', async () => {
    const { inlineScriptHashes, inlineStyleHashes } = await import('../scripts/csp');
    const built = read(path.join(dist, 'index.html'));
    const headers = read('public/_headers');
    expect(inlineScriptHashes(built)).toEqual(inlineScriptHashes(read('index.html')));
    expect(inlineStyleHashes(built)).toEqual(inlineStyleHashes(read('index.html')));
    for (const h of [...inlineScriptHashes(built), ...inlineStyleHashes(built)]) expect(headers).toContain(h);
    // No other inline script or style, and no style attribute, in the built page.
    expect(built.match(/<script(?![^>]*\bsrc=)[^>]*>/g)).toHaveLength(1);
    expect(built).not.toMatch(/ style="/);
  });
});

describe('AC-82 no trademark anywhere', () => {
  const names = trademarks.names.map((n) => n.toLowerCase());
  const isList = (f: string) => f === path.join('src', 'data', 'trademarks.json');

  it('neither src/ (but the list) nor dist/ holds a name of the list, in text, title, meta, deck, alt text or file name', () => {
    const files = [...walk('src').filter((f) => !isList(f)), 'index.html', 'README.md', ...walk(dist)];
    expect(files.length).toBeGreaterThan(40);
    for (const f of files) {
      const lower = path.basename(f).toLowerCase();
      for (const n of names) expect(lower.includes(n.replace(/[^a-z]/g, '')) && n.replace(/[^a-z]/g, '').length > 3, `${f} file name`).toBe(false);
      const text = read(f).toLowerCase();
      for (const n of names) expect(text.includes(n), `${f}: ${n}`).toBe(false);
    }
  });

  it('dist/ does not carry the list, and no source imports it', () => {
    for (const f of walk(dist)) expect(read(f)).not.toContain('forehead-guessing and charades apps');
    for (const f of walk('src')) expect(read(f), f).not.toMatch(/trademarks\.json/);
  });

  it('the built page’s title and meta description hold only the app’s name and plain words', () => {
    const html = read(path.join(dist, 'index.html'));
    expect(html.match(/<title>([^<]*)<\/title>/)![1]).toBe('Share-a-Deck');
    const description = html.match(/<meta name="description" content="([^"]*)"/)![1];
    expect(description).toBe('Kid-safe guessing-game decks: play on a phone, on the classroom screen, as the imposter word game or on printed cards. Free, and no sign-in needed to play.');
    for (const n of names) expect(description.toLowerCase()).not.toContain(n);
  });
});

describe('AC-83 free: no price, payment or upgrade', () => {
  // A currency sign before a number (not a pattern's back-reference such as '$1' in a string), an amount in a currency.
  const amount = /(?<!['"`\w])[$€£¥]\s?\d|\d\s?(USD|EUR|GBP|dollars?|euros?)\b/i;
  const words = /\bsubscribe\b|\bpremium\b|\bupgrade\b|\bprice\b|\bpricing\b|\bcheckout\b|\bpay now\b/i;
  const hosts = /stripe|paypal|paddle\.com|lemonsqueezy|braintree|apple-pay|google-pay|checkout\.|gumroad|buymeacoffee|ko-fi/i;

  it('the app’s own code and page (src/, index.html, the built HTML and CSS) hold no price, amount, "subscribe", "premium" or "upgrade"', () => {
    const own = [...walk('src'), 'index.html', ...walk(dist).filter((f) => /\.(html|css)$/.test(f))];
    for (const f of own) {
      // The sign-in library's listener is a "subscription" with an "unsubscribe": code, not words for a person.
      const text = read(f).replace(/\b(un)?subscribe\(|\.subscription\b|subscription:|\bsubscription\b(?=\s*[}.,)])/g, '');
      expect(text.match(amount)?.[0] ?? null, f).toBeNull();
      expect(text.match(words)?.[0] ?? null, f).toBeNull();
    }
  });

  it('no file of src/ or dist/ (the bundled libraries included) loads or names a payment script or host', () => {
    for (const f of [...walk('src'), 'index.html', ...walk(dist).filter((f) => !f.endsWith('.map'))]) expect(read(f).match(hosts)?.[0] ?? null, f).toBeNull();
  });

  it('the page’s sentences name no price: every MESSAGES and PRIVACY text', () => {
    const texts: string[] = [...values, PRIVACY.intro, ...PRIVACY.sections.flatMap((x) => [...x.lines])];
    for (const t of texts) {
      expect(t.match(amount)?.[0] ?? null, t).toBeNull();
      expect(t.match(words)?.[0] ?? null, t).toBeNull();
    }
  });
});

describe('AC-86 the gates', () => {
  const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
  it('lint, typecheck, coverage and build are the package’s scripts; coverage holds 85 % on all four measures', () => {
    expect(pkg.scripts.lint).toBe('eslint src test e2e');
    expect(pkg.scripts.typecheck).toBe('tsc -p tsconfig.json --noEmit');
    expect(pkg.scripts.coverage).toBe('vitest run --coverage');
    expect(pkg.scripts.build).toMatch(/tsc -p tsconfig.json --noEmit && vite build/);
    expect(pkg.scripts.test).toBe('vitest run');
    const config = read('vitest.config.ts');
    expect(config).toMatch(/thresholds: \{ statements: 85, branches: 85, functions: 85, lines: 85 \}/);
  });

  it('the unit tests and the Postgres tests run in `npm test`; the Playwright walkthrough in the CI job', () => {
    expect(fs.existsSync('test/schema.test.ts')).toBe(true);
    expect(fs.existsSync('test/schema-race.test.ts')).toBe(true);
    expect(fs.existsSync('e2e/m6-live.spec.ts')).toBe(true);
    expect(pkg.scripts.e2e).toBe('playwright test');
  });

  it.runIf(fs.existsSync('../.github/workflows/ci.yml') && fs.existsSync('../CLAUDE.md'))('the CI job runs lint, typecheck, coverage (with the race file’s Postgres), build and Playwright', () => {
    const ci = read('../.github/workflows/ci.yml');
    const job = ci.slice(ci.indexOf('share-a-deck:'));
    const end = job.indexOf('\n  ', job.indexOf('\n  ') + 1);
    const body = job.slice(0, end > 0 ? end + 4000 : undefined);
    for (const step of ['npm run lint', 'npm run typecheck', 'npm run coverage', 'npm run build', 'SAD_PG_URL', 'playwright']) expect(body, step).toContain(step);
  });
});

describe('the top-tier recheck (fix 3): what a deletion and Stop sharing reach', () => {
  const MONOREPO = fs.existsSync('../platform/supabase.json') && fs.existsSync('../CLAUDE.md');
  const walkFiles = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walkFiles(path.join(dir, e.name)) : [path.join(dir, e.name)]));

  it.runIf(MONOREPO)('src/lib/account.ts is the template\'s, byte for byte (the platform\'s words for what deletion does not reach)', () => {
    expect(fs.readFileSync('src/lib/account.ts', 'utf8')).toBe(fs.readFileSync('../platform/templates/app/src/lib/account.ts', 'utf8'));
  });

  it('no sentence of the app or its README says deletion reaches every HintWise app without naming the five it does not reach', () => {
    const files = [...walkFiles('src'), 'README.md', 'docs/public-notes.txt'].filter((f) => /\.(ts|md|txt|json)$/.test(f));
    let claims = 0;
    for (const f of files) {
      const text = fs.readFileSync(f, 'utf8').replace(/\s+/g, ' ');
      for (const m of text.matchAll(/every HintWise app(.{0,60})/g)) {
        claims++;
        expect(m[1], f).toMatch(/^,? but UpvoteMe, PasteMD, YPai, Chess TD and MeetMe/);
      }
    }
    expect(claims).toBeGreaterThanOrEqual(3);
    const privacy = PRIVACY.sections.flatMap((x) => x.lines).join(' ');
    expect(privacy).toContain('It does not reach those five: if you used any of them, delete what you made there, or email support@hintwise.org.');
  });

  it('the privacy page and the README say a copy made with Make my own copy stays after Stop sharing or a deletion', () => {
    const sentence = MESSAGES.shareCopies;
    expect(sentence).toContain('it stays after you stop sharing or delete your deck');
    expect(PRIVACY.sections.find((x) => x.heading === 'What is public')!.lines).toContain(sentence);
    expect(fs.readFileSync('README.md', 'utf8').replace(/\s+/g, ' ')).toContain('that copy is theirs, and it stays after you stop sharing or delete your deck.');
  });
});


describe('the L-2 release, minor 1 of the live check: the sign-in’s own browser data (standing requirement 16)', () => {
  const privacy = PRIVACY.sections.flatMap((x) => x.lines).join(' ');
  const readme = fs.readFileSync('README.md', 'utf8').replace(/\s+/g, ' ').replace(/’/g, "'");
  for (const [what, words] of [
    ['the sign-in kept until Sign out', 'your email address, your account’s id, the keys that keep you signed in'],
    ['the random browser id, kept after Sign out', 'Asking for a code by email keeps a random id for this browser'],
    ['until the site’s data is cleared', 'until you clear the site’s data. The time of your last code request is kept until your next sign-in.'],
    ['the 30-day log of code requests', 'HintWise’s sign-in service logs each request for a code for 30 days.'],
  ] as const) {
    it(`the privacy page and the README name ${what}`, () => {
      expect(privacy).toContain(words);
      expect(readme).toContain(words.replace(/’/g, "'"));
    });
  }
});
