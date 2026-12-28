/**
 * Milestone 6 in a real browser: every network call failing on every screen, and the network cut after load (AC-47);
 * axe on every route and the main states in both themes (AC-48); 375 px on every route, an F9 challenge run to its
 * end, and the buttons' heights (AC-49); the page with its scripts held after the first paint (AC-50's layout part;
 * Lighthouse itself is run outside the suite, build/DECISIONS.md D-72); every request of a full walkthrough (AC-51);
 * and the polish of milestone 6 (the menu, the make card, the signed-out record).
 */
import AxeBuilder from '@axe-core/playwright';
import type { BrowserContext, Page } from '@playwright/test';
import { fakeApi, signedIn } from './fake-api';
import { test, expect, type FakeCrowd } from './fixtures';

const PORT = Number(process.env.WIS_PORT ?? 4391);
const APP_HOST = `localhost:${PORT}`;
/** F9 (red starts at 1 and doubles): its run shows 13-digit numbers by turn 40. */
const F9 = '#/c/1.1.re0.oxr';
const ROUTES = ['#/', '#/more', '#/p/72', '#/p/999999', '#/why', '#/nobody', '#/make', F9, '#/c/broken', '#/stats', '#/privacy', '#/admin'];
/** What a stack trace or a raw error looks like on a page. */
const RAW_ERROR = /\bat \S+:\d+:\d+|TypeError|ReferenceError|SyntaxError|Uncaught|undefined is not|\[object |\bError:/;

/** Opens a route (a change of hash, as a link does: the page stays loaded) and waits for its screen. */
async function open(page: Page, hash: string) {
  await page.goto(`/${hash}`);
  await expect(page.locator('main h2').first()).toBeVisible();
}

/** Every request that is not to the app itself fails, and the crowd stand-in answers 503. */
async function cutNetwork(context: BrowserContext, crowd: FakeCrowd) {
  crowd.mode = 'fail';
  await context.route('**/*', (route) => (new URL(route.request().url()).host === APP_HOST ? route.continue() : route.abort('internetdisconnected')));
}

const bet = async (page: Page) => {
  await page.getByRole('button', { name: 'It stops', exact: true }).click();
  const run = page.getByRole('button', { name: 'Just run it', exact: true });
  if (await run.isVisible()) await run.click();
};

/** Serious and critical axe violations (WCAG 2.1 A and AA). */
const seriousAxe = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((nd) => nd.target.join(' ')).join(', ')}`);

const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe('AC-47: every network call failing', () => {
  test('signed out: each screen shows its plain words or plays on; never a stack trace or a page error', async ({ page, context, crowd }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await cutNetwork(context, crowd);
    await open(page, '#/');
    await bet(page);
    await expect(page.locator('.crowd')).toHaveText('The crowd count could not be reached.');
    await open(page, '#/more');
    await bet(page);
    await expect(page.locator('.crowd')).toHaveText('The crowd count could not be reached.');
    await open(page, '#/p/72');
    await bet(page);
    await expect(page.locator('.crowd')).toHaveText('The crowd count could not be reached.');
    await open(page, F9);
    await bet(page);
    await expect(page.locator('.result-heading, .result h3').first()).toBeVisible();
    await open(page, '#/make');
    await page.getByRole('button', { name: 'Ask the referee' }).click();
    await expect(page.locator('#mk-said')).toBeVisible();
    await open(page, '#/nobody');
    await page.getByRole('button', { name: 'Run' }).click();
    await expect(page.locator('.nobody-result')).toContainText('It stopped after');
    for (const hash of ROUTES) {
      await open(page, hash);
      expect(await page.locator('body').innerText(), hash).not.toMatch(RAW_ERROR);
    }
    await open(page, '#/stats');
    await expect(page.locator('.record-numbers')).toBeVisible();
    await open(page, '#/admin');
    await expect(page.locator('.admin-only')).toHaveText('This page is for HintWise admins');
    // Sign-in by email code: the template's own words.
    await open(page, '#/');
    await page.getByRole('button', { name: 'Email code' }).click();
    await page.locator('.hw-signin-panel input[type="email"]').fill('ann@example.com');
    await page.getByRole('button', { name: 'Email me a sign-in code' }).click();
    await expect(page.locator('.hw-signin-panel')).toContainText('Could not reach the sign-in service. Check your connection and try again.');
    expect(await page.locator('body').innerText()).not.toMatch(RAW_ERROR);
    expect(errors).toEqual([]);
  });

  test('signed in: the record check gives way, My record and the admin panel say so with "Try again"', async ({ page, context, crowd }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await signedIn(page);
    await cutNetwork(context, crowd);
    await page.goto('/');
    await expect(page.locator('#signin')).toContainText('Sign out');
    // "Checking your record..." gives way after its 3 seconds, and the day plays.
    await expect(page.getByRole('button', { name: 'It stops', exact: true })).toBeVisible({ timeout: 10_000 });
    await bet(page);
    await expect(page.locator('.crowd')).toHaveText('The crowd count could not be reached.');
    await open(page, '#/stats');
    // supabase-js tries a failed read three more times (about 7 s) before it gives up (D-71).
    await expect(page.locator('.record-error')).toHaveText('Your record could not be read.', { timeout: 15_000 });
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('.record-loading')).toHaveText('Reading your record...');
    await expect(page.locator('.record-error')).toHaveText('Your record could not be read.', { timeout: 15_000 });
    await open(page, '#/admin');
    await expect(page.locator('.admin-error')).toHaveText('The admin panel could not be read.', { timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
    expect(await page.locator('body').innerText()).not.toMatch(RAW_ERROR);
    expect(errors).toEqual([]);
  });

  test('the network cut after the page has loaded: today\'s five play in full, with no reload', async ({ page, context }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, '#/');
    await page.evaluate(() => ((window as unknown as { loadedOnce: boolean }).loadedOnce = true));
    await context.setOffline(true);
    for (let k = 0; k < 5; k++) {
      await expect(page.locator('#program-heading')).toHaveText(`Program ${k + 1} of 5`);
      await bet(page);
      await expect(page.locator('.result-heading').first()).toBeVisible();
      if (k < 4) await page.getByRole('button', { name: 'Next program' }).click();
    }
    await expect(page.locator('#day-heading')).toHaveText("Today's five");
    expect(await page.evaluate(() => (window as unknown as { loadedOnce?: boolean }).loadedOnce)).toBe(true);
    await context.setOffline(false);
  });
});

test.describe('AC-48: axe on every route and the main states, in both themes', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`${theme}: no serious or critical violation`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
      await page.addInitScript((t) => localStorage.setItem('hw-theme', t), theme);
      const found: string[] = [];
      const check = async (where: string) => found.push(...(await seriousAxe(page)).map((v) => `${where}: ${v}`));
      for (const hash of ROUTES) {
        await open(page, hash);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await check(hash);
      }
      // The states: the bonus step, a result, the day card; a verdict on Make your own; a challenge's result; a run of
      // The one nobody knows; the email-code panel open.
      await open(page, '#/');
      await page.getByRole('button', { name: 'It stops', exact: true }).click();
      await check('bonus step');
      await page.getByRole('button', { name: 'Just run it', exact: true }).click();
      await check('result');
      for (let k = 1; k < 5; k++) {
        await page.getByRole('button', { name: 'Next program' }).click();
        await bet(page);
      }
      await expect(page.locator('#day-heading')).toBeVisible();
      await check('day card');
      await open(page, '#/make');
      await page.getByRole('button', { name: 'Ask the referee' }).click();
      await expect(page.locator('#mk-said')).toBeVisible();
      await check('make verdict');
      await open(page, F9);
      await bet(page);
      await check('challenge result');
      await open(page, '#/nobody');
      await page.getByRole('button', { name: 'Run' }).click();
      await check('nobody result');
      await open(page, '#/');
      await page.getByRole('button', { name: 'Email code' }).click();
      await expect(page.locator('.hw-signin-panel')).toBeVisible();
      await check('email-code panel');
      expect(found).toEqual([]);
    });
  }

  test('the program is an ordered list of full sentences; jars are named in text; one polite live region says how a run ended', async ({ page }) => {
    await open(page, '#/');
    const lines = await page.locator('ol.program > li').allInnerTexts();
    expect(lines.length).toBeGreaterThanOrEqual(2);
    for (const l of lines) expect(l.trim(), l).toMatch(/^[A-Z0-9].*\.$/);
    await expect(page.locator('.jars')).toContainText('red');
    const live = page.locator('[aria-live="polite"]');
    await expect(live).toHaveCount(1);
    await page.getByRole('button', { name: 'It stops', exact: true }).click();
    await page.getByRole('button', { name: 'Just run it', exact: true }).click();
    // While the run plays, the turn changes and the live region stays empty.
    await expect(page.locator('.run-turn')).toBeVisible();
    await expect(page.locator('.run-turn')).not.toHaveAttribute('aria-live', /.*/);
    expect(await live.textContent()).toBe('');
    await page.getByRole('button', { name: 'Skip to the result' }).click();
    await expect(live).toHaveText(/^(The run stopped after|At turn|The run stops showing at turn)/);
    await expect(page.locator('.result-heading')).toBeFocused();
  });
});

test.describe('AC-49: 375 px wide', () => {
  test('no route scrolls sideways; the side, stake, bonus and next buttons are at least 44 px high', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const hash of ROUTES) {
      await open(page, hash);
      expect(await noSidewaysScroll(page), hash).toBe(true);
    }
    await open(page, '#/');
    const tall = async (what: string, sel: string) => {
      const boxes = await page.locator(sel).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
      expect(boxes.length, what).toBeGreaterThan(0);
      for (const h of boxes) expect(h, what).toBeGreaterThanOrEqual(44);
    };
    await tall('stake', '.stake-option');
    await tall('sides', '.sides button');
    await page.getByRole('button', { name: 'It stops', exact: true }).click();
    await tall('bonus', '.bonus-option, .just-run');
    expect(await noSidewaysScroll(page)).toBe(true);
    await page.getByRole('button', { name: 'Just run it', exact: true }).click();
    await tall('next', '.next');
    expect(await noSidewaysScroll(page)).toBe(true);
  });

  test('an F9 challenge run to its end (13-digit numbers, in short form): still no sideways scroll', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await open(page, F9);
    await page.getByRole('button', { name: 'It stops', exact: true }).click();
    await page.getByRole('button', { name: 'Skip to the result' }).click();
    await expect(page.locator('.run-end')).toContainText('turn 40');
    expect(await noSidewaysScroll(page)).toBe(true);
  });
});

test('AC-50: with the page\'s scripts held after the first paint, the heading shows first and nothing moves', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/assets/index-*.js', async (route) => {
    await held;
    await route.continue();
  });
  await page.addInitScript(() => {
    const w = window as unknown as { shift: number };
    w.shift = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) if (!e.hadRecentInput) w.shift += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
  });
  await page.goto('/', { waitUntil: 'commit' });
  await expect(page.locator('header h1')).toHaveText('Will it stop?');
  await expect(page.locator('main .intro')).toHaveText('Read the little program. Bet whether it ever stops.');
  release();
  await expect(page.locator('#program-heading')).toBeVisible();
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as unknown as { shift: number }).shift)).toBeLessThanOrEqual(0.1);
});

test('AC-51: a full walkthrough asks only the app\'s own address and the database address (section 6, "Hosts")', async ({ page, context }) => {
  test.setTimeout(90_000);
  const hosts = new Map<string, string>();
  context.on('request', (r) => {
    const u = new URL(r.url());
    if (u.protocol === 'data:' || u.protocol === 'blob:') return;
    if (!hosts.has(u.host)) hosts.set(u.host, r.url());
  });
  // The email-code check's script is Cloudflare's (section 6 lists it); it is answered here, not fetched.
  await context.route('https://challenges.cloudflare.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // Signed out: every route, a bet on each kind, a verdict, a run, the email-code panel.
  for (const hash of ROUTES) await open(page, hash);
  await open(page, '#/');
  await bet(page);
  await open(page, '#/more');
  await bet(page);
  await open(page, F9);
  await bet(page);
  await open(page, '#/make');
  await page.getByRole('button', { name: 'Ask the referee' }).click();
  await expect(page.locator('#mk-said')).toBeVisible();
  await open(page, '#/');
  // The email code: the sign-in function asks for the check, so the page loads Cloudflare's script.
  await page.route('**/functions/v1/sign-in-link', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'challenge', siteKey: '0x4AAAAAAF7YqIR2_9E_hu1x' }) }));
  await page.getByRole('button', { name: 'Email code' }).click();
  await expect(page.locator('.hw-signin-panel')).toBeVisible();
  await page.locator('.hw-signin-panel input[type="email"]').fill('ann@example.com');
  await page.getByRole('button', { name: 'Email me a sign-in code' }).click();
  await expect.poll(() => hosts.has('challenges.cloudflare.com')).toBe(true);
  // Signed in: the day, My record, the admin panel, every route.
  await fakeApi(page);
  await signedIn(page);
  await page.reload();
  await expect(page.locator('#signin')).toContainText('Sign out');
  await expect(page.getByRole('button', { name: 'It stops', exact: true })).toBeVisible({ timeout: 10_000 });
  await bet(page);
  for (const hash of ROUTES) await open(page, hash);
  await open(page, '#/stats');
  await expect(page.locator('.record-numbers')).toBeVisible();
  // localhost stands for will-it-stop.hintwise.org, crowd.wis.test for auth.hintwise.org (the build's Supabase address).
  expect([...hosts.keys()].sort()).toEqual([APP_HOST, 'challenges.cloudflare.com', 'crowd.wis.test'].sort());
});

test.describe('milestone 6 polish', () => {
  test('375 and 360 px: the menu takes two rows', async ({ page }) => {
    for (const width of [375, 360]) {
      await page.setViewportSize({ width, height: 667 });
      await open(page, '#/');
      const tops = await page.locator('.menu a').evaluateAll((as) => [...new Set(as.map((a) => Math.round(a.getBoundingClientRect().top)))]);
      expect(tops, String(width)).toHaveLength(2);
    }
  });

  test('375 px, Make your own: a change near the end of the lists shows in the card, which stays in view', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await open(page, '#/make');
    const list = page.locator('#mk-o-a0-k');
    await list.scrollIntoViewIfNeeded();
    await list.selectOption('2');
    await expect(page.locator('.mk-card .program li').last()).toHaveText('Otherwise: take 2 from red, add 2 to blue.');
    const [card, control] = await Promise.all([page.locator('.mk-card').boundingBox(), page.locator('#mk-o-a0-k').boundingBox()]);
    expect(card!.y).toBeGreaterThanOrEqual(0);
    expect(card!.y + card!.height).toBeLessThanOrEqual(control!.y);
    expect(control!.y + control!.height).toBeLessThanOrEqual(667);
    await expect(page.locator('label.mk-start').first()).toContainText('red starts at');
  });

  test('375 px, Make your own by keyboard: every list and button the Tab key reaches is in view, never under the card', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await open(page, '#/make');
    let inForm = 0;
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press('Tab');
      const r = await page.evaluate(() => {
        const a = document.activeElement as HTMLElement | null;
        if (!a?.closest('.mk-form')) return null;
        const box = a.getBoundingClientRect();
        const card = document.querySelector('.mk-card')!.getBoundingClientRect();
        return { id: a.id, top: box.top, bottom: box.bottom, cardBottom: card.bottom, vh: innerHeight, outline: getComputedStyle(a).outlineStyle };
      });
      if (!r) continue;
      inForm++;
      expect(r.top, r.id).toBeGreaterThanOrEqual(r.cardBottom);
      expect(r.bottom, r.id).toBeLessThanOrEqual(r.vh + 1);
      expect(r.outline, r.id).not.toBe('none');
    }
    expect(inForm).toBeGreaterThan(15);
  });

  test('My record signed out, in a build with sign-in: "Sign in to keep this record on any device."', async ({ page }) => {
    await open(page, '#/stats');
    await expect(page.locator('.record-signin')).toHaveText('Sign in to keep this record on any device.');
  });
});
