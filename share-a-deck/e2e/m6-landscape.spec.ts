/**
 * AC-90 (CR-3) in Chromium, against `vite preview` built without Supabase env: the round of the starter deck "Animals"
 * on a phone turned to landscape, at 667 x 375, 667 x 320 and 568 x 320, with the screen turned each way (angles 90
 * and 270, through Chromium's emulated orientation) and with the rotation lock on (angle 0 in a landscape window, D-150).
 * On the countdown, the play screen with buttons only and with tilt on, the tilt's cover for Correct and for Pass,
 * and the paused screen: the named elements lie inside the window, the page does not scroll either way, and Correct
 * and Pass are at least 44 x 44 px. The deck's longest word ("Crocodile") is on the card, at text size Large. A
 * stand-in for the deploy's footer is added after #app, as on the live page. The portrait sizes are checked at the end:
 * nothing changes there (AC-5, AC-76).
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const starters = JSON.parse(readFileSync('src/data/starters.json', 'utf8')) as { decks: { id: string; cards: { t: string }[] }[] };
const ANIMALS = starters.decks.find((d) => d.id === 'animals')!.cards.map((c) => c.t);
const LONGEST = ANIMALS.reduce((a, b) => (Array.from(b).length > Array.from(a).length ? b : a));

const SIZES = [
  { width: 667, height: 375 },
  { width: 667, height: 320 },
  { width: 568, height: 320 },
];
const TURNS = [
  { name: 'turned left (angle 90)', type: 'landscapePrimary', angle: 90 },
  { name: 'turned right (angle 270)', type: 'landscapeSecondary', angle: 270 },
  { name: 'rotation lock on (angle 0)', type: 'portraitPrimary', angle: 0 },
] as const;

test.use({ permissions: ['accelerometer', 'gyroscope', 'magnetometer'] });

async function orient(page: Page, beta: number, gamma = 0) {
  await page.evaluate(([b, g]) => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: b, gamma: g })), [beta, gamma]);
}
async function hide(page: Page, hidden: boolean) {
  await page.evaluate((h) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}

/** The window's size and Chromium's emulated screen orientation (what `screen.orientation.angle` reads). */
async function turnPage(page: Page, size: { width: number; height: number }, turn: (typeof TURNS)[number]) {
  await page.setViewportSize(size);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: 1, mobile: false, screenOrientation: { type: turn.type, angle: turn.angle } });
  expect(await page.evaluate(() => screen.orientation.angle)).toBe(turn.angle);
}

/** AC-90's measure: scrolled to 0 and still 0, each element inside the window, no scroll either way. */
async function fits(page: Page, what: string, selectors: string[]) {
  const m = await page.evaluate((sels) => {
    window.scrollTo(0, 0);
    const box = (sel: string) => {
      const e = document.querySelector(sel);
      if (!e || !(e as HTMLElement).getClientRects().length) return { sel, missing: true };
      const r = e.getBoundingClientRect();
      return { sel, missing: false, left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    return {
      scrollX: window.scrollX,
      scrollY: window.scrollY,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      boxes: sels.map(box),
    };
  }, selectors);
  const where = `${what} ${m.innerWidth}x${m.innerHeight}`;
  expect(m.scrollX, where).toBe(0);
  expect(m.scrollY, where).toBe(0);
  expect(m.scrollWidth, `${where} scrollWidth`).toBeLessThanOrEqual(m.innerWidth);
  expect(m.scrollHeight, `${where} scrollHeight`).toBeLessThanOrEqual(m.innerHeight);
  for (const b of m.boxes) {
    expect(b.missing, `${where} ${b.sel}`).toBe(false);
    if (b.missing) continue;
    expect(b.left!, `${where} ${b.sel} left`).toBeGreaterThanOrEqual(0);
    expect(b.top!, `${where} ${b.sel} top`).toBeGreaterThanOrEqual(0);
    expect(b.right!, `${where} ${b.sel} right`).toBeLessThanOrEqual(m.innerWidth);
    expect(b.bottom!, `${where} ${b.sel} bottom`).toBeLessThanOrEqual(m.innerHeight);
    if (b.sel === 'main .answer-buttons .correct' || b.sel === 'main .answer-buttons .pass') {
      expect(b.width!, `${where} ${b.sel} width`).toBeGreaterThanOrEqual(44);
      expect(b.height!, `${where} ${b.sel} height`).toBeGreaterThanOrEqual(44);
    }
  }
}

const PLAY = ['.word', '.round-status', 'main .answer-buttons .correct', 'main .answer-buttons .pass'];

/** Presses Correct until the deck's longest word is on the card, then lets the button's band go. */
async function toLongest(page: Page) {
  for (let i = 0; i < ANIMALS.length && (await page.locator('.word').textContent()) !== LONGEST; i++) {
    await page.locator('main .answer-buttons .correct').click();
  }
  await expect(page.locator('.word')).toHaveText(LONGEST);
  await page.clock.runFor(700);
  await expect(page.locator('.word-card .feedback')).toBeHidden();
}

for (const size of SIZES) {
  for (const turn of TURNS) {
    test(`AC-90: ${size.width} x ${size.height}, ${turn.name}: countdown, play, tilt on, both covers and the pause fit`, async ({ page }) => {
      await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => document.body.append(Object.assign(document.createElement('footer'), { id: 'fake-footer', textContent: 'A footer the deploy adds' }))));
      await page.clock.install();
      await turnPage(page, size, turn);
      await page.goto('/#/');
      await page.goto('/#/starter/animals/phone');
      await page.clock.pauseAt(Date.now() + 10_000);
      await expect(page.getByRole('button', { name: 'Start round' })).toBeVisible();

      // (a) and (b): buttons only.
      await page.getByRole('button', { name: 'Start round' }).click();
      await fits(page, '(a) countdown', ['.countdown']);
      await expect(page.locator('#fake-footer')).toBeHidden();
      await page.clock.runFor(3000);
      await toLongest(page);
      await expect(page.locator('.word')).toHaveClass(/size-large/);
      await fits(page, '(b) play, buttons only', PLAY);
      // (e) the pause, and every button it offers.
      await hide(page, true);
      await expect(page.locator('.paused')).toHaveText('Paused');
      const pausedButtons = await page.locator('main button').count();
      expect(pausedButtons).toBeGreaterThan(0);
      await fits(page, '(e) paused', ['.paused', 'main .actions button']);
      for (let i = 0; i < pausedButtons; i++) {
        const b = await page.locator('main button').nth(i).boundingBox();
        expect(b!.y + b!.height, `paused button ${i}`).toBeLessThanOrEqual(size.height);
        expect(b!.x + b!.width, `paused button ${i}`).toBeLessThanOrEqual(size.width);
        expect(b!.x).toBeGreaterThanOrEqual(0);
        expect(b!.y).toBeGreaterThanOrEqual(0);
      }
      await hide(page, false);
      await page.getByRole('button', { name: 'Resume' }).click();
      await page.clock.runFor(60_000);
      await expect(page.getByText('Time is up', { exact: true })).toBeVisible();
      // The results bring the bar back.
      await expect(page.locator('.top-bar')).toBeVisible();

      // (c) and (d): tilt on.
      await page.goto('/#/');
      await page.goto('/#/starter/animals/phone');
      await page.getByRole('button', { name: 'Turn on tilt' }).click();
      await expect(page.locator('.tilt-words')).toHaveText('Tilt is on. Hold the phone to your forehead.');
      await orient(page, 90);
      await page.getByRole('button', { name: 'Start round' }).click();
      await fits(page, '(a) countdown, tilt on', ['.countdown']);
      await page.clock.runFor(3000);
      await orient(page, 90);
      await toLongest(page);
      await fits(page, '(c) play, tilt on', [...PLAY, '.tilt-toggle']);
      // The covers hide the word, so they need no particular card; a fresh round has two cards left for them whatever
      // the shuffle (the longest word can be the deck's last card).
      await page.goto('/#/');
      await page.goto('/#/starter/animals/phone');
      // The page remembers that tilt was on last time; it is turned on again by its button, inside a press (AC-23).
      await page.getByRole('button', { name: 'Turn on tilt' }).click();
      await expect(page.locator('.tilt-words')).toHaveText('Tilt is on. Hold the phone to your forehead.');
      await orient(page, 90);
      await page.getByRole('button', { name: 'Start round' }).click();
      await page.clock.runFor(3000);
      await orient(page, 90);
      await expect(page.locator('.word')).toBeVisible();
      for (const [beta, words] of [
        [140, 'Correct'],
        [40, 'Pass'],
      ] as const) {
        for (let i = 0; i < 4; i++) await orient(page, beta + i);
        await expect(page.locator('.word-card .feedback')).toHaveText(words);
        await page.clock.runFor(350);
        await expect(page.locator('.word-card .feedback')).toBeVisible();
        await fits(page, `(d) cover ${words}`, ['.word-card .feedback', '.word-card .feedback svg', '.word-card .feedback span', '.round-status']);
        await page.clock.runFor(350);
        await expect(page.locator('.word-card .feedback')).toBeHidden();
        await orient(page, 90);
      }
      await hide(page, true);
      await fits(page, '(e) paused, tilt on', ['.paused', 'main .actions button']);
    });
  }
}

test('AC-90: the portrait round at 375 x 667 and 320 x 568 keeps its layout (bar shown, buttons below the card)', async ({ page }) => {
  await page.clock.install();
  for (const size of [
    { width: 375, height: 667 },
    { width: 320, height: 568 },
  ]) {
    await page.setViewportSize(size);
    await page.goto('/#/');
    await page.goto('/#/starter/animals/phone');
    await page.getByRole('button', { name: 'Start round' }).click();
    await page.clock.runFor(3000);
    await expect(page.locator('.top-bar')).toBeVisible();
    const card = (await page.locator('.word-card').boundingBox())!;
    const correct = (await page.locator('main .answer-buttons .correct').boundingBox())!;
    expect(correct.y, `${size.width}`).toBeGreaterThan(card.y + card.height - 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  }
});
