/**
 * Milestone 3 in Chromium, on the preview build: AC-24 (the adversary's page from the workshop's link), AC-25 (one
 * comparison a press), AC-26 (Play at 4 a second on Playwright's clock, Pause, Skip to the end, Start again, reduced
 * motion), AC-27 ("Use these cards", the best and Undo; S3-1), the page at 375 px, and R2.1-2 (a late clipboard answer)
 * with the browser's own promise.
 */
import { expect, test, type Page } from '@playwright/test';

const AC3 = [1, 4, 6, 8, 10, 12, 14, 16, 18, 2, 3, 5, 7, 9, 11, 13, 15, 17, 20, 19];
const sorted = Array.from({ length: 20 }, (_, i) => i + 1);
const START = 'The adversary has not picked any numbers yet. It gives a card a number only when the sort compares two blank cards.';
const WROTE = 'That is the input it wrote. Sort it again and you get the same 118.';
const NEVER = 'Place 19. Never given a number during the sort: it gets the last number, 20.';
const NOTE = "This is the adversary's arrangement. One swap can beat it.";

const place = (page: Page, p: number) => page.locator(`.adv-card[data-place="${p}"]`);
const shown = (page: Page) => page.locator('.adv-card .adv-value').allTextContents();
const said = (page: Page) => page.locator('#adv-said');
const advCount = (page: Page) => page.locator('#adv-count');
const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const card = (page: Page, p: number) => page.locator(`.card[data-place="${p - 1}"]`);
const values = async (page: Page) => (await page.locator('.card .card-number').allTextContents()).map(Number);

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
});

test('AC-24 "Watch the adversary" opens 20 blank places, "0 comparisons" and the sentence', async ({ page }) => {
  await page.getByRole('link', { name: 'Watch the adversary' }).click();
  await expect(page.getByRole('heading', { name: 'The adversary' })).toBeVisible();
  expect(new URL(page.url()).hash).toBe('#/adversary');
  await expect(page.locator('.adv-card')).toHaveCount(20);
  expect(await shown(page)).toEqual(new Array(20).fill('?'));
  expect(await page.locator('.adv-card .adv-place').allTextContents()).toEqual(sorted.map(String));
  await expect(advCount(page)).toHaveText('0 comparisons');
  await expect(page.locator('#adv-step')).toHaveText(START);
  await expect(page.locator('#adv-step')).toBeVisible();
  await expect(said(page)).toHaveText(START);
  await expect(page.getByRole('list', { name: 'Places' })).toBeVisible();
  await expect(btn(page, 'Use these cards')).toBeHidden();
});

test('AC-25 each press of "Next comparison" makes one comparison, marks the two places and says it', async ({ page }) => {
  await page.goto('/#/adversary');
  await btn(page, 'Next comparison').click();
  await expect(advCount(page)).toHaveText('1 comparison');
  await expect(said(page)).toHaveText('Place 1 or place 10? Both blank: place 1 gets 1, so place 1 is smaller.');
  await expect(said(page)).toHaveAttribute('aria-live', 'polite');
  await expect(page.locator('.adv-card.compared')).toHaveCount(2);
  await expect(place(page, 1)).toHaveClass(/compared/);
  await expect(place(page, 10)).toHaveClass(/compared/);
  await expect(place(page, 1).locator('.adv-value')).toHaveText('1');
  // Marked by a shape (a thicker border), not by colour alone.
  // A 2 px border and, inside it, 2 px more of the pick's colour drawn as an inset shadow (R3.1-2, D-60).
  const ring = (n: number) => place(page, n).evaluate((e) => [getComputedStyle(e).borderTopWidth, getComputedStyle(e).boxShadow]);
  expect(await ring(1)).toEqual(['2px', expect.stringMatching(/ 0px 0px 0px 2px inset$/)]);
  expect(await ring(2)).toEqual(['2px', 'none']);
  await btn(page, 'Next comparison').click();
  await expect(advCount(page)).toHaveText('2 comparisons');
  await expect(said(page)).toHaveText('Place 10 or place 20? Both blank: place 10 gets 2, so place 10 is smaller.');
  await expect(place(page, 10).locator('.adv-value')).toHaveText('2');
  await expect(place(page, 1)).not.toHaveClass(/compared/);
});

test('AC-26 Play makes 4 comparisons a second and speaks only at the pause; Skip, the end, and Start again', async ({ page }) => {
  // The page's clock stands still between the step's own moves, so a slow runner adds no comparison (R3.1-3).
  // Both times are fixed, so the test does not depend on the day it runs: pauseAt refuses a time the page's clock has
  // passed. The hour between them is room for a slow runner, since the clock runs until the pause.
  await page.clock.install({ time: new Date('2026-06-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-06-01T01:00:00Z'));
  await page.goto('/#/adversary');
  await btn(page, 'Play').click();
  await expect(btn(page, 'Pause')).toBeVisible();
  await page.clock.runFor(1000);
  await expect(advCount(page)).toHaveText('4 comparisons');
  await expect(said(page)).toHaveText(START);
  await page.clock.runFor(1000);
  await expect(advCount(page)).toHaveText('8 comparisons');
  await expect(said(page)).toHaveText(START);
  await btn(page, 'Pause').click();
  await expect(said(page)).toHaveText(/^Paused after 8 comparisons\. Place \d+ or place \d+\? /);
  await page.clock.runFor(2000);
  await expect(advCount(page)).toHaveText('8 comparisons');
  await btn(page, 'Skip to the end').click();
  await expect(advCount(page)).toHaveText('118 comparisons');
  expect((await shown(page)).map(Number)).toEqual(AC3);
  await expect(place(page, 19)).toHaveClass(/late/);
  expect(await place(page, 19).evaluate((e) => getComputedStyle(e).borderTopStyle)).toBe('dashed');
  await expect(page.locator('.adv-late')).toHaveText(NEVER);
  // The star the card carries also leads the line that explains it.
  expect(await page.locator('.adv-never').evaluate((e) => getComputedStyle(e, '::before').content)).toBe('"* "');
  expect(await place(page, 19).locator('.adv-value').evaluate((e) => getComputedStyle(e, '::after').content)).toBe('"*"');
  await expect(page.getByText(WROTE, { exact: true })).toBeVisible();
  await expect(said(page)).toHaveText(`The sort is done: 118 comparisons. ${NEVER} ${WROTE}`);
  await expect(page.locator('#adv-end')).toBeFocused();
  await btn(page, 'Start again').click();
  await expect(advCount(page)).toHaveText('0 comparisons');
  expect(await shown(page)).toEqual(new Array(20).fill('?'));
  await expect(btn(page, 'Use these cards')).toBeHidden();
  // Play to the end on the clock: it stops there, and the focus goes from Pause to the end's lines.
  await btn(page, 'Play').click();
  await page.clock.runFor(250 * 118);
  await expect(advCount(page)).toHaveText('118 comparisons');
  await expect(btn(page, 'Play')).toBeDisabled();
  await expect(page.locator('#adv-end')).toBeFocused();
  await expect(said(page)).toHaveText(`The sort is done: 118 comparisons. ${NEVER} ${WROTE}`);
});

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
  test(`AC-26 with prefers-reduced-motion: ${reducedMotion}, ${reducedMotion === 'reduce' ? 'nothing animates' : 'the compared places lift'}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.goto('/#/adversary');
    await btn(page, 'Next comparison').click();
    const style = await place(page, 1).evaluate((e) => {
      const s = getComputedStyle(e);
      return { duration: s.transitionDuration, transform: s.transform, animation: s.animationName };
    });
    expect(style.animation).toBe('none');
    if (reducedMotion === 'reduce') expect(style).toEqual({ duration: '0s', transform: 'none', animation: 'none' });
    else {
      expect(style.duration).toBe('0.15s');
      expect(style.transform).not.toBe('none');
    }
  });
}

test('AC-27 "Use these cards": 118 and the line; the best stays 68 until a swap (103, S3-1); Undo puts back', async ({ page }) => {
  await page.goto('/#/adversary');
  await btn(page, 'Skip to the end').click();
  await btn(page, 'Use these cards').click();
  await expect(page.locator('#count')).toHaveText('118 comparisons');
  expect(new URL(page.url()).hash).toBe('#/');
  expect(await values(page)).toEqual(AC3);
  await expect(page.locator('#note')).toHaveText(NOTE);
  await expect(page.locator('.best-value')).toHaveText('Your best: 68');
  await card(page, 1).click();
  await card(page, 2).click();
  await expect(page.locator('#count')).toHaveText('103 comparisons');
  await expect(page.locator('.best-value')).toHaveText('Your best: 103');
  // Emptied, its room kept until the next screen, so the cards do not move (R2.1-3).
  await expect(page.locator('#note')).toHaveText('');
  await btn(page, 'Undo').click();
  expect(await values(page)).toEqual(AC3);
  await btn(page, 'Undo').click();
  expect(await values(page)).toEqual(sorted);
  await expect(page.locator('.best-value')).toHaveText('Your best: 103');
  // Again, and the swap that beats it: places 1 and 19 make 127; a reload keeps it.
  await page.getByRole('link', { name: 'Watch the adversary' }).click();
  await btn(page, 'Skip to the end').click();
  await btn(page, 'Use these cards').click();
  await expect(page.locator('#count')).toHaveText('118 comparisons');
  await card(page, 1).click();
  await card(page, 19).click();
  await expect(page.locator('#count')).toHaveText('127 comparisons');
  await expect(page.locator('.best-value')).toHaveText('Your best: 127');
  await page.reload();
  await expect(page.locator('.best-value')).toHaveText('Your best: 127');
});

test.describe('at 375 px', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true });
  test('the adversary\'s page: five places a row, nothing scrolls sideways, every button at least 44 px', async ({ page }) => {
    await page.goto('/#/adversary');
    await btn(page, 'Skip to the end').click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    const [p1, p6] = [(await place(page, 1).boundingBox())!, (await place(page, 6).boundingBox())!];
    expect(p6.y).toBeGreaterThan(p1.y);
    expect(Math.round(p6.x)).toBe(Math.round(p1.x));
    expect(p1.width).toBeGreaterThanOrEqual(44);
    for (const name of ['Next comparison', 'Play', 'Skip to the end', 'Start again', 'Use these cards']) {
      const box = (await btn(page, name).boundingBox())!;
      expect(box.height, name).toBeGreaterThanOrEqual(44);
      expect(box.width, name).toBeGreaterThanOrEqual(44);
    }
    await btn(page, 'Use these cards').tap();
    await expect(page.locator('#count')).toHaveText('118 comparisons');
  });
});

test('R2.1-2 Copy link, then a change, then the clipboard answers: nothing is reported', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { settle: (ok: boolean) => void };
    navigator.clipboard.writeText = () =>
      new Promise<void>((resolve, reject) => {
        w.settle = (ok) => (ok ? resolve() : reject(new DOMException('denied', 'NotAllowedError')));
      });
  });
  for (const ok of [true, false]) {
    await page.reload();
    await btn(page, 'Copy link').click();
    // A swap is always a change of the cards, whatever the last loop left.
    await card(page, 1).click();
    await card(page, 2).click();
    await page.evaluate((yes) => (window as unknown as { settle: (ok: boolean) => void }).settle(yes), ok);
    // The answer has been handled once a task has run after it.
    await page.evaluate(() => new Promise((r) => setTimeout(r, 0)));
    await expect(page.locator('#copy-status')).toHaveText('');
    await expect(page.getByLabel('Link to these cards')).toBeHidden();
  }
  // The nearest case: no change, and the answer reports.
  await page.reload();
  await btn(page, 'Copy link').click();
  await page.evaluate(() => (window as unknown as { settle: (ok: boolean) => void }).settle(true));
  await expect(page.locator('#copy-status')).toHaveText('Link copied');
});

test('R3.1-1 a held Enter at the end stays on the end; Tab then Enter uses the cards', async ({ page }) => {
  const holdEnter = async (times: number) => {
    for (let k = 0; k < times; k++) await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
  };
  const before = await page.evaluate(() => localStorage.getItem('wcw.cards'));
  await page.goto('/#/adversary');
  // The nearest case the old code got right: a held Enter on "Next comparison" in the run steps once a press.
  await btn(page, 'Next comparison').focus();
  await holdEnter(5);
  await expect(advCount(page)).toHaveText('5 comparisons');
  // The case named, from "Skip to the end".
  await btn(page, 'Skip to the end').focus();
  await holdEnter(4);
  await expect(advCount(page)).toHaveText('118 comparisons');
  expect(new URL(page.url()).hash).toBe('#/adversary');
  await expect(page.getByText(WROTE, { exact: true })).toBeVisible();
  await expect(page.locator('#adv-end')).toBeFocused();
  expect(await page.evaluate(() => localStorage.getItem('wcw.cards'))).toBe(before);
  // And from "Next comparison" at comparison 117.
  await btn(page, 'Start again').click();
  await page.evaluate(() => {
    const next = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Next comparison')!;
    for (let k = 0; k < 117; k++) next.click();
  });
  await expect(advCount(page)).toHaveText('117 comparisons');
  await btn(page, 'Next comparison').focus();
  await holdEnter(4);
  await expect(advCount(page)).toHaveText('118 comparisons');
  expect(new URL(page.url()).hash).toBe('#/adversary');
  await expect(page.locator('#adv-end')).toBeFocused();
  expect(await page.evaluate(() => localStorage.getItem('wcw.cards'))).toBe(before);
  // The keyboard still reaches the button: Tab, then Enter.
  await page.keyboard.press('Tab');
  await expect(btn(page, 'Use these cards')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#count')).toHaveText('118 comparisons');
  expect(new URL(page.url()).hash).toBe('#/');
});

test('the milestone 3 flow requests nothing outside its own origin', async ({ page, baseURL }) => {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.getByRole('link', { name: 'Watch the adversary' }).click();
  await btn(page, 'Next comparison').click();
  await btn(page, 'Skip to the end').click();
  await btn(page, 'Use these cards').click();
  await card(page, 1).click();
  await card(page, 19).click();
  await expect(page.locator('#count')).toHaveText('127 comparisons');
  const origin = new URL(baseURL!).origin;
  expect(requests.filter((u) => !u.startsWith('data:') && new URL(u).origin !== origin)).toEqual([]);
});
