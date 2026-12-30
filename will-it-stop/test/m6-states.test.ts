// @vitest-environment jsdom
/**
 * AC-47: each screen's empty, loading and error strings, as section 4 lists them (with CR-4's `#/nobody` row: no
 * loading state), each from messages.ts, and each shown by the screen in that state. The browser run with every
 * network call failing is in e2e/m6.spec.ts.
 */
import { existsSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { loadBank } from '../src/core/bank';
import { encodeProgram } from '../src/core/challenge';
import { MSG, NOBODY } from '../src/core/messages';
import { judge as judgeHere } from '../src/core/referee';
import { supabaseCloud } from '../src/lib/cloud';
import type { Crowd } from '../src/lib/crowd';
import type { KV } from '../src/lib/day-store';
import { moreKeyOf } from '../src/lib/more-store';
import { mountApp, type App, type AppOptions, type Person } from '../src/ui/app';
import type { Judge, Judged } from '../src/ui/judge';
import type { Schedule } from '../src/ui/run';
import { memDb } from './cloud-fake';
import { F } from './fixtures';

/** Section 4's table: each screen's empty, loading and error words (null: the table gives none). */
export const STATES: Record<string, { empty: readonly string[] | null; loading: readonly string[] | null; error: readonly string[] | null }> = {
  '#/': { empty: null, loading: [MSG.title, MSG.intro, MSG.counting, MSG.checkingRecord], error: [MSG.readError, MSG.crowdFailed] },
  '#/more': { empty: [MSG.moreDone], loading: null, error: null },
  '#/p/<id>': { empty: null, loading: null, error: [MSG.noSuch] },
  '#/why': { empty: null, loading: null, error: null },
  '#/nobody': { empty: ['27'], loading: null, error: [NOBODY.badInput] },
  '#/make': { empty: [MSG.askReferee], loading: [MSG.checking, MSG.cancel], error: [MSG.cannotChallenge, MSG.stoppedAtStart] },
  '#/c/<code>': { empty: null, loading: [MSG.checking], error: [MSG.brokenChallenge, MSG.cannotProve] },
  '#/stats': { empty: [MSG.noBets], loading: [MSG.readingRecord], error: [MSG.recordFailed, MSG.tryAgain] },
  '#/privacy': { empty: null, loading: null, error: null },
  // CR-11 (AC-53): fixed text, no states.
  '#/about': { empty: null, loading: null, error: null },
  '#/admin': { empty: [MSG.adminEmpty], loading: [MSG.adminLoading], error: [MSG.adminFailed, MSG.tryAgain] },
};

const bank = loadBank();
const NOW = Date.parse('2026-12-26T12:00:00Z');
const noClock: Schedule = () => () => undefined;
const A: Person = { id: '11111111-1111-4111-8111-111111111111', email: 'ann@example.com' };
const memory = (): KV => {
  const map = new Map<string, string>();
  return { get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v), remove: (k) => void map.delete(k) };
};
const settle = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
};
const text = () => document.querySelector('main')?.textContent ?? '';
const button = (name: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === name);
const never: Crowd = { record: () => new Promise(() => undefined), tally: () => new Promise(() => undefined) };
const failing: Crowd = { record: () => Promise.reject(new Error('down')), tally: () => Promise.reject(new Error('down')) };
const answers = (judged: (p: Parameters<Judge>[0]) => Judged | null): Judge => (p) => {
  const j = judged(p);
  return { result: j ? Promise.resolve(j) : new Promise(() => undefined), cancel: () => undefined };
};
const real = answers((p) => ({ kind: 'verdict', verdict: judgeHere(p) }));

let app: App | null = null;
afterEach(() => {
  app?.stop();
  app = null;
});
function open(hash: string, o: AppOptions = {}) {
  history.replaceState(null, '', hash);
  document.body.innerHTML = '<div id="app"><main id="main"></main></div>';
  app = mountApp(document.getElementById('app')!, { clock: noClock, reducedMotion: () => true, now: () => NOW, store: memory(), judge: real, crowd: never, recordWait: () => () => undefined, ...o });
  return app;
}
function signedIn(db: ReturnType<typeof memDb>) {
  db.session = A.id;
  return { person: A, cloud: supabaseCloud(db.client, A.id) };
}

describe('AC-47: the list of section 4', () => {
  it('every word listed comes from messages.ts', () => {
    const all = new Set<string>(([...Object.values(MSG), ...Object.values(NOBODY)] as unknown[]).filter((v): v is string => typeof v === 'string'));
    for (const [route, s] of Object.entries(STATES))
      for (const w of [...(s.empty ?? []), ...(s.loading ?? []), ...(s.error ?? [])]) if (w !== '27') expect(all.has(w), `${route}: ${w}`).toBe(true);
  });

  it('section 4\'s words, as the table writes them', () => {
    expect(MSG.readError).toBe("Today's programs could not be read. Reload the page.");
    expect(MSG.moreDone.startsWith('You have played them all')).toBe(true);
    expect(MSG.noSuch).toBe('No such program.');
    expect(MSG.brokenChallenge).toBe('This challenge link is broken.');
    expect(MSG.cannotProve).toBe('The referee cannot prove this one.');
    expect(MSG.checking).toBe('Checking...');
    expect(MSG.noBets).toBe('No bets yet.');
    expect(MSG.adminEmpty).toBe('No one has signed in yet.');
    expect(MSG.checkingRecord).toBe('Checking your record...');
    // CR-4: `#/nobody` has no loading state.
    expect(STATES['#/nobody'].loading).toBeNull();
  });
});

describe('AC-47: each screen shows its words in that state', () => {
  it('Today: before the script, the static heading and line (index.html)', () => {
    const html = readFileSync('index.html', 'utf8');
    expect(html).toContain(`<h1>${MSG.title}</h1>`);
    expect(html).toContain(`<p class="intro">${MSG.intro} <a href="#/about" class="intro-about">${MSG.whatIsThis}</a></p>`);
  });

  it('Today: a bank or storage fault', () => {
    open('#/', { bank: { not: 'a bank' } });
    expect(document.querySelector('.error')?.textContent).toBe(MSG.readError);
    expect(document.querySelector('.error')?.getAttribute('role')).toBe('alert');
    // R7.1-7: the line above the error is Today's line, with its link to the About page (CR-11).
    expect(document.querySelectorAll('main .intro')).toHaveLength(1);
    expect(document.querySelector('main .intro')?.textContent).toBe(`${MSG.intro} ${MSG.whatIsThis}`);
    expect(document.querySelector('main .intro a[href="#/about"]')?.textContent).toBe(MSG.whatIsThis);
  });

  it('Today: the crowd line counting, then failed', async () => {
    open('#/');
    button('It stops')!.click();
    button(MSG.justRun)!.click();
    expect(document.querySelector('.crowd')?.textContent).toBe(MSG.counting);
    app!.stop();
    open('#/', { crowd: failing });
    button('It stops')!.click();
    button(MSG.justRun)!.click();
    await settle();
    expect(document.querySelector('.crowd')?.textContent).toBe(MSG.crowdFailed);
  });

  it('Today, signed in: "Checking your record..." while the record is read', async () => {
    const db = memDb();
    db.hold('daily');
    open('#/', signedIn(db));
    await settle();
    expect(text()).toContain(MSG.checkingRecord);
    expect(button('It stops')).toBeUndefined();
  });

  it('More programs: every program played', () => {
    const store = memory();
    store.set(moreKeyOf('guest'), JSON.stringify({ v: 1, owner: 'guest', played: bank.map((p) => ({ id: p.id, side: 'stops', correct: true, at: '' })) }));
    open('#/more', { store });
    expect(document.querySelector('.more-done')?.textContent).toBe(MSG.moreDone);
  });

  it('a shared program that does not exist', () => {
    open('#/p/999999');
    expect(text()).toContain(MSG.noSuch);
  });

  it('The one nobody knows: the box with 27; no loading; a bad start', () => {
    open('#/nobody');
    const box = document.getElementById('nobody-start') as HTMLInputElement;
    expect(box.value).toBe('27');
    box.value = 'twelve';
    button(NOBODY.run)!.click();
    expect(text()).toContain(NOBODY.badInput);
    expect(text()).not.toContain(MSG.checking);
  });

  it('Make your own: a working example; "Checking..." with "Cancel"; the two refusals', async () => {
    open('#/make', { judge: answers(() => null) });
    expect(document.querySelector('.mk-card .program')?.textContent).toContain('Start: red 5, blue 0.');
    button(MSG.askReferee)!.click();
    expect(text()).toContain(MSG.checking);
    expect(button(MSG.cancel)).toBeDefined();
    app!.stop();
    open('#/make', { judge: answers(() => ({ kind: 'verdict', verdict: { kind: 'unknown', lastTurn: 10_000, passedAt: null } })) });
    button(MSG.askReferee)!.click();
    await settle();
    expect(text()).toContain(MSG.cannotChallenge);
    app!.stop();
    open('#/make');
    const start = document.getElementById('mk-start-0') as HTMLSelectElement;
    start.value = '0';
    start.dispatchEvent(new Event('change'));
    button(MSG.askReferee)!.click();
    expect(text()).toContain(MSG.stoppedAtStart);
  });

  it('a challenge: "Checking..."; a broken link; one the referee cannot prove', async () => {
    open(`#/c/${encodeProgram(F.F1)}`, { judge: answers(() => null) });
    expect(text()).toContain(MSG.checking);
    app!.stop();
    open('#/c/broken');
    expect(text()).toContain(MSG.brokenChallenge);
    app!.stop();
    open(`#/c/${encodeProgram(F.F1)}`, { judge: answers(() => ({ kind: 'timeout' })) });
    await settle();
    expect(text()).toContain(MSG.cannotProve);
  });

  it('My record: no bets; reading; could not be read, with "Try again"', async () => {
    open('#/stats');
    await settle();
    expect(text()).toContain(MSG.noBets);
    app!.stop();
    let db = memDb();
    db.hold('select');
    open('#/stats', signedIn(db));
    await settle();
    expect(text()).toContain(MSG.readingRecord);
    app!.stop();
    db = memDb();
    db.fail('select');
    open('#/stats', signedIn(db));
    await settle();
    expect(text()).toContain(MSG.recordFailed);
    expect(button(MSG.tryAgain)).toBeDefined();
  });

  it('the admin panel: reading; could not be read, with "Try again"; no one yet', async () => {
    let db = memDb();
    db.admins.add(A.id);
    db.hold('admin');
    open('#/admin', signedIn(db));
    await settle();
    expect(text()).toContain(MSG.adminLoading);
    app!.stop();
    db = memDb();
    db.admins.add(A.id);
    db.fail('admin');
    open('#/admin', signedIn(db));
    await settle();
    expect(text()).toContain(MSG.adminFailed);
    expect(button(MSG.tryAgain)).toBeDefined();
    app!.stop();
    db = memDb();
    db.admins.add(A.id);
    open('#/admin', signedIn(db));
    await settle();
    expect(text()).toContain(MSG.adminEmpty);
  });

  it('Why?, Privacy and About: fixed text, with no state', () => {
    for (const hash of ['#/why', '#/privacy', '#/about']) {
      open(hash);
      expect(document.querySelector('main h2'), hash).not.toBeNull();
      expect(document.querySelector('main [role="alert"], main [role="status"]:not(.why-outcome)'), hash).toBeNull();
      app!.stop();
      app = null;
    }
  });
});

describe('AC-51: no price, purchase or currency words in messages.ts', () => {
  const WORDS = /\b(price[sd]?|pricing|cost[s]?|buy(ing|s)?|bought|purchas\w*|pay(s|ing|ment\w*)?|paid|sale|sell\w*|checkout|subscri\w*|premium|upgrade|pro plan|money|cash|dollars?|cents?|euros?|pounds?|yen|usd|eur|gbp|currency|wallet|refund\w*|invoice\w*|tip(s|ping)?)\b|[$€£¥]/i;
  it('none in the file', () => {
    const src = readFileSync('src/core/messages.ts', 'utf8');
    const hits = src.split('\n').filter((l) => WORDS.test(l.replace(/\$\{[^}]*\}/g, '')));
    expect(hits).toEqual([]);
  });
  it('nearest case: the scan finds such a word where one is', () => {
    for (const w of ['Buy more chips', 'Upgrade to premium', 'It costs $2', '£5 a month', 'Pay now']) expect(WORDS.test(w), w).toBe(true);
    for (const w of ['You won 20 chips.', 'Stake', 'Share my score', 'Take 3 from red']) expect(WORDS.test(w), w).toBe(false);
  });
});

/** In this repository; in the pisan-labs mirror (this folder alone) the shared files are not there (R6.1-2). */
const MONOREPO = existsSync('../platform/supabase.json') && existsSync('../CLAUDE.md');

describe('AC-52: the finish files', () => {
  const readme = readFileSync('README.md', 'utf8');
  const flat = readme.replace(/\s+/g, ' ');
  it('the README is for a player or teacher: what it is, a class, what is stored and where, deleting the account, one honest limit', () => {
    const sections = [...readme.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    for (const s of ['For a class', 'What is stored', 'Delete your account', 'One honest limit']) expect(sections, s).toContain(s);
    expect(readme.startsWith('# Will It Stop?\n\n**https://will-it-stop.hintwise.org**')).toBe(true);
    expect(flat).toContain('Without signing in, your bets stay in your browser (`localStorage`)');
    expect(flat).toContain('saved in the HintWise database');
    expect(flat).toContain('type DELETE and press "Delete my account"');
    // Both things the app keeps for a signed-in person, the bets and the first and last use (R6.1-7).
    expect(flat).toContain('(here, your saved bets and when you first and last used the app)');
    expect(flat).toContain('The referee proves only what it can say in one of its few sentences.');
  });
  it.skipIf(!MONOREPO)('the root README and PROJECTS.md have the app\'s entry at https://will-it-stop.hintwise.org', () => {
    expect(readFileSync('../README.md', 'utf8')).toContain('[Will It Stop?](https://will-it-stop.hintwise.org/)');
    const projects = readFileSync('../PROJECTS.md', 'utf8');
    const entry = projects.slice(projects.indexOf('### [`will-it-stop/`](./will-it-stop)')).replace(/\s+/g, ' ');
    expect(entry.length).toBeGreaterThan(100);
    expect(entry).toContain('Live: [will-it-stop.hintwise.org](https://will-it-stop.hintwise.org).');
    expect(entry).toContain('The honest limitation: the referee proves only what it can say in one of its few sentences');
  });
  it('the mirror\'s files: the root LICENSE, the app\'s CI, its line in mirrors.txt and its row in the repos list', () => {
    expect(readFileSync('LICENSE', 'utf8')).toMatch(/^MIT License/);
    const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
    for (const step of ['npm run lint', 'npm run typecheck', 'npm run coverage', 'npm run build', 'npm run e2e', 'WIS_PG_URL']) expect(ci, step).toContain(step);
    if (!MONOREPO) return;
    expect(readFileSync('LICENSE', 'utf8')).toBe(readFileSync('../LICENSE', 'utf8'));
    expect(readFileSync('../.github/mirrors.txt', 'utf8').split('\n')).toContain('will-it-stop will-it-stop');
    expect(readFileSync('../scripts/pisan-labs-repos.csv', 'utf8')).toMatch(/^will-it-stop,will-it-stop,https:\/\/will-it-stop\.hintwise\.org,"[^"]+ Built with Claude Code\.",/m);
  });
});
