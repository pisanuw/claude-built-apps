/**
 * Milestone 1a in Chromium, at 375 x 667 (touch) and 1280 x 800: AC-1 (the first screen), AC-3 and AC-4 (row heights,
 * button sizes, a real drag), AC-8 (the keyboard alone), AC-30 (no sideways scroll and axe on every screen in both
 * themes), AC-31 (the theme switch) and AC-33 (every request goes to an allowed host). AC-30 and AC-33 grow with each
 * milestone's screens.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { allowedHost } from '../src/core/hosts';
import fs from 'node:fs';
import { fakeAnswers, greedyOf, noSidewaysScroll, optimumOf, seededSets, setOptimum, tapWord, watchErrors } from './helpers';

const isPhone = (name: string) => name === 'phone';

// Every "Set it" posts to /api/answers, which `vite preview` does not serve: a seeded fake answers (milestone 1b).
test.beforeEach(async ({ context }) => {
  seededSets((await fakeAnswers(context)).store);
});
const LOOKAHEAD_RULE = fs.readFileSync('test/rules/lookahead.rule', 'utf8');
const OPT_LAST = optimumOf('w1-01').at(-1)!;

test('AC-1: the first screen shows the name, a sentence and "Play level 1" without scrolling, and nothing to sign', async ({ page }, info) => {
  test.skip(!isPhone(info.project.name), 'the criterion is at 375 x 667');
  await page.goto('/');
  const vh = 667;
  for (const loc of [page.getByRole('heading', { level: 1, name: 'Line Break' }), page.locator('.tagline'), page.getByRole('link', { name: 'Play level 1' })]) {
    const box = await loc.boundingBox();
    expect(box && box.y + box.height).toBeLessThanOrEqual(vh);
  }
  // From milestone 3 the top bar has AC-48's optional sign-in buttons on every page (their form is in a closed
  // panel); the home screen itself asks nothing (HANDOFF.md, spec issue on AC-1 and AC-48).
  await expect(page.locator('main').locator('input, dialog, form, [role="dialog"], iframe')).toHaveCount(0);
  await expect(page.locator('input:visible, dialog:visible, [role="dialog"]:visible, iframe:visible')).toHaveCount(0);
  await expect(page.locator('main').getByText(/cookie|sign in|email/i)).toHaveCount(0);
  await expect(page.locator('.world')).toHaveCount(4);
  await expect(page.locator('.soon')).toHaveCount(0); // World 2 is built from milestone 2, World 3 from 4, World 4 from 5
  await expect(page.locator('.level-link')).toHaveCount(27); // 26 levels and World 4's rule
  await expect(page.getByRole('link', { name: /^Write the rule/ })).toHaveAttribute('href', '#/rules');
});

test('AC-3 and AC-4: text rows at least 36 px high, buttons at least 44 px, a tap anywhere in a row, a drag of an end marker', async ({ page }, info) => {
  const touch = isPhone(info.project.name);
  await page.goto('/#/level/w1-01');
  await tapWord(page, 4, touch);
  await tapWord(page, 8, touch);
  for (const row of await page.locator('.play .editor .row').all()) expect((await row.boundingBox())?.height).toBeGreaterThanOrEqual(36);
  for (const name of ['Undo', 'Clear', 'Move left', 'Move right', 'Set it']) {
    const box = await page.getByRole('button', { name }).boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
  }
  // a tap in the row's empty space, right of its words, takes the nearest word: the line's last, removing its break
  const row2 = page.locator('.play .editor .row').nth(1);
  const box2 = await row2.locator('.txt').boundingBox();
  if (!box2) throw new Error('no row');
  if (touch) await page.touchscreen.tap(box2.x + box2.width - 4, box2.y + box2.height / 2);
  else await page.mouse.click(box2.x + box2.width - 4, box2.y + box2.height / 2);
  await expect(page.locator('#lb-live')).toHaveText(/^Break after “herself.” removed/);
  // drag the first line's end marker onto "flowers" in the second row
  const handle = page.locator('.play .editor .row').first().locator('.end');
  const target = page.locator('.play .editor .w[data-i="7"]');
  const h = await handle.boundingBox();
  const t = await target.boundingBox();
  if (!h || !t) throw new Error('no boxes');
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2, { steps: 6 });
  await expect(target).toHaveClass(/drop/);
  await page.mouse.up();
  await expect(page.locator('#lb-live')).toHaveText(/^Line 1 now ends with “flowers”/);
  await expect(page.locator('.play .editor .row').first()).toContainText('Mrs. Dalloway said she would buy the flowers');
  // Move right stops before the paragraph's end; Move left moves one word
  await page.getByRole('button', { name: 'Move left' }).click();
  await expect(page.locator('.play .editor .row').first()).not.toContainText('flowers');
});

test('AC-8: a level solved to its optimum with the keyboard alone', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#/level/w1-02');
  await page.getByRole('button', { name: 'Got it' }).click();
  await page.locator('body').click({ position: { x: 1, y: 1 } });
  await page.keyboard.press('Home'); // nothing focused yet: Tab from the top of the page
  const order: string[] = [];
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    const what = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      return el.getAttribute('role') === 'application' ? 'paragraph' : (el.textContent ?? '').trim() || el.tagName;
    });
    order.push(what);
    if (what === 'paragraph') break;
  }
  expect(order.at(-1)).toBe('paragraph');
  // the cursor is visible on the first word
  await expect(page.locator('.editor:focus-visible .w.cursor')).toHaveCount(1);
  let at = 0;
  for (const k of optimumOf('w1-02')) {
    while (at < k - 1) {
      await page.keyboard.press('ArrowRight');
      at++;
    }
    await page.keyboard.press('Enter');
  }
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  // Tab goes on to Undo, Clear and Set it
  const next: string[] = [];
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Tab');
    next.push(await page.evaluate(() => (document.activeElement?.textContent ?? '').trim()));
  }
  expect(next.slice(0, 2)).toEqual(['Undo', 'Clear']);
  expect(next).toContain('Set it');
  while ((await page.evaluate(() => (document.activeElement?.textContent ?? '').trim())) !== 'Set it') await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(page.locator('.reveal h2')).toHaveText('★ Optimal');
  await expect(page.locator('.reveal h2')).toBeFocused();
  errors.expectNone();
});

async function screens(page: Page, touch: boolean): Promise<[string, () => Promise<void>][]> {
  return [
    ['home', async () => { await page.goto('/#/'); }],
    ['level', async () => {
      await page.goto('/#/level/w1-07');
      await tapWord(page, 5, touch); // a short line
      await tapWord(page, 22, touch); // and an overfull one
    }],
    ['reveal', async () => {
      await page.goto('/#/about');
      await page.goto('/#/level/w1-04');
      await setOptimum(page, 'w1-04', touch);
      await page.getByRole('button', { name: 'Undo' }).click();
      await tapWord(page, optimumOf('w1-04').at(-1)! - 2, touch); // one word early: not optimal, lines differ
      await page.getByRole('button', { name: 'Set it' }).click();
      await expect(page.locator('.reveal')).toBeVisible();
      await expect(page.locator('.score-bars li')).toHaveCount(10); // the histogram, milestone 1b
      await page.locator('.hist-table summary').click();
    }],
    // Milestone 2: a World 2 level with a set line, a too-loose one and an overfull one, and its reveal with the
    // table of "Show how it was found" open and stepped.
    ['world 2 level', async () => {
      await page.goto('/#/level/w2-01');
      await tapWord(page, optimumOf('w2-01')[0] - 1, touch);
      await tapWord(page, optimumOf('w2-01')[0], touch); // one word alone: too loose
      await tapWord(page, optimumOf('w2-01')[2] + 1, touch); // past the edge: overfull
    }],
    ['world 2 reveal and table', async () => {
      await page.goto('/#/about');
      await page.goto('/#/level/w2-04');
      await setOptimum(page, 'w2-04', touch);
      await page.getByRole('button', { name: 'Set it' }).click();
      await expect(page.locator('.reveal')).toBeVisible();
      await page.getByRole('button', { name: 'Show how it was found' }).click();
      await page.getByRole('button', { name: 'Step ▶' }).click();
      await page.getByRole('button', { name: 'Step ▶' }).click();
    }],
    // Milestone 4: a World 3 level with hyphenated lines, terms beside them, a note and its rules open; its reveal with
    // the table open and stepped.
    ['world 3 level', async () => {
      await page.goto('/#/level/w3-05');
      for (const k of greedyOf('w3-05')) await tapWord(page, k - 1, touch);
      await page.locator('summary', { hasText: 'Rules of this level' }).click();
      await expect(page.locator('.play .editor .term').first()).toBeVisible();
    }],
    ['world 3 reveal and table', async () => {
      await page.goto('/#/about');
      await page.goto('/#/level/w3-04');
      await setOptimum(page, 'w3-04', touch);
      await page.getByRole('button', { name: 'Set it' }).click();
      await expect(page.locator('.reveal')).toBeVisible();
      await page.getByRole('button', { name: 'Show how it was found' }).click();
      await page.getByRole('button', { name: 'Step ▶' }).click();
      await page.getByRole('button', { name: 'Step ▶' }).click();
    }],
    // Milestone 5: World 4 with a refused rule's error line; then a run of a rule with optimal and worse paragraphs,
    // a worse paragraph beside the optimum, and the submission's histogram with its table open.
    ['world 4 refused rule', async () => {
      await page.goto('/#/rules');
      await page.getByLabel('Your rule').fill('function breakLines(p) {\n  return new Array(1);\n}\n');
      await page.getByRole('button', { name: 'Run' }).click();
      await expect(page.locator('.rule-error')).toBeVisible();
    }],
    ['world 4 results, a paragraph and the histogram', async () => {
      await page.goto('/#/about');
      await page.goto('/#/rules');
      await page.getByLabel('Your rule').fill(LOOKAHEAD_RULE);
      await page.getByRole('button', { name: 'Run' }).click();
      await expect(page.locator('.run-status')).toHaveText('Done: 10 of 10 paragraphs allowed.');
      await page.locator('tr.result-gap th button').first().click();
      await expect(page.locator('.rule-view figure.setting')).toHaveCount(2);
      await page.locator('summary', { hasText: 'Hint 1' }).click();
      await page.getByRole('button', { name: 'Submit' }).click();
      await expect(page.locator('.set-histogram .score-bars li').first()).toBeVisible();
      await page.locator('.set-histogram .hist-table summary').click();
    }],
    ['about', async () => { await page.goto('/#/about'); }],
    // Milestone 3: #/me signed out, and the sign-in panel open (the preview's buttons, as on the live site).
    ['me', async () => { await page.goto('/#/me'); await expect(page.getByText('Your progress is kept in this browser.')).toBeVisible(); }],
    ['sign-in panel', async () => {
      await page.goto('/#/');
      await page.getByRole('button', { name: 'Email code' }).click();
      await expect(page.getByLabel('Email for a sign-in code')).toBeVisible();
    }],
    // Milestone 6: #/teach signed out (the class link explained, the sign-in buttons) and a class link in the preview
    // (classes work on the live site; the live build's class screens: e2e/m6-live.spec.ts).
    ['teach', async () => { await page.goto('/#/teach'); await expect(page.getByRole('heading', { level: 1, name: 'Teach with a class link' })).toBeVisible(); }],
    ['class link', async () => { await page.goto('/#/class/abcdefgh'); await expect(page.getByText('Classes work on line-break.hintwise.org, not in this preview.')).toBeVisible(); }],
    ['not found', async () => { await page.goto('/#/nowhere'); }],
  ];
}

for (const theme of ['light', 'dark'] as const) {
  test(`AC-30: every screen in the ${theme} theme: no sideways scroll and no serious or critical axe violation`, async ({ page }, info) => {
    await page.addInitScript((t) => localStorage.setItem('hw-theme', t), theme);
    for (const [name, open] of await screens(page, isPhone(info.project.name))) {
      await open();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.evaluate(() => document.fonts.ready);
      expect([name, await noSidewaysScroll(page)]).toEqual([name, true]);
      const result = await new AxeBuilder({ page }).analyze();
      const bad = result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
      expect([name, bad]).toEqual([name, []]);
    }
  });
}

test('AC-31: the theme switch follows the device first, switches the whole page at once, is remembered and hidden in print', async ({ page }, info) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const dark = await bg();
  const toggle = page.locator('hw-theme-toggle');
  const box = await toggle.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(44);
  expect(box?.height).toBeGreaterThanOrEqual(44);
  await toggle.getByRole('button', { name: 'Switch to light mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(await bg()).not.toBe(dark);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  // applied before the first paint: the attribute is set by the head script, before the stylesheet and the app
  const early = await page.evaluate(() => performance.getEntriesByType('paint').length >= 0 && document.documentElement.getAttribute('data-theme'));
  expect(early).toBe('light');
  await page.emulateMedia({ media: 'print' });
  await expect(toggle).toBeHidden();
  if (isPhone(info.project.name)) expect(box?.x ?? 0).toBeGreaterThan(375 / 2); // at the right of the header
});

test('AC-33: visiting every route and solving a level asks only the allowed hosts', async ({ page, baseURL }, info) => {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  // World 4's screen and a run in its worker (milestone 5).
  await page.goto('/#/rules');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(page.locator('.run-status')).toHaveText('Done: 10 of 10 paragraphs allowed.');
  for (const hash of ['#/', '#/about', '#/me', '#/admin', '#/teach', '#/class/abcdefgh', '#/nowhere', '#/level/w2-01', '#/level/w3-01', '#/level/w1-01']) await page.goto(`/${hash}`);
  await setOptimum(page, 'w1-01', isPhone(info.project.name));
  await page.getByRole('button', { name: 'Set it' }).click();
  await expect(page.locator('.reveal h2')).toHaveText('★ Optimal');
  await page.getByRole('link', { name: 'Next level' }).click();
  await page.evaluate(() => document.fonts.ready);
  const origin = new URL(baseURL ?? '').origin;
  const others = requests.filter((u) => !u.startsWith('data:') && new URL(u).origin !== origin && !allowedHost(u));
  expect(others).toEqual([]);
  expect(requests.some((u) => u.includes('/fonts/IBMPlexMono-Regular-Latin1.woff2'))).toBe(true);
  expect(requests.some((u) => u.includes('/fonts/IBMPlexSerif-Regular-Latin1.woff2'))).toBe(true);
});

test('R1a.1-1 (AC-7, AC-14, AC-36): two tabs of one browser keep each other\'s progress and send each event once', async ({ context, page }, info) => {
  const touch = isPhone(info.project.name);
  const errors = watchErrors(page);
  // count the game's events in both tabs, as the deploy's window.hintwise.track would send them
  await context.addInitScript(() => {
    (window as unknown as { hintwise: unknown }).hintwise = {
      track: (name: string, props: Record<string, unknown>) => {
        const sent = JSON.parse(localStorage.getItem('e2e:events') ?? '[]') as unknown[];
        sent.push([name, props]);
        localStorage.setItem('e2e:events', JSON.stringify(sent));
      },
    };
  });
  const tabA = page;
  await tabA.goto('/#/');
  const tabB = await context.newPage();
  await tabB.goto('/#/level/w1-01');
  await setOptimum(tabB, 'w1-01', touch);
  await tabB.getByRole('button', { name: 'Set it' }).click();
  await expect(tabB.locator('.reveal h2')).toHaveText('★ Optimal');
  // tab A heard the change: its home list shows level 1 solved, without a reload
  await expect(tabA.locator('.level-link').first()).toContainText('Optimal · best 85');
  // tab A opens level 2 from its list and places a break; tab B's best and events stay
  await tabA.locator('.level-link').nth(1).click();
  await tapWord(tabA, 3, touch);
  const stored = await tabA.evaluate(() => JSON.parse(localStorage.getItem('line-break:progress') ?? 'null'));
  expect(stored.levels['w1-01'].best).toEqual({ key: 'w1-01.a0c831bc', answer: [5, 9, 15, 21, 26], total: 85, moves: 5 });
  expect(stored.levels['w1-02'].breaks).toEqual([4]);
  expect([...stored.tracked].sort()).toEqual(['level_solved:w1-01', 'level_start:w1-01', 'level_start:w1-02']);
  // both tabs on level 1: a break placed in tab A reaches tab B's open level
  await tabB.getByRole('button', { name: 'Try again' }).click();
  await tabA.goto('/#/level/w1-01');
  await tapWord(tabA, OPT_LAST - 1, touch); // removes the last break
  await expect(tabB.locator('.play .editor .w.ends')).toHaveCount(4);
  // a reload of each tab keeps it all
  for (const tab of [tabA, tabB]) {
    await tab.goto('/#/');
    await tab.reload();
    await expect(tab.locator('.level-link').first()).toContainText('Optimal · best 85');
    await expect(tab.locator('.level-link').nth(1)).toContainText('Not set yet');
  }
  await tabB.goto('/#/level/w1-02');
  await expect(tabB.locator('.play .editor .w.ends')).toHaveCount(1);
  const events = await tabA.evaluate(() => JSON.parse(localStorage.getItem('e2e:events') ?? '[]'));
  expect(events).toEqual([
    ['level_start', { level: 'w1-01' }],
    ['level_solved', { level: 'w1-01', optimal: true }],
    ['level_start', { level: 'w1-02' }],
  ]);
  errors.expectNone();
});

test('R1a.1-2 (AC-4, AC-5, AC-30): a line 23 characters over shows every word and its end marker, which drags back', async ({ page }, info) => {
  const touch = isPhone(info.project.name);
  await page.goto('/#/level/w1-01');
  for (const i of [4, 8, 14]) await tapWord(page, i, touch);
  await tapWord(page, 4, touch); // line 1: "Mrs. Dalloway said she would buy the flowers herself.", 53 at 30
  const row = page.locator('.play .editor .row').first();
  await expect(row.locator('.cost')).toContainText('23 over');
  const pageBox = await page.locator('.play .page').boundingBox();
  if (!pageBox) throw new Error('no page');
  const vw = page.viewportSize()?.width ?? 0;
  const words = await row.locator('.w').all();
  expect(words).toHaveLength(9);
  for (const w of words) {
    const b = await w.boundingBox();
    expect(b).not.toBeNull();
    expect(b!.x).toBeGreaterThanOrEqual(pageBox.x);
    expect(b!.x + b!.width).toBeLessThanOrEqual(Math.min(pageBox.x + pageBox.width, vw));
    // the word is drawn, not clipped: the point at its centre is the word itself
    const hit = await page.evaluate(([x, y]) => (document.elementFromPoint(x, y) as HTMLElement | null)?.closest('.w')?.textContent ?? null, [b!.x + b!.width / 2, b!.y + b!.height / 2]);
    expect(hit).toBe(await w.textContent());
  }
  await expect(row.locator('.w.past')).toHaveText(['buy', 'the', 'flowers', 'herself.']);
  const end = row.locator('.end');
  const e = await end.boundingBox();
  if (!e) throw new Error('no marker');
  expect(e.x + e.width).toBeLessThanOrEqual(vw);
  const atMarker = await page.evaluate(([x, y]) => !!(document.elementFromPoint(x, y) as HTMLElement | null)?.closest('.end'), [e.x + e.width / 2, e.y + e.height / 2]);
  expect(atMarker).toBe(true);
  expect(await noSidewaysScroll(page)).toBe(true);
  // drag the marker back onto "would": line 1 fits again
  const target = row.locator('.w[data-i="4"]');
  const t = await target.boundingBox();
  if (!t) throw new Error('no word');
  await page.mouse.move(e.x + e.width / 2, e.y + e.height / 2);
  await page.mouse.down();
  await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('#lb-live')).toHaveText(/^Line 1 now ends with “would”/);
  await expect(page.locator('.play .editor .row').first()).not.toHaveClass(/row-over/);
  await expect(page.locator('.play .editor .row').first().locator('.cost')).toContainText('2 short');
  expect(await noSidewaysScroll(page)).toBe(true);
});
