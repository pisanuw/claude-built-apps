import fs from 'node:fs';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { SCREEN_STATES } from '../src/core/messages';
import { PgRest } from '../test/pglite-rest';
import { axe, serious, sideways, smallControls, smallText } from './a11y';
import { serveAuth, signInByStorage, type Person } from './stubs';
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

/** The five pages AC-51 and AC-55 name, with who opens each and what shows it is drawn. */
const PAGES = (x: World) =>
  [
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
  expect(runs).toBe(10);
  expect(found).toEqual([]);
});

/** Whole words AC-57 must not find in the app's own text: a price, a payment, a waiting list or a dollar amount. */
const MONEY = /\b(price|prices|pay|payment|payments|waitlist)\b|\$\s?\d/i;

test('AC-57: no price, payment or waitlist words on any page; the Google button follows the branding rules in light and dark; only the hosts of section 6 are requested', async ({ browser }) => {
  // Every page, signed out and signed in, as the people who see it.
  for (const [who, url, ready] of [
    [null, w.urls.home, '#pending-code'],
    [null, w.urls.privacy, '#privacy-what-is-kept'],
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

test('AC-50: the privacy page, signed out, from the link below every page', async ({ browser }) => {
  const { context, page } = await open(browser);
  await page.goto('/');
  await page.locator('nav.page-links').getByRole('link', { name: 'Privacy', exact: true }).click();
  await expect(page).toHaveURL(/#\/privacy$/);
  await expect(page.locator('main h2')).toHaveText('Privacy');
  await expect(page.locator('main h3')).toHaveText(['What is kept', 'Who sees what', 'Who it is for', 'How long it is kept', 'Export and delete']);
  await expect(page.locator('main')).toContainText('Players are 13 or older');
  await context.close();
});
