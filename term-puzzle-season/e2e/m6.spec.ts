import fs from 'node:fs';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { CODE_MESSAGES, SCREEN_STATES, TEXT } from '../src/core/messages';
import { PgRest, SCHEMA } from '../test/pglite-rest';
import { axe, excusedLinks, serious, sideways, smallControls, smallText } from './a11y';
import { serveAuth, SESSION_KEY, sessionText, signInByStorage, type Person } from './stubs';
import { makeWorld, type World } from './world';

/**
 * Milestone 6 in Chromium, on the same build and stand-ins as the other steps: the phone layout of every page at 375 px
 * (AC-51), the error state of every screen with every request failing (AC-53), axe in light and dark (AC-55), and the
 * page's part of AC-57 (the hosts it requests, no price or payment words, the Google button against the rules).
 */
let rest: PgRest;
const people: Person[] = [];
let w: World;

/** Every host any page of this file requested. */
const hosts = new Set<string>();

test.beforeAll(async () => {
  rest = await PgRest.start();
  w = await makeWorld(rest, people);
});

async function open(browser: Browser, opts: { width?: number; scheme?: 'light' | 'dark' } = {}): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ colorScheme: opts.scheme ?? 'light', viewport: { width: opts.width ?? 375, height: 800 } });
  await serveAuth(context, rest, people, { next: null });
  context.on('request', (r) => hosts.add(new URL(r.url()).hostname));
  return { context, page: await context.newPage() };
}

/** Opens `url` as `who` (signed out when null) and waits for the page to settle on `ready`. */
async function visit(page: Page, who: Person | null, url: string, ready: string): Promise<void> {
  await page.goto('/');
  if (who) await signInByStorage(page, who);
  await page.goto(url);
  await expect(page.locator(ready).first()).toBeVisible({ timeout: 30_000 });
}

/** The five pages AC-51 and AC-55 name, the signed-out home with its short introduction and the About page signed out and in (D-124, D-125, review RI.5 (c)), with who opens each and what shows it is drawn. */
const PAGES = (x: World) =>
  [
    { name: 'home, signed out', who: null, url: x.urls.home, ready: '#intro-short' },
    { name: 'about', who: null, url: x.urls.about, ready: '#intro-limits' },
    { name: 'about, signed in', who: x.ann, url: x.urls.about, ready: '#intro-limits' },
    { name: 'home', who: x.ann, url: x.urls.home, ready: '#groups-heading' },
    { name: 'group', who: x.ann, url: x.urls.group, ready: '#players-heading' },
    { name: 'puzzle', who: x.ben, url: x.urls.puzzle, ready: '#puzzle-input' },
    { name: 'board', who: x.ben, url: x.urls.season, ready: 'table.board tbody tr' },
    { name: 'shared board', who: null, url: x.urls.shared, ready: 'table.board tbody tr' },
  ] as const;

test('AC-51: at 375 px no page scrolls sideways, the board scrolls in its own region, every control is 44 px, text is 16 px or more, and the input wraps', async ({ browser }) => {
  for (const p of PAGES(w)) {
    const { context, page } = await open(browser);
    await visit(page, p.who, p.url, p.ready);
    expect(await sideways(page), p.name).toBe(0);
    expect(await smallControls(page), p.name).toEqual([]);
    expect(await smallText(page), p.name).toEqual([]);
    if (p.name === 'board' || p.name === 'shared board') {
      const region = await page.locator('.board-scroll').first().evaluate((el) => ({ overflow: getComputedStyle(el).overflowX, fits: el.getBoundingClientRect().right <= window.innerWidth + 0.5, scrolls: el.scrollWidth > el.clientWidth }));
      expect(region.overflow, p.name).toBe('auto');
      expect(region.fits, p.name).toBe(true);
      // At 375 px the six columns are wider than the screen: the region scrolls, the page does not.
      expect(region.scrolls, p.name).toBe(true);
    }
    if (p.name === 'puzzle') {
      const box = await page.locator('#puzzle-input').evaluate((el) => ({ white: getComputedStyle(el).whiteSpace, wrap: el.getAttribute('wrap'), width: el.getBoundingClientRect().right }));
      expect(['pre-wrap', 'pre-line', 'normal', 'break-spaces']).toContain(box.white);
      expect(box.wrap).not.toBe('off');
      expect(box.width).toBeLessThanOrEqual(375);
      // A line longer than the box is drawn over several rows, not scrolled sideways.
      const rows = await page.locator('#puzzle-input').evaluate((el: HTMLTextAreaElement) => {
        el.value = 'x'.repeat(400);
        return { scrolls: el.scrollWidth > el.clientWidth + 1, tall: el.scrollHeight > 3 * parseFloat(getComputedStyle(el).lineHeight) };
      });
      expect(rows).toEqual({ scrolls: false, tall: true });
    }
    await context.close();
  }
  // The other screens at 375 px too: the season setup, the admin panel, the privacy page and the signed-out home.
  for (const [who, url, ready] of [
    [w.ann, w.urls.setup, '#setup-save'],
    [w.admin, w.urls.admin, 'table.admin'],
    [null, w.urls.privacy, '#privacy-what-is-kept'],
    [null, w.urls.home, '#pending-code'],
  ] as const) {
    const { context, page } = await open(browser);
    await visit(page, who, url, ready);
    expect(await sideways(page), url).toBe(0);
    expect(await smallControls(page), url).toEqual([]);
    expect(await smallText(page), url).toEqual([]);
    await context.close();
  }
});

test('AC-51, review R6.1-2: the lists of groups and puzzles are 44 px targets at 375 px, and every link the measure excuses is inside a sentence', async ({ browser }, info) => {
  const excused: string[] = [];
  for (const [who, url, ready, links] of [
    [w.ann, w.urls.home, '#groups-heading', '#app main li > a[href^="#/g/"]'],
    [w.ann, w.urls.group, '#players-heading', '#app main li > a[href*="/p/"]'],
    [w.ben, w.urls.season, 'table.board tbody tr', '#app main li > a[href*="/p/"]'],
  ] as const) {
    const { context, page } = await open(browser);
    await visit(page, who, url, ready);
    const heights = await page.locator(links).evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
    expect(heights.length, url).toBeGreaterThan(0);
    for (const h of heights) expect(h, url).toBeGreaterThanOrEqual(44);
    excused.push(...(await excusedLinks(page)).map((x) => `${url} ${x}`));
    await context.close();
  }
  // Printed once, so a reader sees what the measure lets through as running text (none on these pages).
  info.annotations.push({ type: 'excused links', description: excused.join('; ') || 'none' });
});

test('AC-51, acceptance/m6.md L-1: the sign-in panel at 375 px, in both themes: the email step, the code step and the signed-in panel have 44 px controls and 16 px text', async ({ browser }) => {
  for (const scheme of ['light', 'dark'] as const) {
    // A code asked for a minute ago in this browser: the panel opens by itself, and offers the way to the code step.
    const { context, page } = await open(browser, { scheme });
    await context.addInitScript(() => localStorage.setItem('hintwise.signInCodeAt', String(Date.now() - 60_000)));
    await page.goto(w.urls.home);
    const panel = page.locator('.hw-signin-panel');
    await expect(panel).toBeVisible({ timeout: 30_000 });
    await expect(panel.getByRole('button', { name: 'Email me a sign-in code' })).toBeVisible();
    const send = await panel.getByRole('button', { name: 'Email me a sign-in code' }).evaluate((e) => ({ h: e.getBoundingClientRect().height, px: parseFloat(getComputedStyle(e).fontSize) }));
    expect(send.h, scheme).toBeGreaterThanOrEqual(44);
    expect(send.px, scheme).toBeGreaterThanOrEqual(16);
    expect(await sideways(page), scheme).toBe(0);
    expect(await smallControls(page), `${scheme} email step`).toEqual([]);
    expect(await smallText(page), `${scheme} email step`).toEqual([]);
    // The code step, for the address typed.
    await panel.getByRole('textbox', { name: 'Email for a sign-in code' }).fill('ann@example.com');
    await panel.getByRole('button', { name: 'Type a code I asked for in this browser' }).click();
    await expect(panel.locator('input.hw-signin-code-input')).toBeVisible();
    expect(await sideways(page), scheme).toBe(0);
    expect(await smallControls(page), `${scheme} code step`).toEqual([]);
    expect(await smallText(page), `${scheme} code step`).toEqual([]);
    expect(await panel.locator('input.hw-signin-code-input').evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBe(20);
    await context.close();
  }
  // Signed in: the person's button opens the panel with "Signed in as" and the account's deletion.
  const { context, page } = await open(browser);
  await visit(page, w.ann, w.urls.home, '#groups-heading');
  await page.locator('.hw-signin-person').click();
  await expect(page.locator('.hw-signin-panel')).toBeVisible();
  expect(await smallControls(page), 'signed-in panel').toEqual([]);
  expect(await smallText(page), 'signed-in panel').toEqual([]);
  // The bar's own two buttons keep Google's look: 44 px round icons below 640 px.
  await context.close();
});

test('review R6.1-1, acceptance/m6.md L-2 (Manager\'s probe): two tabs of the setup page, the same own puzzle added in both: the first tab\'s puzzle and pairs stay, and the second says the place is taken', async ({ browser }) => {
  const x = await makeWorld(rest, people, 'Two tab club');
  const csv = 'input,answer1\nheron one,Alpha\nheron two,Beta\nheron three,Gamma\n';
  const context = await browser.newContext({ colorScheme: 'light' });
  await serveAuth(context, rest, people, { next: null });
  await context.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, [SESSION_KEY, sessionText(x.ann)] as const);
  const a = await context.newPage();
  const b = await context.newPage();
  for (const p of [a, b]) {
    await p.goto(x.urls.setup);
    await expect(p.locator('#own-save')).toBeVisible({ timeout: 30_000 });
  }
  const fill = async (p: Page) => {
    await p.getByLabel('Title (1 to 80 characters)', { exact: true }).fill('Herons');
    await p.locator('#own-file').setInputFiles({ name: 'h.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  };
  await fill(a);
  await a.locator('#own-save').click();
  await expect(a.locator('#own-status')).toHaveText(/Herons is puzzle 2 of this season, with 3 inputs/, { timeout: 30_000 });
  // Tab B was drawn before A's puzzle existed; the organiser tries the same upload there.
  await fill(b);
  await b.locator('#own-save').click();
  await expect(b.locator('#own-status')).toHaveText(`${CODE_MESSAGES.position_taken} ${TEXT.chooseFileAgain}`, { timeout: 30_000 });
  const rows = await rest.db.query<{ title: string; position: number; pairs: number }>(
    `select sp.title, sp.position, (select count(*) from ${SCHEMA}.pool p where p.season_puzzle_id = sp.id)::int as pairs from ${SCHEMA}.season_puzzles sp where sp.season_id = $1 and sp.kind = 'upload' order by position`,
    [x.seasonId],
  );
  expect(rows.rows).toEqual([{ title: 'Herons', position: 2, pairs: 3 }]);
  // B was read again: Herons shows there too, and a second press would take the next place.
  await expect(b.locator('#own-list')).toContainText('Herons');
  await context.close();
});

test('AC-53: with every request to the Data API failing, each screen says its error sentence with "Try again", never a code or a blank page', async ({ browser }) => {
  // The admin needs a group of their own to have a home page; the people are as in the world.
  const screens = [
    { name: 'home', who: w.ann, url: w.urls.home, sentence: SCREEN_STATES.home.error },
    { name: 'group', who: w.ann, url: w.urls.group, sentence: SCREEN_STATES.group.error },
    { name: 'setup', who: w.ann, url: w.urls.setup, sentence: SCREEN_STATES.setup.error },
    { name: 'season', who: w.ben, url: w.urls.season, sentence: SCREEN_STATES.season.error },
    { name: 'puzzle', who: w.ben, url: w.urls.puzzle, sentence: SCREEN_STATES.puzzle.error },
    { name: 'shared board', who: null, url: w.urls.shared, sentence: SCREEN_STATES.shared.error },
    { name: 'admin', who: w.admin, url: w.urls.admin, sentence: SCREEN_STATES.admin.error },
  ];
  for (const s of screens) {
    const { context, page } = await open(browser);
    await page.goto('/');
    if (s.who) await signInByStorage(page, s.who);
    // Registered after serveAuth, so it is asked first: every Data API request fails on the way.
    await context.route('https://auth.hintwise.org/rest/v1/**', (r) => r.abort('failed'));
    await page.goto(s.url);
    const alert = page.locator('main .error-state [role="alert"]');
    await expect(alert, s.name).toHaveText(s.sentence, { timeout: 30_000 });
    await expect(page.locator('main .error-state').getByRole('button', { name: 'Try again', exact: true }), s.name).toBeVisible();
    const said = (await page.locator('main').innerText()).split('\n').map((l) => l.trim()).filter(Boolean);
    expect(said, s.name).toEqual([s.sentence, 'Try again']);
    // The failure lifted, "Try again" draws the screen.
    await context.unroute('https://auth.hintwise.org/rest/v1/**');
    await page.locator('main .error-state').getByRole('button', { name: 'Try again', exact: true }).click();
    await expect(page.locator('main .error-state'), s.name).toHaveCount(0, { timeout: 30_000 });
    await expect(page.locator('main h2').first(), s.name).toBeVisible();
    await context.close();
  }
  // The board's own reading fails while the season page is read: the board says so, with "Try again", under the puzzles.
  {
    const { context, page } = await open(browser);
    await page.goto('/');
    await signInByStorage(page, w.ben);
    await context.route('https://auth.hintwise.org/rest/v1/rpc/season_board', (r) => r.abort('failed'));
    await page.goto(w.urls.season);
    await expect(page.locator('main .error-state [role="alert"]')).toHaveText(SCREEN_STATES.board.error, { timeout: 30_000 });
    await expect(page.locator('#season-puzzles-heading')).toBeVisible();
    await context.close();
  }
  // The privacy page reads nothing: with every request failing it is drawn whole.
  {
    const { context, page } = await open(browser);
    await context.route('https://auth.hintwise.org/**', (r) => r.abort('failed'));
    await page.goto(w.urls.privacy);
    await expect(page.locator('main h2')).toHaveText('Privacy');
    await expect(page.locator('main')).toContainText('Visits are counted without cookies');
    await context.close();
  }
});

test('AC-55: axe finds no serious or critical issue on the home page, a group page, a puzzle page, the board and the shared board, in light and in dark', async ({ browser }) => {
  const found: string[] = [];
  let runs = 0;
  for (const scheme of ['light', 'dark'] as const) {
    for (const p of PAGES(w)) {
      const { context, page } = await open(browser, { scheme, width: 1280 });
      await visit(page, p.who, p.url, p.ready);
      expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(scheme);
      for (const v of serious(await axe(page))) found.push(`${scheme} ${p.name}: ${v.id} (${v.impact}) ${v.nodes.join(', ')}`);
      runs += 1;
      await context.close();
    }
  }
  expect(runs).toBe(16);
  expect(found).toEqual([]);
});

/** Whole words AC-57 must not find in the app's own text: a price, a payment, a waiting list or a dollar amount. */
const MONEY = /\b(price|prices|pay|payment|payments|waitlist)\b|\$\s?\d/i;

test('AC-57: no price, payment or waitlist words on any page; the Google button follows the branding rules in light and dark; only the hosts of section 6 are requested', async ({ browser }) => {
  // Every page, signed out and signed in, as the people who see it.
  for (const [who, url, ready] of [
    [null, w.urls.home, '#pending-code'],
    [null, w.urls.privacy, '#privacy-what-is-kept'],
    [null, w.urls.about, '#intro-limits'],
    [null, w.urls.shared, 'table.board'],
    [w.ann, w.urls.home, '#groups-heading'],
    [w.ann, w.urls.group, '#players-heading'],
    [w.ann, w.urls.setup, '#setup-save'],
    [w.ann, w.urls.season, 'table.board'],
    [w.ben, w.urls.puzzle, '#puzzle-input'],
    [w.admin, w.urls.admin, 'table.admin'],
  ] as const) {
    const { context, page } = await open(browser, { width: 1280 });
    await visit(page, who, url, ready);
    const own = await page.locator('#app').innerText();
    expect(own.match(MONEY), url).toBeNull();
    await context.close();
  }
  // The scan finds what it is for.
  for (const bad of ['Pay now', 'See our prices', 'Join the waitlist', 'only $5', 'Payment due']) expect(bad).toMatch(MONEY);
  // Whole words only: a longer word that holds one of them is not it.
  for (const fine of ['the board counts days', 'repayment', 'paying', 'priced']) expect(fine).not.toMatch(MONEY);

  // The Google button, at 1280 px, in each theme: Google's own text, the template's G unchanged, Google's colours for the
  // page's theme, and as prominent as "Email code".
  const template = fs.existsSync('../platform/templates/app/src/lib/google-g-light.svg') ? '../platform/templates/app/src/lib/google-g-light.svg' : 'src/lib/google-g-light.svg';
  const asset = fs.readFileSync(template, 'utf8').trim();
  const want = {
    light: { bg: 'rgb(255, 255, 255)', border: 'rgb(116, 119, 117)', text: 'rgb(31, 31, 31)' },
    dark: { bg: 'rgb(19, 19, 20)', border: 'rgb(142, 145, 143)', text: 'rgb(227, 227, 227)' },
  };
  for (const scheme of ['light', 'dark'] as const) {
    const { context, page } = await open(browser, { scheme, width: 1280 });
    await page.goto('/');
    const google = page.locator('#signin').getByRole('button', { name: 'Sign in with Google', exact: true });
    const email = page.locator('#signin').getByRole('button', { name: 'Email code', exact: true });
    await expect(google).toBeVisible();
    await expect(google).toHaveText('Sign in with Google');
    const look = await google.evaluate((b) => {
      const s = getComputedStyle(b);
      const svg = b.querySelector('.hw-signin-google-logo svg') as SVGElement;
      const paths = svg.querySelectorAll(':scope > path');
      const g = svg.querySelector('mask > path');
      return { bg: s.backgroundColor, border: s.borderTopColor, borderWidth: s.borderTopWidth, text: s.color, fontSize: s.fontSize, weight: s.fontWeight, square: getComputedStyle(paths[0]).fill, g: g?.getAttribute('d') ?? '', viewBox: svg.getAttribute('viewBox') };
    });
    expect({ bg: look.bg, border: look.border, text: look.text }, scheme).toEqual(want[scheme]);
    expect(look.borderWidth).toBe('1px');
    expect([look.fontSize, look.weight]).toEqual(['14px', '500']);
    // The G drawn is the template's file (test/m6.test.ts checks the file byte for byte), cut to the G as the template
    // draws it; only the square behind the G takes the theme's fill, as Google's Dark asset has it.
    expect(asset).toContain(`d="${look.g}"`);
    expect(look.g.length).toBeGreaterThan(500);
    expect(look.viewBox).toBe('10 10 20 20');
    expect(look.square).toBe(want[scheme].bg);
    const [g, e] = [(await google.boundingBox())!, (await email.boundingBox())!];
    expect(g.height).toBeGreaterThanOrEqual(e.height);
    expect(g.width).toBeGreaterThanOrEqual(e.width);
    const emailLook = await email.evaluate((b) => ({ bg: getComputedStyle(b).backgroundColor, weight: getComputedStyle(b).fontWeight }));
    expect(emailLook).toEqual({ bg: want[scheme].bg, weight: look.weight });
    await context.close();
  }

  // Section 6's hosts: the page itself, auth.hintwise.org, and Cloudflare's and Google's only for sign-in. This file's
  // pages (and the other tests of the file, run before this one) asked no other host.
  const allowed = (h: string) => h === 'localhost' || h === 'auth.hintwise.org' || h === 'challenges.cloudflare.com' || h.endsWith('.challenges.cloudflare.com') || h === 'accounts.google.com';
  expect([...hosts].filter((h) => !allowed(h))).toEqual([]);
  expect(hosts.has('localhost')).toBe(true);
  expect(hosts.has('auth.hintwise.org')).toBe(true);
});

test('D-125: the About page from the signed-out home\'s link and from the link below a signed-in screen: its h1, its tab title and its sections', async ({ browser }) => {
  for (const [who, url, ready, link] of [
    [null, w.urls.home, '#intro-short', '#about-link'],
    [w.ann, w.urls.group, '#players-heading', 'nav.page-links a[href="#/about"]'],
  ] as const) {
    const { context, page } = await open(browser);
    await visit(page, who, url, ready);
    await page.locator(link).click();
    await expect(page).toHaveURL(/#\/about$/);
    await expect(page.locator('main h1')).toHaveText('About Term Puzzle Season');
    await expect(page).toHaveTitle('About Term Puzzle Season');
    await expect(page.locator('main > section h2')).toHaveText(['Who it is for', 'How a season works', 'The puzzle library', 'Your own puzzles', 'Good to know', 'What it does not do']);
    expect(await page.locator('#app h1').count(), url).toBe(1);
    await context.close();
  }
});

test('AC-50: the privacy page, signed out, from the link below every page', async ({ browser }) => {
  const { context, page } = await open(browser);
  await page.goto('/');
  await page.locator('nav.page-links').getByRole('link', { name: 'Privacy', exact: true }).click();
  await expect(page).toHaveURL(/#\/privacy$/);
  // The signed-out home it came from has several h2s (D-124), so wait for the privacy page before reading its one h2.
  await expect(page.locator('#privacy-what-is-kept')).toBeVisible();
  await expect(page.locator('main h2')).toHaveText('Privacy');
  await expect(page.locator('main h3')).toHaveText(['What is kept', 'Who sees what', 'Who it is for', 'How long it is kept', 'Export and delete']);
  await expect(page.locator('main')).toContainText('Players are 13 or older');
  await context.close();
});
