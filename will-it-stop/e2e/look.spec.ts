/**
 * The look (the design of January 2027), in a real browser: the page's own book face and what shows without it, both
 * bet buttons in the first screen of a small phone on each of 60 days, the jars under the card after the bet, axe on
 * the states the other specs do not scan, the keyboard's ring on a stake, high contrast, and paper.
 */
import type { Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './fixtures';
import { asAdmin, fakeApi, signedIn } from './fake-api';

const DAY = 86_400_000;
const START = Date.UTC(2027, 0, 20, 10);

async function open(page: Page, path = '/') {
  await page.goto(path);
  await expect(page.locator('main h2').first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

async function toResult(page: Page) {
  await page.getByRole('button', { name: 'It stops', exact: true }).click();
  await page.getByRole('button', { name: 'Just run it', exact: true }).click();
  const skip = page.getByRole('button', { name: 'Skip to the result' });
  await expect(skip.or(page.locator('.result'))).toBeVisible();
  if (await skip.isVisible()) await skip.click().catch(() => undefined);
  await expect(page.locator('.result')).toBeVisible();
}

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const box = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;
const problems = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);

test('the lettering is the page\'s own: both weights load from its address, and every word of the game uses them', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => r.resourceType() === 'font' && asked.push(new URL(r.url()).pathname));
  await open(page);
  expect(new Set(asked)).toEqual(new Set(['/fonts/charis-sil-latin-400-normal.woff2', '/fonts/charis-sil-latin-700-normal.woff2']));
  expect(await page.evaluate(() => [...document.fonts].map((f) => `${f.family.replace(/"/g, '')} ${f.weight} ${f.status}`).sort())).toEqual(['Charis SIL 400 loaded', 'Charis SIL 700 loaded']);
  const faces = await page.locator('header h1, .menu a, main *:not(svg, svg *, [type="radio"])').evaluateAll((els) => [...new Set(els.map((e) => getComputedStyle(e).fontFamily.split(',')[0].replace(/"/g, '')))]);
  expect(faces).toEqual(['Charis SIL']);
});

for (const [what, font] of [
  ['its own face', null],
  ['a wide serif in its place', 'DejaVu Serif'],
  ['a wide sans in its place', 'DejaVu Sans'],
] as const) {
  test(`360 x 640, ${what}: both bet buttons are in the first screen on each of 60 days, and nothing scrolls sideways`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 360, height: 640 });
    if (font) await page.route('**/fonts/*.woff2', (r) => r.abort());
    for (let d = 0; d < 60; d++) {
      await page.clock.setFixedTime(new Date(START + d * DAY));
      await open(page, `/?day=${d}`);
      if (font) await page.addStyleTag({ content: `body { font-family: '${font}' !important; }` });
      const never = await box(page, '.sides button:last-child');
      expect(never.y + never.height, `day ${d}`).toBeLessThanOrEqual(640);
      expect(await sideways(page), `day ${d}`).toBeLessThanOrEqual(0);
    }
  });
}

test('1280 and 768 px: after the bet the jars stand under the card and the result beside both; on a phone one follows the other', async ({ page }) => {
  await page.clock.setFixedTime(new Date(START));
  for (const width of [1280, 768, 375]) {
    await page.setViewportSize({ width, height: 800 });
    await open(page);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await toResult(page);
    const [card, table, result] = [await box(page, '.card'), await box(page, '.table'), await box(page, '.result')];
    expect(table.y).toBeGreaterThanOrEqual(card.y + card.height);
    expect(Math.abs(table.x - card.x)).toBeLessThan(1);
    if (width > 375) {
      expect(result.x).toBeGreaterThan(card.x + card.width);
      expect(Math.abs(result.y - card.y)).toBeLessThan(1);
    } else expect(result.y).toBeGreaterThanOrEqual(table.y + table.height);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
  }
});

test('768 and 1000 px: a 13-digit number stays on the table', async ({ page }) => {
  for (const width of [768, 1000]) {
    await page.setViewportSize({ width, height: 800 });
    await open(page, '/?w=' + width + '#/c/1.1.re0.oxr');
    await page.getByRole('button', { name: 'It stops', exact: true }).click();
    await page.getByRole('button', { name: 'Skip to the result' }).click();
    await expect(page.locator('.jar-value')).toContainText('1,099,511,627,776');
    const right = await page.locator('.jar-value').evaluate((e) => {
      const r = document.createRange();
      r.selectNodeContents(e);
      return r.getBoundingClientRect().right;
    });
    const table = await box(page, '.table');
    expect(right).toBeLessThanOrEqual(table.x + table.width);
  }
});

for (const theme of ['light', 'dark'] as const) {
  test(`axe, ${theme}, 375 and 1280 px: the first turn, the check, the day card, the record, the deletion question, "Why?" answered, the admin panel`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    for (const width of [375, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      const clean = async (what: string) => {
        expect(await problems(page), `${what} at ${width}`).toEqual([]);
        expect(await sideways(page), `${what} at ${width}`).toBeLessThanOrEqual(0);
      };
      await open(page, `/?${width}`);
      await page.evaluate(() => localStorage.clear());
      await page.reload();
      await page.getByRole('button', { name: 'Show the first turn' }).click();
      await clean('the first turn');
      for (let i = 0; i < 5; i++) {
        await toResult(page);
        if (i === 0) {
          await page.getByRole('button', { name: 'Check it yourself' }).click();
          await clean('the check');
        }
        if (i < 4) await page.locator('.next').click();
      }
      await expect(page.locator('.day-card')).toBeVisible();
      await clean('the day card');
      await open(page, `/?${width}#/stats`);
      await page.getByRole('button', { name: 'Delete my history' }).click();
      await clean('the record and the deletion question');
      await open(page, `/?${width}#/why`);
      await page.locator('.side').first().click();
      await clean('"Why?" answered');
    }
    await fakeApi(page);
    await asAdmin(page);
    await signedIn(page);
    await open(page, '/?admin#/admin');
    await expect(page.locator('.admin-people')).toBeVisible();
    expect(await problems(page)).toEqual([]);
  });
}

test('by keyboard: the stake, the sides and the links show the ring, and the arrows move the stake', async ({ page }) => {
  await open(page);
  await page.locator('.stake-option input').first().focus();
  await page.keyboard.press('ArrowRight');
  const stake = page.locator('.stake-option input[value="25"]');
  await expect(stake).toBeFocused();
  await expect(stake).toBeChecked();
  for (let i = 0; i < 3; i++) {
    const ring = await page.evaluate(() => {
      const s = getComputedStyle(document.activeElement!);
      return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) };
    });
    expect(ring.style).toBe('solid');
    expect(ring.width).toBeGreaterThanOrEqual(3);
    await page.keyboard.press('Tab');
  }
});

test('high contrast: the stakes are the device\'s own radio buttons, and the table keeps an edge', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await open(page);
  expect(await page.locator('.stake-option input').first().evaluate((e) => getComputedStyle(e).appearance)).toBe('auto');
  expect(await page.locator('.table').evaluate((e) => getComputedStyle(e).borderTopWidth)).toBe('1px');
});

test('on paper, from a dark page: the light colours, dark words on every button, no theme switch', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await open(page);
  await page.emulateMedia({ colorScheme: 'dark', media: 'print' });
  const inks = await page.locator('body, .sides button, .stake-option, .program').evaluateAll((els) => [...new Set(els.map((e) => getComputedStyle(e).color))]);
  expect(inks).toEqual(['rgb(24, 32, 28)']);
  const fills = await page.locator('.sides button, .stake-option').evaluateAll((els) => [...new Set(els.map((e) => getComputedStyle(e).backgroundColor))]);
  expect(fills, 'readable also when the browser prints fills').toEqual(['rgb(255, 255, 255)']);
  await expect(page.locator('hw-theme-toggle')).toBeHidden();
});

test('with reduced motion nothing moves: no transition on a button', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  expect(await page.locator('.sides button').first().evaluate((e) => getComputedStyle(e).transitionDuration)).toMatch(/^0s/);
});
