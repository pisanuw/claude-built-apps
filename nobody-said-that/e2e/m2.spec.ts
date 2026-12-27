import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * Milestone 2 in a real browser, against `vite preview` built without Supabase env: AC-14 (the words drawn as
 * buttons in both themes, the panel), AC-18 (keyboard only, focus always visible, the polite region), AC-46 (on a
 * phone with touch, the solved result comes into view; at 1280 by 800 nothing moves) and AC-47 (a new route opens at
 * the top). Steps wait for conditions, never for time.
 */

const main = (page: Page) => page.locator('main#app');
const sentence = (page: Page) => main(page).getByTestId('sentence');
const line = (page: Page, n: number) => main(page).locator(`button.line[data-line="${n}"]`);
const retrain = (page: Page) => main(page).getByRole('button', { name: 'Retrain', exact: true });
const resultLine = (page: Page) => main(page).getByTestId('result-line');
const word = (page: Page, name: string) => sentence(page).getByRole('button', { name, exact: true });
const panel = (page: Page) => main(page).locator('.panel');

const SOLVE: Record<string, number[]> = { '01': [2], '07': [2, 3], '13': [1, 3] };
// Milestone 3's book: the routes after a solve (AC-47) run on these too.
const MORE: Record<string, number[]> = { '12': [1, 3], '24': [1, 2, 3, 5] };

/** The focused element's box and whether a focus ring is drawn around it. */
async function focusRing(page: Page) {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return { tag: 'body', ring: false };
    // The theme switch draws its ring inside its own shadow root.
    if (el.tagName === 'HW-THEME-TOGGLE') return { tag: 'hw-theme-toggle', ring: true };
    const s = getComputedStyle(el);
    return { tag: el.tagName.toLowerCase(), ring: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2 };
  });
}

/** Presses Tab until `target` has the focus, checking at every stop that the focus is visible. */
async function tabTo(page: Page, target: Locator, back = false, max = 40) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press(back ? 'Shift+Tab' : 'Tab');
    const ring = await focusRing(page);
    expect(ring.ring, `focus ring on ${ring.tag}`).toBe(true);
    if (await target.evaluate((el) => el === document.activeElement)) return;
  }
  throw new Error('the target was not reached by Tab');
}

async function inViewport(page: Page, target: Locator) {
  const box = (await target.boundingBox())!;
  const vp = page.viewportSize()!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(vp.height);
}

test.describe('AC-14 the words are buttons, drawn as ones in both themes', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`${scheme}: underlined, named "Why ..."; "fly" opens what the AI counted`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
      const fly = word(page, 'Why "fly"?');
      await expect(fly).toBeVisible();
      const look = await fly.evaluate((el) => {
        const s = getComputedStyle(el);
        return { line: s.textDecorationLine, thickness: s.textDecorationThickness, color: s.textDecorationColor, bg: getComputedStyle(document.body).backgroundColor };
      });
      expect(look.line).toContain('underline');
      expect(look.thickness).toBe('2px');
      expect(look.color).not.toBe(look.bg);
      await expect(word(page, 'Why does it stop here?')).toHaveText('.');
      await expect(main(page).getByText('Press a word to see why the AI chose it.', { exact: true })).toBeVisible();
      await fly.click();
      await expect(panel(page)).toBeVisible();
      await expect(panel(page).getByTestId('candidates').locator('li')).toHaveText(['fly 2 times (chosen)', 'swim 1 time']);
      await expect(panel(page).getByTestId('panel-context')).toHaveText('After "birds that", it counted:');
    });
  }
});

test('AC-18: a case solved with the keyboard only, focus always visible, Escape back to the word', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  // Open a word's panel and close it with Escape.
  const fly = word(page, 'Why "fly"?');
  await tabTo(page, fly);
  await page.keyboard.press('Enter');
  await expect(panel(page)).toBeVisible();
  await expect(panel(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await expect(fly).toBeFocused();
  // Cross out line 3 with Space, then line 4 with Enter and back.
  await tabTo(page, line(page, 3));
  await page.keyboard.press('Space');
  await expect(line(page, 3)).toHaveAttribute('aria-pressed', 'true');
  await tabTo(page, line(page, 4));
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(line(page, 4)).toHaveAttribute('aria-pressed', 'false');
  await tabTo(page, retrain(page));
  await page.keyboard.press('Enter');
  await expect(sentence(page)).toHaveText('Penguins are birds that swim.');
  await expect(resultLine(page)).toHaveText('You crossed out 1. Best possible: 1. Tries: 1. Perfect.');
  expect(await page.evaluate(() => document.activeElement?.textContent)).toBe('Retrain');
  await expect(retrain(page)).toBeFocused();
  expect((await focusRing(page)).ring).toBe(true);
  // The polite region has the new sentence and its message.
  const region = main(page).getByTestId('announce');
  await expect(region).toHaveAttribute('aria-live', 'polite');
  await expect(region).toHaveText('Penguins are birds that swim. Fixed. Now it says only what line 1 says. Tries: 1.');
  // The panel of the new sentence, by keyboard: Shift+Tab back to "swim", open, Escape.
  const swim = word(page, 'Why "swim"?');
  await tabTo(page, swim, true);
  await page.keyboard.press('Enter');
  await expect(panel(page).getByTestId('candidates').locator('li')).toHaveText(['swim 1 time (chosen)', 'fly 1 time']);
  await expect(panel(page).getByTestId('panel-note')).toHaveText('A tie: the line higher up wins.');
  await page.keyboard.press('Escape');
  await expect(swim).toBeFocused();
  // The memory control, by keyboard.
  const summary = main(page).getByText('What if it remembered more?', { exact: true });
  await tabTo(page, summary);
  await page.keyboard.press('Enter');
  const select = main(page).getByTestId('memory');
  await tabTo(page, select);
  await select.selectOption('4');
  await expect(main(page).getByTestId('memory-sentence')).toHaveText('Penguins are birds that swim.');
  await expect(sentence(page)).toHaveText('Penguins are birds that swim.');
});

test.describe('AC-46 on a phone with touch, the solved result comes into view', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });

  for (const [id, lines] of Object.entries(SOLVE)) {
    test(`case ${id}: a tap on "Retrain" that solves shows "You crossed out ...", focus on "Retrain"`, async ({ page }) => {
      await page.goto(`/#/case/${id}`);
      await expect(sentence(page)).toBeVisible();
      for (const n of lines) await line(page, n).tap();
      const before = await page.evaluate(() => window.scrollY);
      await retrain(page).tap();
      await expect(resultLine(page)).toBeVisible();
      await expect(resultLine(page)).toHaveText(/^You crossed out /);
      await inViewport(page, resultLine(page));
      await expect(retrain(page)).toBeFocused();
      // The page moved for the player, not by the player: it scrolled down by itself.
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(before);
      // "Next case" came into view with it.
      await inViewport(page, main(page).getByRole('link', { name: 'Next case', exact: true }));
    });
  }
});

// R2.1-2: other common phones, also with the page scrolled a little before the tap. The whole head of the result,
// "Why it was false" and "Next case" included, ends in view.
for (const vp of [
  { width: 390, height: 844, scrolled: 0 },
  { width: 390, height: 844, scrolled: 60 },
  { width: 412, height: 915, scrolled: 0 },
  { width: 375, height: 812, scrolled: 40 },
  { width: 360, height: 640, scrolled: 0 },
]) {
  test.describe(`R2.1-2 at ${vp.width} by ${vp.height}, scrolled ${vp.scrolled} px first`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, hasTouch: true, isMobile: true });

    test('cases 01, 07 and 13: after a solving tap, the result line, "Why it was false" and "Next case" are in view', async ({ page }) => {
      for (const [id, lines] of Object.entries(SOLVE)) {
        await page.goto(`/#/case/${id}`);
        await expect(sentence(page)).toBeVisible();
        for (const n of lines) await line(page, n).tap();
        await page.evaluate((y) => window.scrollTo(0, y), vp.scrolled);
        await retrain(page).tap();
        await expect(resultLine(page)).toBeVisible();
        await inViewport(page, resultLine(page));
        await inViewport(page, main(page).locator('.result-head .why'));
        await inViewport(page, main(page).getByRole('link', { name: 'Next case', exact: true }));
        await expect(retrain(page)).toBeFocused();
      }
    });
  });
}

// The 1280 by 800 clause must not depend on the machine's fonts: CI's Ubuntu draws in DejaVu Sans, wider and taller
// than the session's default, and a single-column page scrolled 40 px there (Manager's re-check at 7b9fb19). Each
// font is forced on the whole page; a font the machine lacks falls back, so the step still runs. D-42; since
// milestone 3 the result starts level with "Retrain" (D-46), so its head ends lower (564 to 717 px in these fonts).
for (const font of ['', 'DejaVu Sans', 'Liberation Serif', 'DejaVu Sans Mono']) {
  for (const vp of [
    { width: 1280, height: 800 },
    { width: 1024, height: 768 },
  ]) {
    test(`AC-46 at ${vp.width} by ${vp.height}, font ${font || 'the default'}: the result is in view with room to spare, and the page does not scroll`, async ({ page }) => {
      await page.setViewportSize(vp);
      if (font) {
        await page.addInitScript((f) => {
          document.addEventListener('DOMContentLoaded', () => {
            const style = document.createElement('style');
            style.textContent = `*{font-family:"${f}" !important}`;
            document.head.append(style);
          });
        }, font);
      }
      for (const [id, lines] of Object.entries(SOLVE)) {
        await page.goto(`/#/case/${id}`);
        await expect(sentence(page)).toBeVisible();
        if (font) expect(await sentence(page).evaluate((el) => getComputedStyle(el).fontFamily)).toContain(font);
        for (const n of lines) await line(page, n).click();
        expect(await page.evaluate(() => window.scrollY)).toBe(0);
        await retrain(page).click();
        await expect(resultLine(page)).toBeVisible();
        expect(await page.evaluate(() => window.scrollY), `case ${id}`).toBe(0);
        // The whole head ("Why it was false", "Next case") ends at least 40 px above the screen's bottom (D-46).
        const head = (await main(page).locator('.result-head').boundingBox())!;
        expect(head.y + head.height, `case ${id}`).toBeLessThanOrEqual(vp.height - 40);
        await expect(retrain(page)).toBeFocused();
      }
    });
  }
}

test.describe('AC-47 a route opened after the first opens at the top', () => {
  test.use({ viewport: { width: 375, height: 667 } });

  test('from a solved case 07 scrolled down, "Next case" opens case 8 at the top, focus on its heading', async ({ page }) => {
    await page.goto('/#/case/07');
    for (const n of SOLVE['07']) await line(page, n).click();
    await retrain(page).click();
    await expect(resultLine(page)).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await main(page).getByRole('link', { name: 'Next case', exact: true }).click();
    await expect(page).toHaveURL(/#\/case\/08$/);
    await expect(main(page).getByRole('heading', { level: 1 })).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await inViewport(page, page.locator('header.top-bar'));
    await inViewport(page, main(page).locator('.case-label'));
    await expect(main(page).locator('.case-label')).toHaveText('Case 8');
  });

  test('R2.1-1: Back and Forward also open at the top, focus on the heading', async ({ page }) => {
    await page.goto('/#/case/12');
    for (const n of MORE['12']) await line(page, n).click();
    await retrain(page).click();
    await expect(resultLine(page)).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await main(page).getByRole('link', { name: 'Next case', exact: true }).click();
    await expect(main(page).locator('.case-label')).toHaveText('Case 13');
    await expect(main(page).getByRole('heading', { level: 1 })).toBeFocused();
    const atTop = async (label: string) => {
      await expect(main(page).locator('.case-label')).toHaveText(label);
      await expect(main(page).getByRole('heading', { level: 1 })).toBeFocused();
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      await inViewport(page, page.locator('header.top-bar'));
      await inViewport(page, main(page).locator('.case-label'));
    };
    for (const y of [500, 2000]) {
      await page.evaluate((to) => window.scrollTo(0, to), y);
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
      await page.goBack();
      await atTop('Case 12');
      await page.evaluate((to) => window.scrollTo(0, to), y - 200);
      await page.goForward();
      await atTop('Case 13');
    }
    // From another history state: 13 to 14 by "Next case", then Back twice and Forward twice, each from a scroll.
    for (const n of SOLVE['13']) await line(page, n).click();
    await retrain(page).click();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await main(page).getByRole('link', { name: 'Next case', exact: true }).click();
    await atTop('Case 14');
    for (const [go, label] of [
      ['back', 'Case 13'],
      ['back', 'Case 12'],
      ['forward', 'Case 13'],
      ['forward', 'Case 14'],
    ] as const) {
      await page.evaluate(() => window.scrollTo(0, 400));
      if (go === 'back') await page.goBack();
      else await page.goForward();
      await atTop(label);
    }
    // A reload opens at the top too.
    await page.evaluate(() => window.scrollTo(0, 300));
    await page.reload();
    await expect(main(page).locator('.case-label')).toHaveText('Case 14');
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test('the same for every route opened after the first: case 24 to "Next case" (case 1), then a route that does not exist', async ({ page }) => {
    await page.goto('/#/case/24');
    for (const n of MORE['24']) await line(page, n).click();
    await retrain(page).click();
    await expect(resultLine(page)).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await main(page).getByRole('link', { name: 'Next case', exact: true }).click();
    await expect(page).toHaveURL(/#\/case\/01$/);
    // The route is drawn when the hashchange event comes, after the address changes: wait for its focus.
    await expect(main(page).getByRole('heading', { level: 1 })).toBeFocused();
    await expect(main(page).locator('.case-label')).toHaveText('Case 1');
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await inViewport(page, main(page).locator('.case-label'));
    // A route typed by hand after scrolling.
    await page.evaluate(() => window.scrollTo(0, 400));
    await page.evaluate(() => (location.hash = '#/nowhere'));
    await expect(main(page).getByRole('heading', { level: 1 })).toHaveText('Nothing here.');
    await expect(main(page).getByRole('heading', { level: 1 })).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await inViewport(page, page.locator('header.top-bar'));
  });
});

test('R2.1-4 and CR-2: reading the AI\'s section gives its current sentence once as one text, in three states', async ({ page }) => {
  await page.goto('/');
  const ai = main(page).locator('section.ai');
  const count = (snap: string, text: string) => snap.split(text).length - 1;
  const check = async (said: string, absent: RegExp | null) => {
    const snap = await ai.ariaSnapshot();
    expect(count(snap, said), snap).toBe(1);
    // The sentence as text comes before the word buttons, which keep AC-14's names.
    expect(snap.indexOf(said)).toBeLessThan(snap.indexOf('button "Why'));
    if (absent) expect(snap).not.toMatch(absent);
  };
  // The first screen.
  await check('Penguins are birds that fly at night.', null);
  // After a retrain.
  await line(page, 2).click();
  await retrain(page).click();
  await expect(sentence(page)).toHaveText('Penguins are birds that swim.');
  await check('Penguins are birds that swim.', null);
  // After "Start over": nothing of the retrain is left.
  await main(page).getByRole('button', { name: 'Start over', exact: true }).click();
  await expect(sentence(page)).toHaveText('Penguins are birds that fly at night.');
  await check('Penguins are birds that fly at night.', /swim|Fixed|Tries/);
  // The region takes no visible space.
  const box = await main(page).getByTestId('announce').boundingBox();
  expect(box!.width * box!.height).toBeLessThanOrEqual(1);
});
