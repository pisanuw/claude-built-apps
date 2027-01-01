/**
 * The look (the design of January 2027), in a real browser: the page's own book face and what shows without it, both
 * bet buttons in the first screen of a small phone for the 300 programs of 60 days, the sign-in panel on a narrow one, the jars under the card after the bet, axe on
 * the states the other specs do not scan, the keyboard's ring on a stake, high contrast, and paper.
 */
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { Puzzle } from '../src/core/bank';
import { dayNumber, todaysFive } from '../src/core/day';
import { test, expect } from './fixtures';
import { asAdmin, fakeApi, signedIn } from './fake-api';

const BANK = JSON.parse(readFileSync('src/data/bank.json', 'utf8')) as Puzzle[];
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
  expect(await page.evaluate(() => [...document.fonts].filter((f) => f.family.includes('SIL')).map((f) => `${f.family.replace(/"/g, '')} ${f.weight} ${f.status}`).sort())).toEqual(['Charis SIL 400 loaded', 'Charis SIL 700 loaded']);
  const faces = await page.locator('header h1, .menu a, main *:not(svg, svg *, [type="radio"])').evaluateAll((els) => [...new Set(els.map((e) => getComputedStyle(e).fontFamily.split(',')[0].replace(/"/g, '')))]);
  expect(faces).toEqual(['Charis SIL']);
});

/**
 * R196.1-2: today's set on day `d` from 20 January, with the player on program `i` after `i` bets: each won at 10, or
 * each lost at 50, so that from the third program on "The house lends you 10 chips." takes a line too.
 */
async function openAt(page: Page, d: number, i: number, lost = false) {
  const at = START + d * DAY;
  const day = dayNumber(at);
  const set = todaysFive(BANK, day);
  const bets = set.slice(0, i).map((p) => {
    const truth = p.verdict === 'stops' ? 'stops' : 'forever';
    const side = lost ? (truth === 'stops' ? 'forever' : 'stops') : truth;
    return { id: p.id, side, stake: lost ? 50 : 10, bonus: null, correct: !lost, bonusCorrect: null, chipsDelta: lost ? -50 : 10, at: new Date(at - 60_000).toISOString() };
  });
  await page.clock.setFixedTime(new Date(at));
  await page.evaluate((r) => localStorage.setItem('wis.day.guest', JSON.stringify(r)), { v: 1, owner: 'guest', day, ids: set.map((p) => p.id), bets, at: i });
  await page.goto(`/?day=${d}-${i}${lost ? '-lost' : ''}`);
  await expect(page.locator('#program-heading')).toHaveText(`Program ${i + 1} of 5`);
  await page.evaluate(() => document.fonts.ready);
}

// On how many of the 60 days, for each of the day's five programs, a bet button may end below the first screen: with
// the page's own face never; with a wide face in its place no more often than in the design before this one.
for (const [width, height, font, most] of [
  [375, 667, null, [0, 0, 0, 0, 0]],
  [360, 640, null, [0, 0, 0, 0, 0]],
  [360, 640, 'DejaVu Serif', [0, 4, 35, 35, 27]],
  [360, 640, 'DejaVu Sans', [0, 4, 35, 34, 27]],
] as const) {
  test(`${width} x ${height}, ${font ?? "the page's own face"}: both bet buttons are in the first screen, all five programs of each of 60 days`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width, height });
    if (font) {
      await page.route('**/fonts/*.woff2', (r) => r.abort());
      await page.addInitScript((f) => {
        addEventListener('DOMContentLoaded', () => {
          const style = document.createElement('style');
          style.textContent = `body { font-family: '${f}' !important; }`;
          document.head.append(style);
        });
      }, font);
    }
    await page.goto('/');
    const won = [0, 1, 2, 3, 4].map((i) => ({ i, n: 0 }));
    for (let d = 0; d < 60; d++)
      for (const c of won) {
        await openAt(page, d, c.i);
        const never = await box(page, '.sides button:last-child');
        if (never.y + never.height > height) c.n++;
        expect(await sideways(page), `day ${d}, program ${c.i + 1}`).toBeLessThanOrEqual(0);
      }
    won.forEach((c) => expect(c.n, `program ${c.i + 1}`).toBeLessThanOrEqual(most[c.i]));
  });
}

test('375 x 667, after two lost bets of 50: the house\'s line costs the first screen at most one program of a hundred', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/');
  let below = 0;
  for (let d = 0; d < 60; d++)
    for (const i of [2, 3, 4]) {
      await openAt(page, d, i, true);
      await expect(page.locator('.loan')).toBeVisible();
      const never = await box(page, '.sides button:last-child');
      if (never.y + never.height > 667) below++;
    }
  expect(below).toBeLessThanOrEqual(1);
});

/** R196.1-1: the panel whole on the screen, and each of its controls inside it. */
async function panelIsWhole(page: Page, where: string) {
  const width = page.viewportSize()!.width;
  const edges = await page.locator('.hw-signin-panel').evaluate((p) =>
    [p, ...p.querySelectorAll('input, button, summary, p')]
      .map((e) => ({ what: e.textContent?.trim().slice(0, 30) || e.tagName, r: e.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 1)
      .map(({ what, r }) => ({ what, left: r.left, right: r.right })),
  );
  expect(edges.length, where).toBeGreaterThan(1);
  for (const e of edges) {
    expect(e.left, `${where}: ${e.what}`).toBeGreaterThanOrEqual(0);
    expect(e.right, `${where}: ${e.what}`).toBeLessThanOrEqual(width);
  }
}

const NARROW = [
  [320, 16],
  [334, 16],
  [360, 16],
  [375, 16],
  [360, 20],
  [375, 20],
] as const;

test('the sign-in panel is whole on a narrow phone and with larger text, signed out', async ({ page }) => {
  await fakeApi(page);
  for (const [width, root] of NARROW) {
    await page.setViewportSize({ width, height: 667 });
    await open(page, `/?${width}-${root}`);
    await page.addStyleTag({ content: `html { font-size: ${root}px; }` });
    await page.getByRole('button', { name: 'Email code' }).click();
    await expect(page.locator('.hw-signin-panel input[type="email"]')).toBeVisible();
    await panelIsWhole(page, `${width} px, root ${root} px`);
  }
});

test('the account panel is whole on a narrow phone and with larger text, "Delete my account" open', async ({ page }) => {
  await fakeApi(page);
  await signedIn(page);
  for (const [width, root] of NARROW) {
    await page.setViewportSize({ width, height: 667 });
    await open(page, `/?${width}-${root}`);
    await page.addStyleTag({ content: `html { font-size: ${root}px; }` });
    await expect(page.locator('#signin')).toContainText('Sign out');
    await page.locator('#signin .hw-signin-button').first().click();
    const row = page.locator('.hw-signin-panel .hw-account-delete summary');
    await expect(row).toHaveText('Delete my account');
    await panelIsWhole(page, `${width} px, root ${root} px`);
    await row.click();
    await panelIsWhole(page, `${width} px, root ${root} px, the deletion open`);
  }
});

test('768 to 1000 px: the stakes end where the bet buttons end, also with a wide serif', async ({ page }) => {
  for (const font of [null, 'DejaVu Serif'])
    for (const width of [768, 782, 796, 812, 1000]) {
      await page.setViewportSize({ width, height: 900 });
      await page.clock.setFixedTime(new Date(Date.UTC(2027, 0, 26, 10)));
      await open(page, `/?${width}`);
      if (font) await page.addStyleTag({ content: `body { font-family: '${font}' !important; }` });
      await expect(page.locator('.jar-value')).toHaveText(/^\d\d$/);
      const [stake, side] = [await box(page, '.stake-option:last-child'), await box(page, '.sides button:last-child')];
      expect(stake.x + stake.width, `${width} px, ${font}`).toBeLessThanOrEqual(side.x + side.width + 0.5);
      // Nor does a table as tall as its card draw the buttons taller (a wide face may take two lines for "It never stops").
      expect(side.height, `${width} px, ${font}`).toBeLessThan(font ? 68 : 54);
    }
});

test('the font arriving late moves the page little, and the admin table keeps its dates whole', async ({ page }) => {
  await page.route('**/fonts/*.woff2', async (r) => {
    await page.waitForFunction(() => document.querySelector('.sides') !== null);
    await page.evaluate(() => new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f))));
    await r.continue();
  });
  await page.addInitScript(() => {
    const w = window as unknown as { shift: number };
    w.shift = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as (PerformanceEntry & { value: number })[]) w.shift += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
  });
  for (const width of [360, 412, 430]) {
    await page.setViewportSize({ width, height: 800 });
    await open(page, `/?${width}`);
    await page.evaluate(() => new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f))));
    expect(await page.evaluate(() => (window as unknown as { shift: number }).shift), `${width} px`).toBeLessThanOrEqual(0.1);
  }
  await page.unroute('**/fonts/*.woff2');
  await fakeApi(page);
  await asAdmin(page);
  await signedIn(page);
  await page.setViewportSize({ width: 375, height: 667 });
  await open(page, '/?admin#/admin');
  await expect(page.locator('.admin-people')).toBeVisible();
  const heading = await page.locator('.admin-people thead tr').evaluate((e) => e.getBoundingClientRect().height);
  expect(heading).toBeLessThan(45);
  expect(await sideways(page)).toBeLessThanOrEqual(0);
});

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
