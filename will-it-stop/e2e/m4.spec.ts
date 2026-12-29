/**
 * Milestone 4 in a real browser, with the real Web Worker: AC-34 ("Make your own"), AC-35 ("Ask the referee"),
 * AC-36 (the challenge link), AC-37 (the link in a fresh browser), AC-38 (analytics through window.hintwise.track),
 * and the header at 375 px with five menu links (acceptance/m3.md, observation 1).
 */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const F6_LINK = 'https://will-it-stop.hintwise.org/#/c/1.5-0.re0.bg3_tb3~ar1.otr1~ab2';

async function open(page: Page, hash = '#/') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date('2026-12-26T12:00:00Z'));
  await page.goto(`/${hash}`);
}
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('AC-34 to AC-36: the example, a change, the referee in a worker, and the challenge link copied', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const workers: string[] = [];
  page.on('worker', (w) => workers.push(w.url()));
  await open(page);
  await page.getByRole('link', { name: 'Make your own' }).click();
  await expect(page.locator('#make-heading')).toBeFocused();
  await expect(page.locator('.mk-card .program li')).toHaveText(['Start: red 5, blue 0.', 'Stop when red is 0.', '1. If blue is 3 or more: take 3 from blue, add 1 to red.', 'Otherwise: take 1 from red, add 2 to blue.']);
  // A change through a list: the card follows, the focus stays.
  await page.getByLabel('red starts at').selectOption('7');
  await expect(page.locator('.mk-card .program li').first()).toHaveText('Start: red 7, blue 0.');
  await expect(page.getByLabel('red starts at')).toBeFocused();
  await page.getByLabel('red starts at').selectOption('5');
  await press(page, 'Ask the referee');
  await expect(page.locator('.mk-verdict')).toHaveText('The referee proves it stops.');
  await expect(page.locator('.mk-referee .proof')).toHaveText('It stopped after 17 turns.');
  expect(workers.some((u) => /referee\.worker/.test(u))).toBe(true);
  await press(page, 'Copy the challenge link');
  await expect(page.locator('.challenge-status')).toHaveText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(F6_LINK);
});

test('AC-35: F7 cannot be a challenge; a program stopped at the start says so', async ({ page }) => {
  await open(page, '#/make');
  await page.getByLabel('Number of jars').selectOption('1');
  await page.getByLabel('red starts at').selectOption('3');
  await page.getByLabel('Stop when: condition').selectOption('eq');
  await page.getByLabel('Stop when: number').selectOption('7');
  await page.getByLabel('Line 1: condition').selectOption('odd');
  await page.getByLabel('Line 1, first action: action').selectOption('add');
  await page.getByLabel('Line 1, first action: number').selectOption('1');
  await page.getByLabel('Otherwise, first action: action').selectOption('triple');
  await expect(page.locator('.mk-card .program li')).toHaveText(['Start: red 3.', 'Stop when red is 7.', '1. If red is odd: add 1 to red.', 'Otherwise: triple red and add 1.']);
  await press(page, 'Ask the referee');
  await expect(page.locator('.mk-problem')).toHaveText('The referee cannot prove this one, so it cannot be a challenge.');
  await page.getByLabel('red starts at').selectOption('7');
  await press(page, 'Ask the referee');
  await expect(page.locator('.mk-problem')).toHaveText('It has stopped before the first turn. Change a start number or the stop rule.');
});

test('AC-37: the link in a fresh browser: "Checking...", the two buttons, no chips; the bet, the run, the proof and "Make your own"', async ({ browser }) => {
  const friend = await browser.newContext();
  const page = await friend.newPage();
  const workers: string[] = [];
  page.on('worker', (w) => workers.push(w.url()));
  await page.clock.setFixedTime(new Date('2026-12-26T12:00:00Z'));
  await page.goto(`/${new URL(F6_LINK).hash}`);
  await expect(page.locator('#program-heading')).toHaveText('A friend bets you cannot call this one.');
  await expect(page.locator('.program li').first()).toHaveText('Start: red 5, blue 0.');
  await expect(page.getByRole('button', { name: 'It stops', exact: true })).toBeVisible();
  await expect(page.locator('.balance')).toHaveCount(0);
  await expect(page.locator('.checking')).toHaveCount(0); // the worker answered
  expect(workers.some((u) => /referee\.worker/.test(u))).toBe(true);
  await press(page, 'It never stops');
  await expect(page.locator('#run-heading')).toHaveText('You said it never stops.');
  await press(page, 'Skip to the result');
  await expect(page.locator('.result h3')).toHaveText('You were wrong');
  await expect(page.locator('.result .proof')).toHaveText('It stopped after 17 turns.');
  await page.locator('.result').getByRole('link', { name: 'Make your own' }).click();
  await expect(page.locator('#make-heading')).toBeVisible();
  await friend.close();
});

test('AC-36 and AC-37: a broken link runs nothing; a verdict added to the code breaks it', async ({ page }) => {
  for (const code of ['1.5-0.re0.bg3_tb3~ar1.otr1~ab2.s17', '9.5.re0.otr1', 'x'.repeat(601), '1.100.re0.otr1']) {
    await open(page, `#/c/${code}`);
    await expect(page.locator('#program-heading')).toHaveText('This challenge link is broken.');
    await expect(page.locator('.program')).toHaveCount(0);
    await page.getByRole('link', { name: "Today's programs" }).click();
    await expect(page.locator('#program-heading')).toHaveText('Program 1 of 5');
  }
  // F7 by hand: the friend's browser cannot prove it.
  await open(page, '#/c/1.3.re7.rd_ar1.oyr');
  await expect(page.locator('.mk-problem')).toHaveText('The referee cannot prove this one.');
  await expect(page.getByRole('button', { name: 'It stops', exact: true })).toHaveCount(0);
});

test('AC-38: bet, day_done and challenge_made reach window.hintwise.track, with nothing else in them', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    const w = window as unknown as { hintwise: { track: (n: string, p?: unknown) => void }; __events: unknown[] };
    w.__events = [];
    w.hintwise = { track: (n, p) => w.__events.push([n, p ?? null]) };
  });
  await open(page);
  for (let k = 0; k < 5; k++) {
    await press(page, 'It stops');
    await press(page, 'Just run it');
    if (k < 4) await press(page, 'Next program');
  }
  const chips = Number(await page.locator('.day-chips strong').textContent());
  await page.getByRole('link', { name: 'Make your own' }).click();
  await page.getByLabel('red starts at').selectOption('37');
  await press(page, 'Ask the referee');
  await press(page, 'Copy the challenge link');
  await expect(page.locator('.challenge-status')).toHaveText('Copied');
  const events = (await page.evaluate(() => (window as unknown as { __events: unknown[] }).__events)) as [string, Record<string, unknown> | null][];
  expect(events.map(([n]) => n)).toEqual(['bet', 'bet', 'bet', 'bet', 'bet', 'day_done', 'challenge_made']);
  for (const [, props] of events.slice(0, 5)) expect(Object.keys(props!).sort()).toEqual(['right', 'side', 'tier']);
  expect(events[5][1]).toEqual({ chips });
  expect(events[6][1]).toBeNull();
  expect(JSON.stringify(events)).not.toMatch(/37|red|Start|#\/c\//);
});

test('375 px: the header in four rows at most (milestone 5: seven links and sign-in), the first program\'s buttons in view, and no sideways scroll on the new pages', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await open(page);
  await expect(page.locator('#signin .hw-signin-button').first()).toBeVisible();
  const header = await page.locator('header.top-bar').boundingBox();
  const title = await page.locator('header h1').boundingBox();
  const toggle = await page.locator('header hw-theme-toggle').boundingBox();
  const signin = await page.locator('header #signin').boundingBox();
  const links = await page.locator('.menu a').evaluateAll((as) => [...new Set(as.map((a) => Math.round(a.getBoundingClientRect().top)))]);
  // The title, the switch and sign-in (at the right) share the first row; the seven links take three rows below it.
  const middle = (b: { y: number; height: number }) => b.y + b.height / 2;
  expect(Math.abs(middle(title!) - middle(toggle!))).toBeLessThan(12);
  expect(Math.abs(middle(title!) - middle(signin!))).toBeLessThan(12);
  expect(signin!.x + signin!.width).toBeGreaterThan(375 - 24);
  expect(links.length).toBeLessThanOrEqual(3);
  expect(header!.height).toBeLessThan(170);
  await expect(page.getByRole('button', { name: 'It never stops', exact: true })).toBeInViewport();
  for (const hash of ['#/make', `#/c/${new URL(F6_LINK).hash.slice(4)}`, '#/c/1.1.re0.oxr', '#/c/broken']) {
    await open(page, hash);
    await expect(page.locator('h2').first()).toBeVisible();
    expect(await noSidewaysScroll(page), hash).toBe(true);
  }
  // F9 run to the end the run shows (turn 40, a 13-digit red): still no sideways scroll.
  await open(page, '#/c/1.1.re0.oxr');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await press(page, 'It stops');
  await press(page, 'Skip to the result');
  await expect(page.locator('.result h3')).toHaveText('You were wrong');
  await expect(page.locator('.jars')).toContainText('1,099,511,627,776');
  expect(await noSidewaysScroll(page)).toBe(true);
});
