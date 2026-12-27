import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * Milestone 3 in a real browser, against `vite preview` built without Supabase env: AC-21 (the case list), AC-22
 * (progress kept across a reload, the home page, a blocked storage, two tabs), AC-23 ("Send to a friend" through the
 * share sheet, the clipboard, and neither), AC-48 and AC-49 (the accessibility tree of the AI's section and of the
 * page), and AC-50 (the case with the most lines on a short laptop window). Steps wait for conditions, never for time.
 */

interface BookCase {
  id: string;
  chapter: number;
  start: string;
  lines: string[];
  best: number;
}
const BOOK = JSON.parse(readFileSync('src/data/cases.json', 'utf8')) as { cases: BookCase[] };
const PROGRESS = 'nobody-said-that.progress';
const URL = 'https://nobody-said-that.hintwise.org/#/case/';

const main = (page: Page) => page.locator('main#app');
const sentence = (page: Page) => main(page).getByTestId('sentence');
const line = (page: Page, n: number) => main(page).locator(`button.line[data-line="${n}"]`);
const retrain = (page: Page) => main(page).getByRole('button', { name: 'Retrain', exact: true });
const startOver = (page: Page) => main(page).getByRole('button', { name: 'Start over', exact: true });
const resultLine = (page: Page) => main(page).getByTestId('result-line');
const label = (page: Page) => main(page).locator('.case-label');
const shareButton = (page: Page) => main(page).getByRole('button', { name: 'Send to a friend', exact: true });

async function noSidewaysScroll(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(scroll).toBeLessThanOrEqual(client);
}

/** The element's box is wholly inside the viewport. */
async function wholly(page: Page, target: Locator, what: string) {
  const box = (await target.boundingBox())!;
  const vp = page.viewportSize()!;
  expect(box.y, `${what} top`).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height, `${what} bottom`).toBeLessThanOrEqual(vp.height);
}

async function solve(page: Page, lines: number[]) {
  for (const n of lines) await line(page, n).click();
  await retrain(page).click();
  await expect(resultLine(page)).toBeVisible();
}

for (const size of [
  { width: 375, height: 667 },
  { width: 1280, height: 800 },
]) {
  test.describe(`AC-21 at ${size.width} by ${size.height}`, () => {
    test.use({ viewport: size });

    test('the top bar\'s "Cases" opens the list: four chapters, 24 cases, "Solved 0 of 24"; a case opens from it', async ({ page }) => {
      await page.goto('/');
      await expect(label(page)).toHaveText('Case 1');
      await page.locator('header.top-bar').getByRole('link', { name: 'Cases', exact: true }).click();
      await expect(page).toHaveURL(/#\/cases$/);
      await expect(main(page).getByRole('heading', { level: 1 })).toHaveText('Cases');
      await expect(main(page).getByRole('heading', { level: 1 })).toBeFocused();
      await expect(main(page).getByTestId('solved-count')).toHaveText('Solved 0 of 24');
      await expect(main(page).getByRole('heading', { level: 2 })).toHaveText([
        'Chapter 1: One bad vote',
        'Chapter 2: Outvoted',
        'Chapter 3: One lie hides another',
        'Chapter 4: Big notebooks',
      ]);
      await expect(main(page).locator('a.case-link')).toHaveCount(24);
      await expect(main(page).getByTestId('mark')).toHaveText(Array(24).fill('Not solved yet'));
      await expect(page.locator('header.top-bar').getByRole('link', { name: 'Cases', exact: true })).toHaveAttribute('aria-current', 'page');
      await noSidewaysScroll(page);
      // Each link is a touch target.
      for (const box of await main(page).locator('a.case-link').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) expect(box).toBeGreaterThanOrEqual(44);
      await main(page).locator('a.case-link[data-case="20"]').click();
      await expect(page).toHaveURL(/#\/case\/20$/);
      await expect(label(page)).toHaveText('Case 20');
      await expect(main(page).getByTestId('start')).toHaveText('A bicycle');
      await noSidewaysScroll(page);
    });

    test('#/case/99 says "There is no case with that number." with a link to the list', async ({ page }) => {
      await page.goto('/#/case/99');
      await expect(main(page).getByRole('heading', { level: 1 })).toHaveText('There is no case with that number.');
      await main(page).getByRole('link', { name: 'See all cases', exact: true }).click();
      await expect(page).toHaveURL(/#\/cases$/);
      await expect(main(page).locator('a.case-link')).toHaveCount(24);
      await noSidewaysScroll(page);
    });
  });
}

test.describe('AC-22 progress kept in this browser', () => {
  test('case 01 solved, then a reload: still marked solved with its lines and tries; the home page opens case 2', async ({ page }) => {
    await page.goto('/');
    await line(page, 4).click();
    await retrain(page).click();
    await expect(main(page).getByTestId('message')).toHaveText('It still says that.');
    await line(page, 4).click();
    await solve(page, [2, 3]);
    await expect(resultLine(page)).toHaveText('You crossed out 2. Best possible: 1. Tries: 2.');
    expect(await page.evaluate((k) => localStorage.getItem(k), PROGRESS)).toBe('{"solves":{"01":{"lines":2,"tries":2}}}');
    await page.reload();
    await expect(label(page)).toHaveText('Case 2');
    await expect(sentence(page)).toHaveText('Bats are mammals that lay eggs.');
    await page.goto('/#/cases');
    const one = main(page).locator('a.case-link[data-case="01"]');
    await expect(one.getByTestId('mark')).toHaveText('Solved');
    await expect(one.getByTestId('record')).toHaveText('Crossed out 2 (best 1), tries: 2.');
    await expect(main(page).getByTestId('solved-count')).toHaveText('Solved 1 of 24');
    // A better solve later replaces the record: "Perfect".
    await one.click();
    await solve(page, [2]);
    await page.reload();
    await page.goto('/#/cases');
    await expect(one.getByTestId('mark')).toHaveText('Perfect');
    await expect(one.getByTestId('record')).toHaveText('Crossed out 1 (best 1), tries: 1.');
  });

  test('with every case solved, the home page opens case 01 with "You have solved all 24."', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(
      ([k, all]) => localStorage.setItem(k, JSON.stringify({ solves: all })),
      [PROGRESS, Object.fromEntries(BOOK.cases.map((c) => [c.id, { lines: c.best, tries: 1 }]))] as const,
    );
    await page.reload();
    await expect(main(page).getByTestId('case-note')).toHaveText('You have solved all 24.');
    await expect(label(page)).toHaveText('Case 1');
    await expect(sentence(page)).toHaveText('Penguins are birds that fly at night.');
  });

  test('with localStorage blocked, the cases can still be played, and the page remembers them while it is open', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        configurable: true,
        get() {
          throw new DOMException('The operation is insecure.', 'SecurityError');
        },
      });
    });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/');
    expect(await page.evaluate(() => {
      try {
        return typeof window.localStorage;
      } catch {
        return 'blocked';
      }
    })).toBe('blocked');
    await expect(label(page)).toHaveText('Case 1');
    await solve(page, [2]);
    await main(page).getByRole('link', { name: 'Next case', exact: true }).click();
    await expect(label(page)).toHaveText('Case 2');
    await solve(page, [3]);
    // The biggest notebook plays too.
    await page.evaluate(() => (location.hash = '#/case/24'));
    await expect(label(page)).toHaveText('Case 24');
    await solve(page, [1, 2, 3, 5]);
    await expect(sentence(page)).toHaveText('A spider is an animal with eight legs.');
    await page.evaluate(() => (location.hash = '#/cases'));
    await expect(main(page).getByTestId('solved-count')).toHaveText('Solved 3 of 24');
    // The light and dark switch still works.
    await page.getByRole('button', { name: /^Switch to (dark|light) mode$/ }).click();
    expect(errors).toEqual([]);
  });

  test('two tabs of one browser: a solve in one shows in the other\'s open list, and neither undoes the other', async ({ context }) => {
    const list = await context.newPage();
    const play = await context.newPage();
    await list.goto('/#/cases');
    await expect(list.getByTestId('solved-count')).toHaveText('Solved 0 of 24');
    // R3.1-2: the list's player has the focus on a link further down.
    await list.locator('a.case-link[data-case="12"]').focus();
    // R3.2-1: the player then scrolls the list away from the focused link; the redraw must not bring it back.
    await list.evaluate(() => window.scrollTo(0, 0));
    expect(await list.evaluate(() => window.scrollY)).toBe(0);
    await play.goto('/#/case/05');
    await solve(play, [2]);
    await expect(list.getByTestId('solved-count')).toHaveText('Solved 1 of 24');
    await expect(list.locator('a.case-link[data-case="12"]')).toBeFocused();
    expect(await list.evaluate(() => window.scrollY)).toBe(0);
    await list.keyboard.press('Tab');
    await expect(list.locator('a.case-link[data-case="13"]')).toBeFocused();
    await expect(list.locator('a.case-link[data-case="05"]').getByTestId('mark')).toHaveText('Perfect');
    // The list tab solves a case too; the other tab's record stays.
    await list.locator('a.case-link[data-case="06"]').click();
    await solve(list, [1]);
    expect(await play.evaluate((k) => JSON.parse(localStorage.getItem(k)!), PROGRESS)).toEqual({ solves: { '05': { lines: 1, tries: 1 }, '06': { lines: 1, tries: 1 } } });
  });
});

test.describe('AC-23 "Send to a friend"', () => {
  test('uses the share sheet where navigator.share exists', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { shared: unknown[] };
      w.shared = [];
      Object.defineProperty(Navigator.prototype, 'share', { configurable: true, value: async (data: unknown) => void w.shared.push(data) });
    });
    await page.goto('/#/case/13');
    await line(page, 3).click();
    await retrain(page).click();
    await line(page, 3).click();
    await solve(page, [1, 4]);
    await shareButton(page).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { shared: unknown[] }).shared)).toEqual([
      { text: `Nobody Said That, case 13: crossed out 2 (best 2), tries: 2. ${URL}13` },
    ]);
    await expect(main(page).getByTestId('share-status')).toHaveText('');
  });

  test('without it, copies the text and shows "Copied"', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addInitScript(() => {
      delete (Navigator.prototype as unknown as Record<string, unknown>).share;
    });
    await page.goto('/');
    await solve(page, [2]);
    await shareButton(page).click();
    await expect(main(page).getByTestId('share-status')).toHaveText('Copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`Nobody Said That, case 1: crossed out 1 (best 1), tries: 1. ${URL}01`);
    await expect(main(page).locator('.share-fallback')).toBeHidden();
  });

  test('when copying fails, the text is shown selected, with the focus on it', async ({ page }) => {
    await page.addInitScript(() => {
      delete (Navigator.prototype as unknown as Record<string, unknown>).share;
      Object.defineProperty(Clipboard.prototype, 'writeText', { configurable: true, value: () => Promise.reject(new DOMException('Denied', 'NotAllowedError')) });
    });
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/#/case/24');
    await solve(page, [1, 2, 3, 6]);
    await shareButton(page).click();
    const field = main(page).getByLabel('Copying did not work. Copy this text:');
    await expect(field).toBeVisible();
    const text = `Nobody Said That, case 24: crossed out 4 (best 4), tries: 1. ${URL}24`;
    await expect(field).toHaveValue(text);
    await expect(field).toBeFocused();
    expect(await field.evaluate((e: HTMLTextAreaElement) => [e.selectionStart, e.selectionEnd, window.getSelection()?.toString() ?? ''])).toEqual([0, text.length, text]);
    await expect(main(page).getByTestId('share-status')).toHaveText('');
    await noSidewaysScroll(page);
  });
});

test.describe('AC-48 and AC-49 what a screen reader reads (case 01)', () => {
  const WORDS: Record<string, string[]> = {
    'Penguins are birds that fly at night.': ['birds', 'that', 'fly', 'at', 'night'],
    'Penguins are birds that swim.': ['birds', 'that', 'swim'],
  };
  const count = (text: string, part: string) => text.split(part).length - 1;

  /** The AI's section reads its current sentence once, as one text, and each word and the mark are AC-14's buttons. */
  async function readsOnce(page: Page, said: string) {
    await expect(sentence(page)).toHaveText(said);
    const ai = main(page).locator('section.ai');
    const snap = await ai.ariaSnapshot();
    expect(count(snap, said), snap).toBe(1);
    // As one text node of the tree: one line of the snapshot holds it whole.
    expect(snap.split('\n').filter((l) => l.includes(said)), snap).toHaveLength(1);
    for (const w of WORDS[said] ?? []) await expect(ai.getByRole('button', { name: `Why "${w}"?`, exact: true })).toHaveCount(1);
    await expect(ai.getByRole('button', { name: 'Why does it stop here?', exact: true })).toHaveCount(said === "I don't know anything about that." ? 0 : 1);
    return snap;
  }

  test('AC-48: the sentence once as one text, on the first screen, after "Retrain" and after "Start over"', async ({ page }) => {
    await page.goto('/');
    await readsOnce(page, 'Penguins are birds that fly at night.');
    await line(page, 2).click();
    await retrain(page).click();
    await readsOnce(page, 'Penguins are birds that swim.');
    await startOver(page).click();
    await readsOnce(page, 'Penguins are birds that fly at night.');
    // R2.2-1: a retrain to "I don't know anything about that." reads it once too.
    await line(page, 1).click();
    await retrain(page).click();
    await readsOnce(page, "I don't know anything about that.");
    // And a second "Start over" in a row (R2.1-3).
    await startOver(page).click();
    await line(page, 3).click();
    await startOver(page).click();
    const snap = await readsOnce(page, 'Penguins are birds that fly at night.');
    expect(snap).toContain('Started over again. It says: Penguins are birds that fly at night.');
  });

  test('AC-49: after a solve and "Start over", no "Fixed." anywhere in the tree, and no "Penguins are birds that swim." in the AI\'s section or the region', async ({ page }) => {
    await page.goto('/');
    await solve(page, [2]);
    expect(await page.locator('body').ariaSnapshot()).toContain('Fixed.');
    await startOver(page).click();
    await expect(sentence(page)).toHaveText('Penguins are birds that fly at night.');
    const tree = await page.locator('body').ariaSnapshot();
    expect(tree).not.toContain('Fixed.');
    expect(tree).not.toMatch(/You crossed out|Tries: 1\./);
    expect(await main(page).locator('section.ai').ariaSnapshot()).not.toContain('Penguins are birds that swim.');
    await expect(main(page).getByTestId('announce')).not.toContainText('Penguins are birds that swim.');
    await expect(main(page).getByTestId('announce')).toHaveText('Started over. It says: Penguins are birds that fly at night.');
    // The notebook's line 1 keeps its words.
    await expect(line(page, 1)).toContainText('Penguins are birds that swim.');
  });
});

// AC-50: the "Big notebooks" case with the most lines, on a short laptop window, in the page's own font and in
// DejaVu Sans (CI's Ubuntu font, forced as AC-46's desktop step does). The player scrolls just far enough to see all
// of "Retrain", then clicks it to solve. 960 by 600 and 1280 by 800 are run as well (CR-3 measured them too).
const BIGGEST = BOOK.cases.filter((c) => c.chapter === 4).reduce((a, b) => (b.lines.length > a.lines.length ? b : a));
const BIGGEST_SET: Record<string, number[]> = { '24': [1, 2, 3, 5] };
for (const font of ['', 'DejaVu Sans']) {
  for (const vp of [
    { width: 1366, height: 657 },
    { width: 1280, height: 720 },
    { width: 960, height: 600 },
    { width: 1280, height: 800 },
  ]) {
    test(`AC-50 at ${vp.width} by ${vp.height}, font ${font || 'the page\'s own'}: case ${BIGGEST.id} (${BIGGEST.lines.length} lines) solved by a click keeps "Retrain" and the result's first line in view`, async ({ page }) => {
      expect(BIGGEST.lines.length).toBe(14);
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
      await page.goto(`/#/case/${BIGGEST.id}`);
      await expect(sentence(page)).toBeVisible();
      if (font) expect(await sentence(page).evaluate((el) => getComputedStyle(el).fontFamily)).toContain(font);
      for (const n of BIGGEST_SET[BIGGEST.id]) await line(page, n).click();
      // Just far enough that "Retrain" is wholly in view.
      await retrain(page).evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
      expect(await page.evaluate(() => window.scrollY), 'the notebook is taller than the window').toBeGreaterThan(0);
      await wholly(page, retrain(page), 'Retrain before the click');
      await retrain(page).click();
      await expect(resultLine(page)).toHaveText(/^You crossed out 4\./);
      await wholly(page, retrain(page), 'Retrain');
      await expect(retrain(page)).toBeFocused();
      await wholly(page, resultLine(page), 'the result\'s first line');
      // The AI's new sentence is beside them (its section stays in view, D-46).
      await wholly(page, sentence(page), 'the AI\'s new sentence');
      await expect(sentence(page)).toHaveText('A spider is an animal with eight legs.');
    });
  }
}

// R3.1-1: from 960 px the AI's section is sticky (D-46), but only inside its own row (D-50). After a solve, the player
// opens "What if it remembered more?", scrolls to the bottom to read it, then goes back with Shift+Tab through the
// result's controls: the section must cover neither the result nor any focused control. Short and long cases, on short
// and common windows, in the page's font and DejaVu Sans.
const SETS: Record<string, number[]> = { '01': [2], '07': [2, 3], '24': [1, 2, 3, 5] };
for (const [font, sizes] of [
  ['', [{ width: 1366, height: 657 }, { width: 960, height: 600 }, { width: 1024, height: 600 }, { width: 1280, height: 800 }]],
  ['DejaVu Sans', [{ width: 1366, height: 657 }, { width: 960, height: 600 }]],
] as const) {
  for (const vp of sizes) {
    test(`R3.1-1 at ${vp.width} by ${vp.height}, font ${font || 'the page\'s own'}: scrolled after a solve, the AI's section covers neither the result nor the focus`, async ({ page }) => {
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
      for (const [id, lines] of Object.entries(SETS)) {
        await page.goto(`/#/case/${id}`);
        await expect(label(page)).toHaveText(`Case ${Number(id)}`);
        for (const n of lines) await line(page, n).click();
        await retrain(page).evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
        await retrain(page).click();
        await expect(resultLine(page)).toBeVisible();
        await main(page).locator('details.memory summary').focus();
        await page.keyboard.press('Enter');
        await page.keyboard.press('Tab');
        await expect(main(page).getByTestId('memory')).toBeFocused();
        // Read down to the bottom, in steps, as a player scrolls.
        const end = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
        for (let y = 0; y <= end + 40; y += 80) {
          await page.evaluate((to) => window.scrollTo(0, to), Math.min(y, end));
          const overlap = await page.evaluate(() => {
            const a = document.querySelector('section.ai')!.getBoundingClientRect();
            const r = document.querySelector('section.result')!.getBoundingClientRect();
            return Math.max(0, Math.min(a.bottom, r.bottom) - Math.max(a.top, r.top)) * Math.max(0, Math.min(a.right, r.right) - Math.max(a.left, r.left));
          });
          expect(overlap, `case ${id} at scrollY ${y}`).toBe(0);
        }
        // Back through the memory control, "Send to a friend" and "Next case": each focused control is what is on top.
        for (const name of ['What if it remembered more?', 'Send to a friend', 'Next case']) {
          await page.keyboard.press('Shift+Tab');
          const hit = await page.evaluate(() => {
            const e = document.activeElement as HTMLElement;
            const b = e.getBoundingClientRect();
            // Five points inside the control's shape (the buttons are pills: hit testing follows their rounded corners).
            const [cx, cy, r] = [(b.left + b.right) / 2, (b.top + b.bottom) / 2, Math.min(b.height, b.width) / 2];
            const pts = [[cx, cy], [b.left + r, cy], [b.right - r, cy], [cx, b.top + 3], [cx, b.bottom - 3]];
            return { name: e.textContent!.trim(), covered: pts.filter(([x, y]) => { const t = document.elementFromPoint(x, y); return !t || !e.contains(t); }).length, top: b.top, bottom: b.bottom };
          });
          expect(hit.name, `case ${id}`).toBe(name);
          expect(hit.covered, `case ${id}: "${name}" at ${Math.round(hit.top)}..${Math.round(hit.bottom)}`).toBe(0);
        }
      }
    });
  }
}
