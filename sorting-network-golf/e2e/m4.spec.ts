// Milestone 4 in a real browser: "Copy link" (AC-29, AC-30), their card (AC-31), links that are not a card
// (AC-32), the events with the deploy's tag (AC-33), and the findings carried from milestone 3 (R3.1-5,
// R3.2-2, R3.2-3, R3.2-5).
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const KEY = 'sng.progress.v1';
const FIXTURE_4 = '12 34 13 24 23';
const CARD = '#/card/v1/2-12~4-1234132423';

const wire = (page: Page, w: number) => page.getByRole('button', { name: `Wire ${w}`, exact: true });
const network = (page: Page) =>
  page.locator('[data-comparator]').evaluateAll((els) => els.map((e) => e.getAttribute('data-comparator')).join(' '));
const removeButton = (page: Page, i: number) => page.locator('.comparator-row button').nth(i);
const stored = (page: Page) => page.evaluate((k) => localStorage.getItem(k), KEY);
const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const copyButton = (page: Page) => page.getByRole('button', { name: 'Copy link', exact: true });
const holeButton = (page: Page, hole: number, wires: number) => page.getByRole('button', { name: new RegExp(`^Hole ${hole}, ${wires} wires`) });

async function addAll(page: Page, text: string, tap = false) {
  for (const p of text.split(' ').filter(Boolean)) {
    for (const d of p) {
      if (tap) await wire(page, Number(d)).tap();
      else await wire(page, Number(d)).click();
    }
  }
}

/** Solves hole 1 (12) and hole 3 (12 34 13 24 23), as AC-29 and AC-30 say. */
async function solveOneAndThree(page: Page) {
  await page.goto('/#/hole/1');
  await addAll(page, '12');
  await holeButton(page, 3, 4).click();
  await addAll(page, FIXTURE_4);
  await expect(page.locator('.scorecard .totals')).toHaveText('2 of 7 holes, at par');
}

/** The rows of the table on the page. */
const rows = (page: Page) => page.locator('table tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.children].map((c) => c.textContent)));

test.describe('"Copy link" (AC-29, AC-30)', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

  test('with no solved hole the button is disabled beside its reason; with holes 1 and 3 the clipboard holds the text and the link', async ({ page, baseURL }) => {
    await page.goto('/#/hole/3');
    await expect(copyButton(page)).toBeDisabled();
    await expect(page.locator('.share-note')).toHaveText('Solve a hole to share your card.');
    await expect(page.locator('.share-note')).toBeVisible();
    await solveOneAndThree(page);
    await expect(copyButton(page)).toBeEnabled();
    await expect(page.locator('.share-note')).toBeHidden();
    await copyButton(page).click();
    await expect(page.locator('.copy-status')).toHaveText('Link copied.');
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text).toBe(`Sorting Network Golf: 2 of 7 holes, at par ${baseURL}/#/card/v1/2-12~4-1234132423`);
    // The link opens their card in a new page.
    const friend = await page.context().newPage();
    await friend.goto(text.split(' ').pop()!);
    await expect(heading(friend)).toHaveText('Their card');
    await expect(friend.locator('.totals')).toHaveText('2 of 7 holes, at par');
  });

  test('"3 over par" when the bests are over par', async ({ page }) => {
    await page.goto('/#/hole/1');
    await addAll(page, '12'); // par
    await holeButton(page, 3, 4).click();
    await addAll(page, '12 23 34 12 23 12'); // bubble sort: 6, par 5
    await holeButton(page, 4, 5).click();
    await addAll(page, '12 23 34 45 12 23 34 12 23 12'); // bubble sort: 10, par 9
    await holeButton(page, 5, 6).click();
    await addAll(page, '12 12 34 56 13 24 23 15 26 35 46 23 45'); // 13, par 12
    await expect(page.locator('.scorecard .totals')).toHaveText('4 of 7 holes, 3 over par');
    await copyButton(page).click();
    await expect(page.locator('.copy-status')).toHaveText('Link copied.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^Sorting Network Golf: 4 of 7 holes, 3 over par http/);
  });
});

test('a clipboard that refuses: a selected read-only field holds the same text (AC-30)', async ({ page, baseURL }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: () => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError')) },
      configurable: true,
    });
  });
  await solveOneAndThree(page);
  await copyButton(page).click();
  const field = page.getByLabel('The browser would not copy it. Copy this text and link:');
  await expect(field).toBeVisible();
  await expect(field).toBeFocused();
  const text = `Sorting Network Golf: 2 of 7 holes, at par ${baseURL}/#/card/v1/2-12~4-1234132423`;
  await expect(field).toHaveValue(text);
  await expect(field).toHaveAttribute('readonly', '');
  expect(await field.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, text.length]);
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(text);
});

test('R4.1-1: a clipboard that refuses, then Control+C in the field puts the text and the link on the clipboard', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  // The page's writeText refuses while `__refuse` is set; the test's own writes and reads use the real clipboard.
  await page.addInitScript(() => {
    const real = Clipboard.prototype.writeText;
    Clipboard.prototype.writeText = function (this: Clipboard, text: string) {
      return (window as unknown as { __refuse?: boolean }).__refuse
        ? Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError'))
        : real.call(this, text);
    };
  });
  await page.goto('/#/hole/1');
  await addAll(page, '12');
  await page.evaluate(async () => {
    await navigator.clipboard.writeText('SENTINEL');
    (window as unknown as { __refuse?: boolean }).__refuse = true;
  });
  await copyButton(page).click();
  const field = page.getByLabel('The browser would not copy it. Copy this text and link:');
  await expect(field).toBeFocused();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('SENTINEL');
  // The nearest case: part of the text copied is not reported as the link.
  await field.evaluate((el: HTMLInputElement) => el.setSelectionRange(0, 7));
  await page.keyboard.press('Control+C');
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('Sorting');
  await expect(page.locator('.copy-status')).toBeHidden();
  // The finding's case: the whole text, by Control+C.
  await field.evaluate((el: HTMLInputElement) => el.select());
  await page.keyboard.press('Control+C');
  const text = `Sorting Network Golf: 1 of 7 holes, at par ${baseURL}/#/card/v1/2-12`;
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(text);
  await expect(page.locator('.copy-status')).toHaveText('Link copied.');
  await expect(field).toBeVisible();
  await expect(field).toBeFocused();
  // Another form: Copy from the browser's edit command, again with the whole text.
  await page.evaluate(async () => {
    (window as unknown as { __refuse?: boolean }).__refuse = false;
    await navigator.clipboard.writeText('SENTINEL');
    (window as unknown as { __refuse?: boolean }).__refuse = true;
  });
  await field.evaluate((el: HTMLInputElement) => {
    el.select();
    document.execCommand('copy');
  });
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(text);
  await context.close();
});

test.describe('Observation 1 (acceptance/m4.md): a shown network scrolls in its own box, never the page', () => {
  // Hole 7 with 40 comparators: 21 times 1-2, then the 8-wire fixture (19).
  const long = `${'12'.repeat(21)}${'12 34 56 78 13 24 57 68 23 67 15 26 37 48 35 46 23 45 67'.replaceAll(' ', '')}`;
  const link = `/#/card/v1/4-1234132423~8-${long}`;
  for (const [name, width, use] of [
    ['a phone', 375, { viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true }],
    ['a desktop', 1280, { viewport: { width: 1280, height: 800 } }],
  ] as const) {
    test.describe(name, () => {
      test.use(use);
      test('both networks shown: the page is no wider than the device, and the long board scrolls inside its box', async ({ page }) => {
        await page.goto(link);
        // Compared with the device width set here, not innerWidth, which a phone's layout widens with the content.
        const pageWidth = () => page.evaluate(() => document.documentElement.scrollWidth);
        expect(await pageWidth()).toBeLessThanOrEqual(width);
        const show3 = page.getByRole('button', { name: 'Show their network (spoils hole 3)' });
        const show7 = page.getByRole('button', { name: 'Show their network (spoils hole 7)' });
        if (name === 'a phone') await show3.tap();
        else await show3.click();
        await expect(page.getByText('Hole 3, 5 strokes:')).toBeFocused();
        expect(await pageWidth()).toBeLessThanOrEqual(width);
        if (name === 'a phone') await show7.tap();
        else await show7.click();
        await expect(page.getByText('Hole 7, 40 strokes:')).toBeFocused();
        expect(await pageWidth()).toBeLessThanOrEqual(width);
        const box = page.locator('.their-board').nth(1);
        const sizes = await box.evaluate((el) => [el.scrollWidth, el.clientWidth, el.getBoundingClientRect().right]);
        expect(sizes[0]).toBeGreaterThan(sizes[1]);
        expect(sizes[2]).toBeLessThanOrEqual(width);
        // The header's theme switch and the words stay on the screen.
        const toggle = (await page.locator('hw-theme-toggle').boundingBox())!;
        expect(toggle.x + toggle.width).toBeLessThanOrEqual(width);
        const words = (await page.getByText('Hole 7, 40 strokes:').boundingBox())!;
        expect(words.x + words.width).toBeLessThanOrEqual(width);
      });
    });
  }
});

test.describe('their card (AC-31)', () => {
  test('a fresh browser: the card, each network hidden until asked for, "Play the course", and nothing stored', async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`/${CARD}`);
    await expect(heading(page)).toHaveText('Their card');
    expect(await rows(page)).toEqual([
      ['1', '2', '1', '1', '0'],
      ['2', '3', '3', '-', '-'],
      ['3', '4', '5', '5', '0'],
      ['4', '5', '9', '-', '-'],
      ['5', '6', '12', '-', '-'],
      ['6', '7', '16', '-', '-'],
      ['7', '8', '19', '-', '-'],
    ]);
    await expect(page.locator('.totals')).toHaveText('2 of 7 holes, at par');
    await expect(page.locator('[data-comparator]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Show their network (spoils hole 3)' }).click();
    await expect(page.getByText('Hole 3, 5 strokes: 1-2, 3-4, 1-3, 2-4, 2-3.')).toBeFocused();
    expect(await network(page)).toBe('1-2 3-4 1-3 2-4 2-3');
    await expect(page.locator('.their-board svg')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Show their network (spoils hole 1)' })).toBeVisible();
    expect(await stored(page)).toBeNull();
    await page.getByRole('button', { name: 'Play the course' }).click();
    await expect(heading(page)).toHaveText('Hole 3: 4 wires');
    await expect(heading(page)).toBeFocused();
    await expect(page.locator('.scorecard .totals')).toHaveText('No hole solved yet.');
    expect(await stored(page)).toBeNull();
    await page.goBack();
    await expect(heading(page)).toHaveText('Their card');
    expect(await stored(page)).toBeNull();
    await context.close();
  });

  test('a visitor with progress of their own: it is unchanged by the card, and "Play the course" opens it', async ({ page }) => {
    await page.goto('/#/hole/5');
    await addAll(page, '12');
    await holeButton(page, 3, 4).click();
    await addAll(page, '12 23 34 12 23 12');
    await holeButton(page, 5, 6).click();
    await expect(heading(page)).toHaveText('Hole 5: 6 wires');
    const own = await stored(page);
    expect(JSON.parse(own!).last).toBe(5);
    await page.goto(`/${CARD}`);
    await expect(heading(page)).toHaveText('Their card');
    await page.getByRole('button', { name: 'Show their network (spoils hole 1)' }).click();
    expect(await stored(page)).toBe(own);
    await page.getByRole('button', { name: 'Play the course' }).click();
    await expect(heading(page)).toHaveText('Hole 5: 6 wires');
    expect(await network(page)).toBe('1-2');
    await expect(page.locator('.scorecard .totals')).toHaveText('1 of 7 holes, 1 over par');
    expect(await stored(page)).toBe(own);
  });
});

test.describe('a link that is not a valid card (AC-32)', () => {
  const bad = [
    'v1/4-12',
    'v1/9-12',
    'v1/1-',
    'v1/4-011234132423',
    'v1/2-21',
    'v1/2-11',
    'v1/4-1234132415',
    'v1/4-123413242',
    `v1/2-${'12'.repeat(41)}`,
    'v1/2-12~2-12',
    'v2/2-12',
    '<img src=x onerror=alert(1)>',
    'v1/<img src=x onerror=alert(1)>',
    'v1/',
    `v1/2-12${'~'.repeat(3000)}`,
  ];
  test('each one says "This link is not a valid scorecard.", shows no score, inserts none of its text, and offers the course', async ({ page }) => {
    const dialogs: string[] = [];
    page.on('dialog', (d) => {
      dialogs.push(d.message());
      void d.dismiss();
    });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    for (const data of bad) {
      await page.goto(`/#/card/${data}`);
      await expect(heading(page), data).toHaveText('This link is not a valid scorecard.');
      await expect(page.locator('table')).toHaveCount(0);
      await expect(page.locator('.totals')).toHaveCount(0);
      await expect(page.locator('img')).toHaveCount(0);
      expect(await page.locator('#app').innerHTML()).not.toMatch(/onerror|<img|v1|v2/);
      await expect(page.getByRole('button', { name: 'Play the course' })).toBeVisible();
    }
    await page.getByRole('button', { name: 'Play the course' }).click();
    await expect(heading(page)).toHaveText('Hole 3: 4 wires');
    expect(dialogs).toEqual([]);
    expect(errors).toEqual([]);
    expect(await stored(page)).toBeNull();
  });
});

/**
 * AC-33: the deploy's tag, added just before `</head>` (after the app's module tag, where
 * scripts/site-analytics.mjs puts it), and `/hw-events.js` answered by a fake that records each call.
 * The fake adds `track` to the `window.hintwise` the theme switch has made, as hw-events.js does.
 */
async function withDeployTag(context: BrowserContext): Promise<{ order: string[] }> {
  const seen = { order: [] as string[] };
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/hw-events.js') {
      await route.fulfill({
        contentType: 'text/javascript',
        // As hw-events.js does: nothing when `track` is already there (so the app must never define it).
        body: `(function () {
          var calls = [];
          window.__trackCalls = calls;
          if (window.hintwise && window.hintwise.track) return;
          window.hintwise = window.hintwise || {};
          window.hintwise.track = function (name, props) { calls.push([name, props]); };
        })();`,
      });
      return;
    }
    if (request.resourceType() !== 'document') {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const html = await response.text();
    const tag = '<script defer src="/hw-events.js" data-app="sorting-network-golf"></script>';
    const at = html.toLowerCase().indexOf('</head>');
    const body = `${html.slice(0, at)}${tag}\n${html.slice(at)}`;
    seen.order = [...body.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1]);
    await route.fulfill({ response, body });
  });
  return seen;
}
const trackCalls = (page: Page) => page.evaluate(() => (window as unknown as { __trackCalls?: unknown[] }).__trackCalls ?? null);

test.describe('the events with the deploy\'s tag (AC-33)', () => {
  test('a card link opened in a fresh page records card_opened once, with holes', async ({ browser }) => {
    const context = await browser.newContext();
    const seen = await withDeployTag(context);
    const page = await context.newPage();
    await page.goto(`/${CARD}`);
    await expect(heading(page)).toHaveText('Their card');
    // The built page's module tag comes first, then the deploy's deferred tag.
    expect(seen.order).toHaveLength(2);
    expect(seen.order[0]).toMatch(/^\.?\/assets\/[^/]+\.js$/);
    expect(seen.order[1]).toBe('/hw-events.js');
    await expect.poll(() => trackCalls(page)).toEqual([['card_opened', { holes: 2 }]]);
    await page.waitForLoadState('load');
    await page.getByRole('button', { name: 'Show their network (spoils hole 1)' }).click();
    expect(await trackCalls(page)).toEqual([['card_opened', { holes: 2 }]]);
    await context.close();
  });

  test('a hole solved at par, a link copied: hole_solved, hole_par and card_copied, numbers only', async ({ browser }) => {
    const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
    await withDeployTag(context);
    const page = await context.newPage();
    await page.goto('/#/hole/3');
    await expect.poll(() => trackCalls(page)).toEqual([]);
    await addAll(page, '12 34 13 24 12 23');
    await expect(page.locator('.solved-message')).toHaveText('Sorted in 6 strokes. Bogey (+1).');
    await removeButton(page, 4).click();
    await expect(page.locator('.solved-message')).toHaveText('Sorted in 5 strokes. Par.');
    // Remove and Undo on the solved hole send nothing more.
    await removeButton(page, 0).click();
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await copyButton(page).click();
    await expect(page.locator('.copy-status')).toHaveText('Link copied.');
    expect(await trackCalls(page)).toEqual([
      ['hole_solved', { wires: 4 }],
      ['hole_par', { wires: 4 }],
      ['card_copied', { holes: 1 }],
    ]);
    // A reload with the best kept sends nothing.
    await page.reload();
    await expect(heading(page)).toHaveText('Hole 3: 4 wires');
    await page.waitForLoadState('load');
    expect(await trackCalls(page)).toEqual([]);
    await context.close();
  });
});

test('with no hw-events.js (a local build), nothing breaks: a solve, a copy and a card', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/#/hole/1');
  await addAll(page, '12');
  await expect(page.locator('.solved-message')).toHaveText('Sorted in 1 stroke. Par.');
  await page.goto(`/${CARD}`);
  await expect(heading(page)).toHaveText('Their card');
  expect(await page.evaluate(() => typeof (window as unknown as { hintwise?: { track?: unknown } }).hintwise?.track)).toBe('undefined');
  expect(errors).toEqual([]);
});

// ---- The findings carried from milestone 3 (build/review-m3-r2.md) ----

/** Hole 7 with 30 comparators, put in the store and loaded. */
async function longList(page: Page) {
  await page.goto('/#/hole/7');
  await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ version: 1, last: 7, holes: { '7': { network: '1223'.repeat(15) } } })), KEY);
  await page.reload();
  await expect(page.locator('.comparator-row')).toHaveCount(30);
}

test.describe('R3.1-5: a pointer "Remove" on the last row keeps the page where it was', () => {
  for (const [name, use] of [
    ['a phone', { viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true }],
    ['a desktop', { viewport: { width: 1280, height: 800 } }],
  ] as const) {
    test.describe(name, () => {
      test.use(use);
      test('the last row by a pointer; then the last row by the keyboard shows the heading', async ({ page }) => {
        const tap = name === 'a phone';
        await longList(page);
        const btn = removeButton(page, 29);
        await btn.scrollIntoViewIfNeeded();
        const before = await page.evaluate(() => window.scrollY);
        expect(before).toBeGreaterThan(300);
        const b = (await btn.boundingBox())!;
        if (tap) await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
        else await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
        await expect(page.locator('.comparator-row')).toHaveCount(29);
        await expect(page.locator('#comparators-heading')).toBeFocused();
        expect(Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThan(60);
        await expect(page.locator('#comparators-heading')).not.toBeInViewport();
        // The nearest case: Enter on the (new) last row scrolls the heading into view.
        await removeButton(page, 28).focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('.comparator-row')).toHaveCount(28);
        await expect(page.locator('#comparators-heading')).toBeFocused();
        await expect(page.locator('#comparators-heading')).toBeInViewport();
      });
    });
  }
});

test('R3.2-2: Ctrl-click and Shift-click on the name link open the course in a new tab and a new window', async ({ page, context }) => {
  await page.goto('/#/hole/3');
  const brand = page.getByRole('link', { name: 'Sorting Network Golf' });
  for (const modifier of ['Control', 'Shift'] as const) {
    const opened = context.waitForEvent('page');
    await brand.click({ modifiers: [modifier] });
    const other = await opened;
    await other.waitForLoadState();
    expect(new URL(other.url()).hash).toMatch(/^#\/(hole\/3)?$/);
    await other.close();
  }
  // The nearest case (R3.1-6): a plain click on hole 5 adds no history entry.
  await holeButton(page, 5, 6).click();
  await brand.click();
  await expect(page).toHaveURL(/#\/hole\/5$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/hole\/3$/);
});

test('R3.2-3: two tabs opened on an empty store: the second tab\'s first save is not read as a Reset by the first', async ({ context }) => {
  // The reviewer's test (build/review-m3-r2.md, R3.2-3), as given.
  const a = await context.newPage();
  const b = await context.newPage();
  await a.goto('/#/hole/3');
  await b.goto('/#/hole/3');
  await addAll(a, '12 34 13 24 23');
  await expect(b.locator('.scorecard .totals')).toHaveText('1 of 7 holes, at par');
  await b.getByRole('button', { name: 'Hole 5, 6 wires', exact: true }).click();
  await addAll(b, '12');
  await expect(a.locator('[aria-live]').first()).not.toContainText('reset in another tab');
  await a.getByRole('button', { name: 'Hole 4, 5 wires', exact: true }).click();
  await addAll(a, '12');
  const v = JSON.parse((await stored(a))!);
  expect(v.holes['4']).toEqual({ network: '12' });
  expect(v.holes['5']).toEqual({ network: '12' });
  expect(v.holes['3'].best).toBe('1234132423');
});

test('R3.2-5: a storage event that arrives after this tab\'s own newer save does not turn the board back', async ({ page }) => {
  await page.goto('/#/hole/3');
  await addAll(page, '12');
  // Another tab saves hole 5; its event is late.
  const late = await page.evaluate((k) => {
    const v = JSON.parse(localStorage.getItem(k)!);
    v.holes['5'] = { network: '12' };
    const text = JSON.stringify(v);
    localStorage.setItem(k, text);
    return text;
  }, KEY);
  await addAll(page, '34');
  const newer = await stored(page);
  expect(JSON.parse(newer!).holes).toMatchObject({ '3': { network: '1234' }, '5': { network: '12' } });
  await page.evaluate(([k, v]) => window.dispatchEvent(new StorageEvent('storage', { key: k, newValue: v })), [KEY, late]);
  expect(await network(page)).toBe('1-2 3-4');
  expect(await stored(page)).toBe(newer);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(JSON.parse((await stored(page))!).holes).toMatchObject({ '3': { network: '12' }, '5': { network: '12' } });
});

test.describe('R4.2-1: with storage that reads but cannot write, the AC-27 note stays after "Copy link"', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] });
  test('a solve, "Copy link", then a wire, Escape, and "How it works" and back: the note is shown at each step', async ({ page }) => {
    await page.addInitScript((k) => {
      const real = Storage.prototype.setItem;
      Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
        if (key === k) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
        return real.call(this, key, value);
      };
    }, KEY);
    const note = page.locator('.storage-note');
    await page.goto('/#/hole/1');
    await expect(note).toBeHidden();
    await addAll(page, '12');
    await expect(note).toHaveText('Progress is not being saved in this browser.');
    await copyButton(page).click();
    await expect(page.locator('.copy-status')).toHaveText('Link copied.');
    await expect(note).toBeVisible();
    await wire(page, 1).click();
    await expect(note).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(note).toBeVisible();
    await page.getByRole('link', { name: 'How it works', exact: true }).click();
    await expect(heading(page)).toHaveText('How it works');
    await page.goBack();
    await expect(heading(page)).toHaveText('Hole 1: 2 wires');
    await expect(note).toHaveText('Progress is not being saved in this browser.');
    await expect(note).toBeVisible();
    expect(await stored(page)).toBeNull();
  });
});
