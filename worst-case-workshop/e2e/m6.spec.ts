/**
 * Milestone 6 in Chromium, on the preview build: AC-36 (axe on every screen of the game in both themes at 375 and
 * 1280 px), AC-37 (at 375 px nothing scrolls sideways and every control is at least 44 by 44 px, the slider's thumb
 * measured itself), AC-39 (the main flow by keyboard alone, the focus visible at each step and never dropped or
 * trapped), R2.1-3 (on a phone the cards do not move when the best reaches par or 127, or when a link's line goes),
 * R3.1-2 (every bar as tall as its number, compared or picked or not), and print (acceptance/m4.md, observation 3).
 * The signed-in screens and the sign-in panel are in e2e/m6-live.spec.ts; Lighthouse and the deploy's scripts in
 * e2e/m6-deploy.spec.ts.
 */
import { expect, test, type Page } from '@playwright/test';
import { axe, serious, sideways, smallControls } from './a11y';

const AC3 = [1, 4, 6, 8, 10, 12, 14, 16, 18, 2, 3, 5, 7, 9, 11, 13, 15, 17, 20, 19];
const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const card = (page: Page, p: number) => page.locator(`.card[data-place="${p - 1}"]`);
const linkTo = (cards: number[]) => `/#/c/${cards.join('.')}`;

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
});

/** Each screen of the game, made ready in the state AC-36 names. */
const SCREENS: { name: string; open: (page: Page) => Promise<void> }[] = [
  {
    name: 'workshop, the workings open, two saved rows',
    open: async (page) => {
      await page.goto('/');
      await btn(page, 'Save').click();
      await btn(page, 'Reversed').click();
      await btn(page, 'Save').click();
      await expect(page.locator('.saved-row')).toHaveCount(2);
      await page.locator('#workings summary').click();
      await expect(page.locator('#workings')).toHaveAttribute('open', '');
    },
  },
  {
    name: 'adversary at the start',
    open: async (page) => {
      await page.goto('/#/adversary');
      await expect(page.locator('#adv-count')).toHaveText('0 comparisons');
    },
  },
  {
    name: 'adversary at the end',
    open: async (page) => {
      await page.goto('/#/adversary');
      await btn(page, 'Skip to the end').click();
      await expect(btn(page, 'Use these cards')).toBeVisible();
    },
  },
  {
    name: 'size page',
    open: async (page) => {
      await page.goto('/#/scale');
      await expect(page.locator('#ratio')).toHaveText(/1\.7 times/);
    },
  },
  {
    name: 'about, the spoiler open',
    open: async (page) => {
      await page.goto('/#/about');
      await page.locator('#spoiler summary').click();
      await expect(btn(page, 'Show an arrangement that does it')).toBeVisible();
    },
  },
];

for (const theme of ['light', 'dark'] as const) {
  for (const width of [375, 1280]) {
    test(`AC-36 axe finds no serious or critical issue on the game's screens, ${theme} theme, ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: width < 640 ? 667 : 800 });
      await page.emulateMedia({ colorScheme: theme });
      const found: string[] = [];
      for (const s of SCREENS) {
        await s.open(page);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        for (const v of serious(await axe(page))) found.push(`${s.name}: ${v.id} ${v.nodes.join(' | ')}`);
      }
      expect(found).toEqual([]);
    });
  }
}

test.describe('at 375 px', () => {
  test.use({ viewport: { width: 375, height: 667 } });

  test('AC-37 nothing scrolls sideways, and every button, card, link in a list and the slider\'s thumb is at least 44 by 44 px', async ({ page }) => {
    const found: string[] = [];
    for (const s of [...SCREENS, { name: 'workshop with a picked card and the link field', open: pickAndRefuse }]) {
      await s.open(page);
      const side = await sideways(page);
      if (side > 0) found.push(`${s.name}: scrolls ${side} px sideways`);
      for (const c of await smallControls(page)) found.push(`${s.name}: ${c}`);
    }
    // The size page at 1,000 cards (the widest numbers), and its thumb measured from the slider's own parts.
    await page.goto('/#/scale');
    await page.getByRole('slider', { name: 'Size' }).focus();
    await page.keyboard.press('End');
    await expect(page.locator('#size-value')).toHaveText('1,000 cards');
    if ((await sideways(page)) > 0) found.push('size page at 1,000: scrolls sideways');
    expect(await thumb(page)).toEqual({ width: 44, height: 44 });
    expect(found).toEqual([]);
  });

  test('R2.1-3 the cards do not move when the best reaches par, reaches 127, or a link\'s line goes at the first change', async ({ page }) => {
    // In the page, not the viewport: a click on the fourth row scrolls the page to reach it.
    const top = () => page.locator('.cards').evaluate((e) => e.getBoundingClientRect().top + window.scrollY);
    // A link one swap from the adversary's cards (places 1 and 2 swapped, 103); the swap back reaches par, 118.
    const near = [...AC3];
    [near[0], near[1]] = [near[1], near[0]];
    await page.goto(linkTo(near));
    await expect(page.locator('#note')).toHaveText('Opened from a link: 103 comparisons. Can you beat it?');
    const before = await top();
    await card(page, 1).click();
    await card(page, 2).click();
    await expect(page.locator('#count')).toHaveText('118 comparisons');
    await expect(page.locator('#rung')).toHaveText('Par. You matched the adversary.');
    await expect(page.locator('#targets')).toContainText('The most possible: 127');
    await expect(page.locator('#note')).toHaveText('');
    // Within half a pixel: Chromium lays text out in 1/64 px, and a reserved line can differ from the drawn one by that.
    expect(Math.abs((await top()) - before)).toBeLessThan(0.5);
    // Then 127 (places 1 and 19): the rung's two lines.
    await card(page, 1).click();
    await card(page, 19).click();
    await expect(page.locator('#count')).toHaveText('127 comparisons');
    await expect(page.locator('#rung')).toHaveText('127: the most this sort can do with 20 cards. Nobody can beat it.');
    expect(Math.abs((await top()) - before)).toBeLessThan(0.5);
    // A first visit, and "Use these cards" with its line: the swap to 127 moves nothing either.
    await page.evaluate(() => localStorage.clear());
    await page.goto('/#/adversary');
    await btn(page, 'Skip to the end').click();
    await btn(page, 'Use these cards').click();
    await expect(page.locator('#note')).toHaveText("This is the adversary's arrangement. One swap can beat it.");
    const used = await top();
    await card(page, 1).click();
    await card(page, 19).click();
    await expect(page.locator('#count')).toHaveText('127 comparisons');
    expect(Math.abs((await top()) - used)).toBeLessThan(0.5);
    // The nearest case: the sentence, the count and the 20 cards of AC-1 are still in the first screen.
    await page.evaluate(() => localStorage.clear());
    await page.goto('/');
    const last = await card(page, 20).evaluate((e) => e.getBoundingClientRect().bottom);
    expect(last).toBeLessThanOrEqual(667);
  });
});

/** The workshop with a card picked and the copy field shown (the clipboard refused). */
async function pickAndRefuse(page: Page) {
  await page.goto('/');
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('no')) } }));
  await btn(page, 'Copy link').click();
  await expect(page.locator('#copy-field')).toBeVisible();
  await card(page, 3).click();
  await expect(card(page, 3)).toHaveAttribute('aria-pressed', 'true');
}

/** The slider thumb's box, from the input's own shadow parts (Chromium's #thumb), through the DevTools protocol. */
async function thumb(page: Page): Promise<{ width: number; height: number }> {
  const cdp = await page.context().newCDPSession(page);
  type N = { nodeId: number; nodeName: string; attributes?: string[]; children?: N[]; shadowRoots?: N[] };
  const { root } = (await cdp.send('DOM.getDocument', { depth: -1, pierce: true })) as { root: N };
  let found: N | null = null;
  const walk = (n: N, inRange: boolean) => {
    const a = n.attributes ?? [];
    const range = inRange || (n.nodeName === 'INPUT' && a[a.indexOf('type') + 1] === 'range');
    if (range && a[a.indexOf('id') + 1] === 'thumb' && a.includes('id')) found = n;
    for (const c of [...(n.children ?? []), ...(n.shadowRoots ?? [])]) walk(c, range);
  };
  walk(root, false);
  expect(found).not.toBeNull();
  const { model } = (await cdp.send('DOM.getBoxModel', { nodeId: found!.nodeId })) as { model: { width: number; height: number } };
  await cdp.detach();
  return { width: model.width, height: model.height };
}

for (const width of [1280, 375]) {
  test(`R3.1-2 every bar is as tall as its number at ${width} px: on the adversary's page at steps 1, 114 and the end, compared or not, and the workshop's picked card`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const unit = width < 640 ? 2 : 3;
    const bars = (sel: string) =>
      page.locator(sel).evaluateAll((els) =>
        els.map((e) => ({ v: Number(getComputedStyle(e).getPropertyValue('--v')), h: e.querySelector('.card-bar')!.getBoundingClientRect().height, marked: e.matches('.compared, [aria-pressed="true"]') })),
      );
    // Every drawn part of a card inside its border, so the thick ring takes no room from the number (R6.1-4 (a)).
    const outside = (sel: string) =>
      page.locator(sel).evaluateAll((els) =>
        els.flatMap((e) => {
          const r = e.getBoundingClientRect();
          const [l, t] = [r.left + e.clientLeft, r.top + e.clientTop];
          const [rr, b] = [l + e.clientWidth, t + e.clientHeight];
          return [...e.children]
            .filter((c) => !c.classList.contains('visually-hidden'))
            .map((c) => c.getBoundingClientRect())
            .filter((c) => c.left < l - 0.5 || c.top < t - 0.5 || c.right > rr + 0.5 || c.bottom > b + 0.5)
            .map((c) => `${(e as HTMLElement).dataset.place}: ${Math.round(c.top)} < ${Math.round(t)} or ${Math.round(c.bottom)} > ${Math.round(b)}`);
        }),
      );
    const check = async (sel: string, where: string) => {
      const all = await bars(sel);
      expect(all.some((b) => b.marked), where).toBe(true);
      for (const b of all) expect(Math.abs(b.h - b.v * unit), `${where}: ${JSON.stringify(b)}`).toBeLessThanOrEqual(1);
      expect(await outside(sel), where).toEqual([]);
    };
    await page.goto('/#/adversary');
    await btn(page, 'Next comparison').click();
    await check('.adv-card', 'step 1');
    for (let i = 1; i < 114; i++) await btn(page, 'Next comparison').click();
    await expect(page.locator('#adv-count')).toHaveText('114 comparisons');
    await check('.adv-card', 'step 114');
    for (let i = 114; i < 118; i++) await btn(page, 'Next comparison').click();
    await expect(page.locator('#adv-count')).toHaveText('118 comparisons');
    await check('.adv-card', 'the end');
    await page.goto('/');
    await btn(page, 'Reversed').click();
    await card(page, 1).click();
    await check('.card', 'the workshop, card 20 picked');
  });
}

test('AC-39 the main flow by keyboard alone: each step works, the focus is visible at each, never dropped to the page and never trapped', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const focus = () =>
    page.evaluate(() => {
      let e = document.activeElement as HTMLElement | null;
      // The theme switch is a custom element: its button is inside its shadow root.
      while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement as HTMLElement;
      if (!e || e === document.body || e === document.documentElement) return { where: 'page', ring: false, text: '' };
      const s = getComputedStyle(e);
      return { where: e.id || e.className || e.tagName, ring: e.matches(':focus-visible') && (s.outlineStyle !== 'none' || s.boxShadow !== 'none'), text: (e.getAttribute('aria-label') ?? (e as HTMLInputElement).labels?.[0]?.textContent ?? e.textContent ?? '').trim() };
    });
  /** Tab until the focus is on `name` (a control's text or name), checking at every stop that it is shown and moves. */
  const tabTo = async (name: string | RegExp, back = false) => {
    let last = '';
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press(back ? 'Shift+Tab' : 'Tab');
      const f = await focus();
      expect(f.where, `a Tab dropped the focus to the page (after "${last}")`).not.toBe('page');
      expect(f.ring, `no visible focus on "${f.text}"`).toBe(true);
      expect(`${f.where} ${f.text}`, 'the focus did not move: trapped').not.toBe(last);
      last = `${f.where} ${f.text}`;
      if (typeof name === 'string' ? f.text === name : name.test(f.text)) return;
    }
    throw new Error(`never reached ${String(name)}`);
  };
  const shown = async () => {
    const f = await focus();
    expect(f.where).not.toBe('page');
    expect(f.ring, `no visible focus on "${f.text}"`).toBe(true);
  };
  // 1. Swap two cards: into the cards, pick card 1, go to the last, swap.
  await tabTo(/^Card 1, place 1 of 20$/);
  await page.keyboard.press('Enter');
  await page.keyboard.press('End');
  await shown();
  await page.keyboard.press('Space');
  await expect(page.locator('#count')).not.toHaveText('68 comparisons');
  await expect(page.locator('#said')).toHaveText(/^Swapped 1 and 20\./);
  await shown();
  // 2. Save, then Copy link.
  await tabTo('Save');
  await page.keyboard.press('Enter');
  await expect(page.locator('#saved-status')).toHaveText('Saved.');
  await shown();
  await tabTo('Copy link');
  await page.keyboard.press('Enter');
  await expect(page.locator('#copy-status')).toHaveText('Link copied');
  await shown();
  // 3. Open the workings.
  await tabTo('Where the comparisons go');
  await page.keyboard.press('Enter');
  await expect(page.locator('#workings')).toHaveAttribute('open', '');
  await shown();
  // 4. Watch the adversary and use its cards.
  await tabTo('Watch the adversary');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'The adversary' })).toBeVisible();
  await tabTo('Next comparison');
  await page.keyboard.press('Enter');
  await expect(page.locator('#adv-count')).toHaveText('1 comparison');
  await shown();
  await tabTo('Skip to the end');
  await page.keyboard.press('Enter');
  await expect(page.locator('#adv-count')).toHaveText('118 comparisons');
  // The disabled button handed the focus to the end's lines (R3.1-1), not to the page.
  expect((await focus()).where).toBe('adv-end');
  await tabTo('Use these cards');
  await page.keyboard.press('Enter');
  await expect(page.locator('#count')).toHaveText('118 comparisons');
  // 5. The size page, and its slider.
  await tabTo('What happens with 1,000 cards?');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'What happens with 1,000 cards?' })).toBeVisible();
  await tabTo('Size');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#size-value')).toHaveText('50 cards');
  await shown();
  // 6. Back to the workshop and its saved list: the row's Load, by keyboard.
  await tabTo('Back to the workshop');
  await page.keyboard.press('Enter');
  await expect(page.locator('#count')).toHaveText('118 comparisons');
  await tabTo('Load');
  await page.keyboard.press('Enter');
  await expect(page.locator('#said')).toHaveText(/^Saved arrangement loaded\./);
  await shown();
});

test('print: the dot plot keeps its heading, and no focus ring is printed (acceptance/m4.md, observation 3)', async ({ page }) => {
  await page.goto('/#/scale');
  await page.getByRole('slider', { name: 'Size' }).focus();
  await page.keyboard.press('ArrowRight');
  await page.emulateMedia({ media: 'print' });
  const s = await page.evaluate(() => ({
    section: getComputedStyle(document.querySelector('.dots-section')!).breakInside,
    figure: getComputedStyle(document.querySelector('.size-figure')!).breakInside,
    outline: getComputedStyle(document.activeElement!).outlineStyle,
  }));
  expect(s).toEqual({ section: 'avoid', figure: 'avoid', outline: 'none' });
});
