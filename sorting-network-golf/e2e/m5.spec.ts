// Milestone 5 in a real browser: the whole game by keyboard (AC-34), axe in light and dark (AC-35), the phone
// walkthrough (AC-37), the page before and without its script (AC-38), and the findings and observations carried
// to this milestone (R3.2-4, R4.2-2, acceptance/m1.md to m4.md).
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';

const KEY = 'sng.progress.v1';
const FIXTURE_4 = '12 34 13 24 23';
const HOLE_7_PAR = '12 34 56 78 13 24 57 68 23 67 15 26 37 48 35 46 23 45 67';
const CARD = '#/card/v1/2-12~4-1234132423';
/** The device's width in the phone steps: with `isMobile` the layout viewport grows with the page, so compare with this (manager KNOWLEDGE, 2026-12-27). */
const PHONE = { width: 375, height: 667 };

const wire = (page: Page, w: number) => page.getByRole('button', { name: `Wire ${w}`, exact: true });
const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const live = (page: Page) => page.locator('[aria-live="polite"]');

async function addAll(page: Page, text: string, tap = false) {
  for (const p of text.split(' ').filter(Boolean)) {
    for (const d of p) {
      if (tap) await wire(page, Number(d)).tap();
      else await wire(page, Number(d)).click();
    }
  }
}

/**
 * R5.1-1: the page's font made a wide one, as on GitHub's runner, where `system-ui` falls back to DejaVu Sans
 * (this session's own falls back to a narrower one). 'default' leaves the page's own font.
 */
const FONTS = ['default', 'DejaVu Sans', 'Liberation Sans'] as const;
async function forceFont(page: Page, font: (typeof FONTS)[number]) {
  if (font === 'default') return;
  await page.addInitScript((f) => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = `body { font-family: "${f}" !important; }`;
      document.head.append(style);
    });
  }, font);
}
async function blockStorage(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
  });
}

/** How far the page itself scrolls sideways, against the device's width (not `innerWidth`, which grows with the page). */
const sidewaysOf = (page: Page, width: number) =>
  page.evaluate((w) => {
    window.scrollTo(10_000, window.scrollY);
    const moved = window.scrollX;
    window.scrollTo(0, window.scrollY);
    return Math.max(document.documentElement.scrollWidth - w, moved);
  }, width);

/** The element that has the focus, inside the theme switch's shadow root too, and whether its outline is shown. */
async function focused(page: Page) {
  return page.evaluate(() => {
    let el = document.activeElement as Element | null;
    while (el && (el as HTMLElement).shadowRoot?.activeElement) el = (el as HTMLElement).shadowRoot!.activeElement;
    if (!el || el === document.body) return { name: '(the page)', outlined: false, style: '' };
    const cs = getComputedStyle(el);
    const width = parseFloat(cs.outlineWidth);
    const r = el.getBoundingClientRect();
    return {
      name: (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 60),
      // Visibly outlined: a solid outline at least 2 px wide, shown because the keyboard moved the focus, on a box with a size.
      outlined: el.matches(':focus-visible') && cs.outlineStyle !== 'none' && width >= 2 && r.width > 0 && r.height > 0,
      style: `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}`,
    };
  });
}

/** Presses Tab (or Shift+Tab) until the focus is on the control named `name`; every stop on the way is outlined. */
async function tabTo(page: Page, name: string | RegExp, back = false) {
  const seen: string[] = [];
  for (let i = 0; i < 80; i++) {
    await page.keyboard.press(back ? 'Shift+Tab' : 'Tab');
    const f = await focused(page);
    seen.push(f.name);
    if (f.name !== '(the page)') expect(f.outlined, `${f.name}: ${f.style}`).toBe(true);
    if (typeof name === 'string' ? f.name === name : name.test(f.name)) return;
  }
  throw new Error(`no focus on ${name}; seen: ${seen.join(' | ')}`);
}

async function expectOutlined(page: Page, name: string | RegExp) {
  const f = await focused(page);
  if (typeof name === 'string') expect(f.name).toBe(name);
  else expect(f.name).toMatch(name);
  expect(f.outlined, `${f.name}: ${f.style}`).toBe(true);
}

test.describe('AC-34: the whole game by keyboard alone, the focus outlined at each step', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

  test('solve holes 1 and 3, remove a comparator, copy the link, open "How it works" and come back', async ({ page }) => {
    await page.goto('/');
    await expect(heading(page)).toHaveText('Hole 3: 4 wires');

    // Hole 1: its button, then the wire buttons with Enter.
    await tabTo(page, 'Hole 1, 2 wires');
    await page.keyboard.press('Enter');
    await expect(heading(page)).toHaveText('Hole 1: 2 wires');
    await expectOutlined(page, 'Hole 1, 2 wires');
    await tabTo(page, 'Wire 1');
    await page.keyboard.press('Enter');
    await expect(wire(page, 1)).toHaveAttribute('aria-pressed', 'true');
    await expectOutlined(page, 'Wire 1');
    await tabTo(page, 'Wire 2');
    await page.keyboard.press('Enter');
    await expect(page.locator('.solved-message')).toHaveText('Sorted in 1 stroke. Par.');
    await expectOutlined(page, 'Wire 2');

    // Hole 3: its button, back up the page, then the digits on the board.
    await tabTo(page, 'Hole 3, 4 wires', true);
    await page.keyboard.press('Enter');
    await expect(heading(page)).toHaveText('Hole 3: 4 wires');
    await tabTo(page, 'Board: hole 3, 4 wires');
    for (const d of FIXTURE_4.replaceAll(' ', '')) await page.keyboard.press(d);
    await expect(page.locator('.solved-message')).toHaveText('Sorted in 5 strokes. Par.');
    await expectOutlined(page, 'Board: hole 3, 4 wires');

    // Remove the last comparator: the focus goes to the list's heading, outlined.
    await tabTo(page, 'Remove comparator 5, wires 2 and 3');
    await page.keyboard.press('Enter');
    await expect(page.locator('.strokes b')).toHaveText('4');
    await expectOutlined(page, 'Comparators');

    // Copy the link: the best of hole 3 is kept, so the card has both holes.
    await tabTo(page, 'Copy link');
    await page.keyboard.press('Enter');
    await expect(page.locator('.copy-status')).toHaveText('Link copied.');
    await expectOutlined(page, 'Copy link');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(CARD);

    // "How it works", from the header, and back by its own link.
    await tabTo(page, 'How it works', true);
    await page.keyboard.press('Enter');
    await expect(heading(page)).toHaveText('How it works');
    await expectOutlined(page, 'How it works');
    await tabTo(page, 'Back to the course');
    await page.keyboard.press('Enter');
    await expect(heading(page)).toHaveText('Hole 3: 4 wires');
    await expectOutlined(page, 'Hole 3: 4 wires');
    // The next Tab goes on from there, not from the top of the page.
    await page.keyboard.press('Tab');
    await expectOutlined(page, 'Undo');
  });
});

test.describe('AC-35: axe finds no serious or critical issue', () => {
  const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

  async function axe(page: Page) {
    if (!(await page.evaluate(() => 'axe' in window))) await page.evaluate(AXE);
    return page.evaluate(async () => {
      const w = window as unknown as { axe: { run: (c: Document) => Promise<{ violations: { id: string; impact: string | null; nodes: { target: string[] }[] }[] }> } };
      const r = await w.axe.run(document);
      return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 5) }));
    });
  }

  for (const colorScheme of ['light', 'dark'] as const) {
    test.describe(colorScheme, () => {
      test.use({ colorScheme });

      test('CR-5, at 320 x 568 with the page\'s font and with DejaVu Sans: no serious issue on a solved hole and a card with a network shown; every box that scrolls is reached by Tab, outlined, and scrolls by the arrow keys', async ({ browser }) => {
        const CARD_7 = `#/card/v1/2-12~8-${HOLE_7_PAR.replaceAll(' ', '')}`;
        for (const font of ['default', 'DejaVu Sans'] as const) {
          const ctx = await browser.newContext({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true, colorScheme });
          const page = await ctx.newPage();
          await forceFont(page, font);
          const found: string[] = [];
          /** The boxes in the app that scroll sideways now: their names and whether they take the focus. */
          const scrollers = () =>
            page.evaluate(() =>
              [...document.querySelectorAll<HTMLElement>('#app *')]
                .filter((e) => ['auto', 'scroll'].includes(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth + 1 && e.getClientRects().length > 0)
                .map((e) => ({ name: e.getAttribute('aria-label'), tabIndex: e.tabIndex, cls: e.className })),
            );
          const screen = async (what: string, expected: string[]) => {
            expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe(colorScheme);
            for (const v of await axe(page)) if (v.impact === 'serious' || v.impact === 'critical') found.push(`${font}, ${what}: ${v.id} (${v.impact}) ${v.nodes.join(', ')}`);
            const boxes = await scrollers();
            // Each box that scrolls has a name and is in the tab order.
            for (const b of boxes) expect(b, `${font}, ${what}`).toEqual({ name: expect.any(String), tabIndex: 0, cls: b.cls });
            for (const name of expected) expect(boxes.map((b) => b.name), `${font}, ${what}`).toContain(name);
            for (const b of boxes) {
              await page.locator('.brand').focus();
              await tabTo(page, b.name as string);
              await expectOutlined(page, b.name as string);
              const box = page.getByRole('group', { name: b.name as string, exact: true });
              await box.evaluate((e) => (e.scrollLeft = 0));
              for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
              // The browser's keyboard scroll is animated: wait for it to move.
              await expect.poll(() => box.evaluate((e) => e.scrollLeft), { message: `${font}, ${what}: ${b.name} scrolls by the keys` }).toBeGreaterThan(0);
            }
            return boxes.map((b) => b.name);
          };
          // The play screen with holes 1 and 3 solved: the board scrolls, and with a wide font the scorecard's table too.
          await page.goto('/#/hole/1');
          await addAll(page, '12', true);
          await page.goto('/#/hole/3');
          await addAll(page, FIXTURE_4, true);
          await expect(page.locator('.solved-message')).toHaveText('Sorted in 5 strokes. Par.');
          const play = await screen('a solved hole', ['Board: hole 3, 4 wires']);
          // A friend's card with hole 7's network shown: its drawing scrolls in its box.
          await page.goto(`/${CARD_7}`);
          await expect(heading(page)).toHaveText('Their card');
          for (const hole of [1, 7]) await page.getByRole('button', { name: `Show their network (spoils hole ${hole})` }).tap();
          const card = await screen('their card, networks shown', ['Their network for hole 7']);
          test.info().annotations.push({ type: `boxes that scroll, ${colorScheme}, ${font}`, description: JSON.stringify({ play, card }) });
          // The boxes that do not scroll are still named and reachable, so the tab order does not change with the font.
          expect(await page.locator('.table-box').getAttribute('tabindex')).toBe('0');
          expect(await page.locator('.their-board').evaluateAll((els) => els.map((e) => [e.getAttribute('tabindex'), e.getAttribute('aria-label')]))).toEqual([
            ['0', 'Their network for hole 1'],
            ['0', 'Their network for hole 7'],
          ]);
          expect(found).toEqual([]);
          await ctx.close();
        }
      });

      test('the play screen unsolved and solved, "How it works", a valid card (hidden and shown), an invalid card and a page that does not exist', async ({ page }) => {
        const found: string[] = [];
        const minor: string[] = [];
        const check = async (screen: string) => {
          expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe(colorScheme);
          for (const v of await axe(page)) {
            const line = `${screen}: ${v.id} (${v.impact}) ${v.nodes.join(', ')}`;
            if (v.impact === 'serious' || v.impact === 'critical') found.push(line);
            else minor.push(line);
          }
        };
        await page.goto('/#/hole/3');
        await addAll(page, '12 34');
        await wire(page, 1).click();
        await check('play, unsolved, a wire chosen');
        await wire(page, 1).click();
        await addAll(page, '13 24 23');
        await expect(page.locator('.solved-message')).toHaveText('Sorted in 5 strokes. Par.');
        await check('play, solved');
        await page.goto('/#/how');
        await expect(heading(page)).toHaveText('How it works');
        await check('how it works');
        await page.goto(`/${CARD}`);
        await expect(heading(page)).toHaveText('Their card');
        await check('their card');
        await page.getByRole('button', { name: 'Show their network (spoils hole 3)' }).click();
        await check('their card, a network shown');
        await page.goto('/#/card/v1/4-12');
        await expect(heading(page)).toHaveText('This link is not a valid scorecard.');
        await check('an invalid card');
        await page.goto('/#/hole/9');
        await expect(heading(page)).toHaveText('There is no such page.');
        await check('not found');
        test.info().annotations.push({ type: 'axe, below serious', description: minor.join('\n') || 'none' });
        expect(found).toEqual([]);
      });
    });
  }
});

test.describe('AC-37: on a phone, 375 x 667', () => {
  test.use({ viewport: PHONE, isMobile: true, hasTouch: true, permissions: ['clipboard-read', 'clipboard-write'] });

  /** How far the page itself scrolls sideways, against the device's width. */
  const sideways = (page: Page) =>
    page.evaluate((w) => {
      window.scrollTo(10_000, window.scrollY);
      const moved = window.scrollX;
      window.scrollTo(0, window.scrollY);
      return Math.max(document.documentElement.scrollWidth - w, moved);
    }, PHONE.width);

  test('solve hole 1 and hole 3, open the scorecard, copy the link, open the card, open "How it works"; no route scrolls sideways', async ({ page, context }) => {
    await page.goto('/');
    expect(await sideways(page)).toBe(0);
    await page.getByRole('button', { name: 'Hole 1, 2 wires' }).tap();
    await addAll(page, '12', true);
    await expect(page.locator('.solved-message')).toHaveText('Sorted in 1 stroke. Par.');
    expect(await sideways(page)).toBe(0);
    await page.getByRole('button', { name: 'Hole 3, 4 wires' }).tap();
    await addAll(page, FIXTURE_4, true);
    await expect(page.locator('.solved-message')).toHaveText('Sorted in 5 strokes. Par.');
    expect(await sideways(page)).toBe(0);

    // The scorecard, under the list.
    const card = page.locator('.scorecard');
    await card.scrollIntoViewIfNeeded();
    await expect(card.getByRole('heading', { name: 'Scorecard' })).toBeInViewport();
    await expect(card.locator('.totals')).toHaveText('2 of 7 holes, at par');
    const table = await card.locator('table').boundingBox();
    expect(table!.x + table!.width).toBeLessThanOrEqual(PHONE.width);
    await page.getByRole('button', { name: 'Copy link', exact: true }).tap();
    await expect(page.locator('.copy-status')).toHaveText('Link copied.');
    const text = await page.evaluate(() => navigator.clipboard.readText());
    const link = text.slice(text.indexOf('http'));
    expect(link).toMatch(/#\/card\/v1\/2-12~4-1234132423$/);
    expect(await sideways(page)).toBe(0);

    // The card, in a fresh page of the same phone, with each network shown.
    const friend = await context.newPage();
    await friend.goto(link);
    await expect(heading(friend)).toHaveText('Their card');
    expect(await sideways(friend)).toBe(0);
    for (const hole of [1, 3]) await friend.getByRole('button', { name: `Show their network (spoils hole ${hole})` }).tap();
    expect(await sideways(friend)).toBe(0);
    await friend.getByRole('button', { name: 'Play the course' }).tap();
    await expect(heading(friend)).toHaveText('Hole 3: 4 wires');

    // "How it works", from the header.
    await page.getByRole('link', { name: 'How it works' }).tap();
    await expect(heading(page)).toHaveText('How it works');
    expect(await sideways(page)).toBe(0);

    // Every other route, and hole 7 at par.
    for (const route of ['#/hole/9', '#/card/v1/4-12', '#/hole/7']) {
      await page.goto(`/${route}`);
      await expect(heading(page)).toBeVisible();
      expect(await sideways(page), route).toBe(0);
    }
    await addAll(page, HOLE_7_PAR, true);
    await expect(page.locator('.solved-message')).toHaveText('Sorted in 19 strokes. Par.');
    expect(await sideways(page)).toBe(0);
  });

  test('hole 7 (milestone 2, Observation 2; suggestion 10; R5.1-1): the whole board is in the first screen, also with the storage note and a wide font', async ({ browser }) => {
    for (const font of FONTS) {
      for (const blocked of [false, true]) {
        const what = `${font}, ${blocked ? 'with the note' : 'without'}`;
        const ctx = await browser.newContext({ viewport: PHONE, isMobile: true, hasTouch: true });
        const page = await ctx.newPage();
        await forceFont(page, font);
        if (blocked) await blockStorage(page);
        await page.goto('/#/hole/7');
        await expect(page.locator('.storage-note')).toBeVisible({ visible: blocked });
        if (font !== 'default') expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toBe(`"${font}"`);
        const board = (await page.locator('.board').boundingBox())!;
        const count = (await page.locator('.failing').boundingBox())!;
        const hint = (await page.locator('.hint').boundingBox())!;
        // The board's bottom edge, wire 8's button included, is in the first screen; the instruction starts in it without the note.
        expect(board.y + board.height, what).toBeLessThanOrEqual(PHONE.height);
        expect(board.y + board.height - count.y, what).toBeLessThanOrEqual(PHONE.height);
        if (!blocked) expect(hint.y + 20, what).toBeLessThanOrEqual(PHONE.height);
        // The title and its three tools are one row; the title may take two lines inside it ("Hole 7:" / "8 wires"), never cut.
        const title = (await page.locator('.hole-title').boundingBox())!;
        const replay = (await page.getByRole('button', { name: 'Replay' }).boundingBox())!;
        expect(Math.abs(title.y + title.height / 2 - (replay.y + replay.height / 2)), what).toBeLessThan(8);
        expect(replay.height).toBeGreaterThanOrEqual(44);
        expect(replay.x + replay.width, what).toBeLessThanOrEqual(PHONE.width);
        const parts = await page.locator('.title-part').evaluateAll((els) => els.map((e) => [e.textContent, e.getBoundingClientRect().width <= e.parentElement!.getBoundingClientRect().width + 0.5]));
        expect(parts, what).toEqual([
          ['Hole 7:', true],
          ['8 wires', true],
        ]);
        expect(await sidewaysOf(page, PHONE.width), what).toBe(0);
        await ctx.close();
      }
    }
  });

  test('R5.1-1: at 320 and 375 px, with each font, no screen scrolls sideways (WCAG 1.4.10)', async ({ browser }) => {
    for (const width of [320, 375]) {
      for (const font of FONTS) {
        const ctx = await browser.newContext({ viewport: { width, height: 640 }, isMobile: true, hasTouch: true });
        const page = await ctx.newPage();
        await forceFont(page, font);
        await blockStorage(page);
        const found: string[] = [];
        for (const route of ['#/hole/1', '#/hole/7', '#/how', CARD, '#/card/v1/4-12', '#/hole/9']) {
          await page.goto(`/${route}`);
          await expect(heading(page)).toBeVisible();
          if (route === CARD) for (const hole of [1, 3]) await page.getByRole('button', { name: `Show their network (spoils hole ${hole})` }).tap();
          const over = await sidewaysOf(page, width);
          if (over !== 0) found.push(`${route}: ${over}`);
        }
        // Hole 7 at par, and the tools still in the screen.
        await page.goto('/#/hole/7');
        await addAll(page, HOLE_7_PAR, true);
        await expect(page.locator('.solved-message')).toHaveText('Sorted in 19 strokes. Par.');
        const over = await sidewaysOf(page, width);
        if (over !== 0) found.push(`hole 7 at par: ${over}`);
        const replay = (await page.getByRole('button', { name: 'Replay' }).boundingBox())!;
        expect(replay.x + replay.width, `${width} ${font}`).toBeLessThanOrEqual(width);
        expect(found, `${width} px, ${font}`).toEqual([]);
        await ctx.close();
      }
    }
  });

  test('the input values stay in view beside the wire buttons when the box scrolls (milestone 2, Observation 1)', async ({ page }) => {
    await page.goto('/#/hole/3');
    await addAll(page, '12 34 13 24', true);
    const board = page.locator('.board');
    expect(await board.evaluate((b) => b.scrollLeft)).toBeGreaterThan(0);
    const inView = () =>
      page.evaluate(() => {
        const box = document.querySelector('.board')!.getBoundingClientRect();
        const buttons = document.querySelector('.wire-buttons')!.getBoundingClientRect();
        return [...document.querySelectorAll('.input-digit')].map((d) => {
          const r = d.getBoundingClientRect();
          return { text: d.textContent, inBox: r.left >= box.left && r.right <= box.right && r.top >= box.top && r.bottom <= box.bottom, inColumn: r.right <= buttons.right };
        });
      });
    expect(await inView()).toEqual(['0', '1', '1', '0'].map((text) => ({ text, inBox: true, inColumn: true })));
    // A solved hole's real numbers too.
    await addAll(page, '23', true);
    await expect(page.locator('.solved-message')).toBeVisible();
    const numbers = await inView();
    expect(numbers.every((n) => n.inBox && n.inColumn && /^\d{1,2}$/.test(n.text ?? ''))).toBe(true);
    // Nothing of the drawing shows through the column: it has a background and an edge of its own.
    const column = await page.locator('.wire-buttons').evaluate((c) => [getComputedStyle(c).backgroundColor, getComputedStyle(c).borderRightStyle]);
    expect(column[0]).not.toBe('rgba(0, 0, 0, 0)');
    expect(column[1]).toBe('solid');
  });

  test('R5.1-3: a tap on an input value chooses its wire, as anywhere along the row (AC-4)', async ({ page }) => {
    await page.goto('/#/hole/3');
    await page.locator('.input-digit[data-input="1"]').tap();
    await expect(wire(page, 1)).toHaveAttribute('aria-pressed', 'true');
    await page.locator('.input-digit[data-input="3"]').tap();
    await expect(page.locator('.strokes b')).toHaveText('1');
    await expect(page.locator('[data-comparator]')).toHaveAttribute('data-comparator', '1-3');
  });

  test('no tap highlight on the hole buttons, the wire buttons, the tools or the header link (acceptance/m1.md Observation 4; m2.md Observations 3, 4)', async ({ page }) => {
    await page.goto('/#/hole/3');
    const highlight = await page.evaluate(() =>
      ['.hole-button', '.wire-button', '.tool', '.how-link', '.brand', '.copy-link'].map((sel) => [sel, getComputedStyle(document.querySelector(sel)!).getPropertyValue('-webkit-tap-highlight-color')]),
    );
    expect(highlight).toEqual(['.hole-button', '.wire-button', '.tool', '.how-link', '.brand', '.copy-link'].map((sel) => [sel, 'rgba(0, 0, 0, 0)']));
  });
});

test('the real numbers\' labels never touch a swap\'s outline (milestone 2, Observation 2)', async ({ page }) => {
  for (const [hole, net] of [
    [3, FIXTURE_4],
    [7, HOLE_7_PAR],
  ] as const) {
    await page.goto(`/#/hole/${hole}`);
    await addAll(page, net);
    for (let i = 0; i < 5; i++) {
      await expect(page.locator('.solved-message')).toBeVisible();
      const touching = await page.evaluate(() => {
        const out: string[] = [];
        for (const label of document.querySelectorAll<SVGTextElement>('.number-label')) {
          const l = label.getBBox();
          const step = label.getAttribute('data-step');
          for (const mark of document.querySelectorAll<SVGRectElement>(`.swap-mark[data-step="${step}"]`)) {
            const m = mark.getBBox();
            const half = 1; // half the outline's stroke
            const apart = l.x > m.x + m.width + half || l.x + l.width < m.x - half || l.y > m.y + m.height + half || l.y + l.height < m.y - half;
            if (!apart) out.push(`${label.textContent} at step ${step}`);
          }
        }
        return { out, labels: document.querySelectorAll('.number-label').length };
      });
      expect(touching.labels).toBeGreaterThan(0);
      expect(touching.out, `hole ${hole}`).toEqual([]);
      await page.getByRole('button', { name: 'Another list' }).click();
    }
  }
});

test.describe('the focus never falls to the page (acceptance/m1.md, Observation 2; R3.2-4)', () => {
  test('the last "Undo", and "Clear", hand the focus to the board', async ({ page }) => {
    await page.goto('/#/hole/3');
    await addAll(page, '12');
    await page.getByRole('button', { name: 'Undo' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
    await expectOutlined(page, 'Board: hole 3, 4 wires');
    await addAll(page, '12 34');
    await page.getByRole('button', { name: 'Clear' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.strokes b')).toHaveText('0');
    await expectOutlined(page, 'Board: hole 3, 4 wires');
    // The digits work from there at once.
    await page.keyboard.press('1');
    await page.keyboard.press('3');
    await expect(page.locator('.strokes b')).toHaveText('1');
  });

  test('a Reset in another tab, heard while this tab\'s question has the focus on "Keep": the focus goes to the title', async ({ context }) => {
    const a = await context.newPage();
    await a.goto('/#/hole/3');
    await addAll(a, '12 34');
    await a.getByRole('button', { name: 'Reset all progress' }).click();
    await a.getByRole('button', { name: 'Keep' }).focus();
    const b = await context.newPage();
    await b.goto('/#/hole/3');
    await b.getByRole('button', { name: 'Reset all progress' }).click();
    await b.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(a.locator('.strokes b')).toHaveText('0');
    await expect(a.locator('.reset-question')).toBeHidden();
    await expect.poll(() => a.evaluate(() => document.activeElement?.className)).toBe('hole-title');
    await expect(a.locator('.notice')).toHaveText('All progress was reset in another tab.');
  });

  test('a tab that never heard the Reset: Enter on "Undo" drops the change and the focus goes to the title', async ({ context }) => {
    const a = await context.newPage();
    await a.addInitScript(() => window.addEventListener('storage', (e) => e.stopImmediatePropagation(), true));
    await a.goto('/#/hole/3');
    await addAll(a, '12 34');
    const b = await context.newPage();
    await b.goto('/#/hole/3');
    await b.getByRole('button', { name: 'Reset all progress' }).click();
    await b.getByRole('button', { name: 'Reset', exact: true }).click();
    await a.getByRole('button', { name: 'Undo' }).focus();
    await a.keyboard.press('Enter');
    await expect(a.locator('.strokes b')).toHaveText('0');
    await expect(live(a)).toHaveText(/^All progress was reset in another tab\.\s*$/);
    expect(await a.evaluate(() => document.activeElement?.className)).toBe('hole-title');
    expect(await a.evaluate((k) => localStorage.getItem(k), KEY)).toBeNull();
  });
});

test('R5.1-3: a mouse click in the middle of an input value chooses its wire; two add the comparator (AC-4)', async ({ page }) => {
  await page.goto('/#/hole/3');
  for (const w of [1, 3]) {
    const box = (await page.locator(`.input-digit[data-input="${w}"]`).boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  }
  await expect(page.locator('.strokes b')).toHaveText('1');
  await expect(page.locator('[data-comparator]')).toHaveAttribute('data-comparator', '1-3');
  // The nearest case: the round button beside it still chooses, and pressing the chosen wire's value again clears the choice.
  await wire(page, 2).click();
  await page.locator('.input-digit[data-input="2"]').click();
  await expect(wire(page, 2)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.strokes b')).toHaveText('1');
});

test('R5.1-2: "All progress was reset in another tab." is shown on whichever hole is open', async ({ context }) => {
  for (const hole of [1, 5, 7]) {
    // Heard at once.
    const a = await context.newPage();
    await a.goto(`/#/hole/${hole}`);
    await addAll(a, '12');
    const b = await context.newPage();
    await b.goto(`/#/hole/${hole}`);
    await b.getByRole('button', { name: 'Reset all progress' }).click();
    await b.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(a.locator('.strokes b')).toHaveText('0');
    await expect(heading(a)).toHaveText(new RegExp(`^Hole ${hole}:`));
    await expect(a.locator('.notice'), `hole ${hole}, heard`).toHaveText('All progress was reset in another tab.');
    // The next action takes it away.
    await wire(a, 1).click();
    await expect(a.locator('.notice')).toHaveText('');
    await a.close();
    await b.close();
    // A tab that never hears it: Enter on "Undo".
    const c = await context.newPage();
    await c.addInitScript(() => window.addEventListener('storage', (e) => e.stopImmediatePropagation(), true));
    await c.goto(`/#/hole/${hole}`);
    await addAll(c, '12');
    const d = await context.newPage();
    await d.goto(`/#/hole/${hole}`);
    await d.getByRole('button', { name: 'Reset all progress' }).click();
    await d.getByRole('button', { name: 'Reset', exact: true }).click();
    await c.getByRole('button', { name: 'Undo' }).focus();
    await c.keyboard.press('Enter');
    await expect(heading(c)).toHaveText(new RegExp(`^Hole ${hole}:`));
    await expect(c.locator('.notice'), `hole ${hole}, deaf`).toHaveText('All progress was reset in another tab.');
    await c.close();
    await d.close();
  }
});

test('R4.2-2: a copy by hand from the field says "Link copied." in the live region', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    navigator.clipboard.writeText = () => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError'));
  });
  await page.goto('/#/hole/1');
  await addAll(page, '12');
  await page.getByRole('button', { name: 'Copy link', exact: true }).click();
  const field = page.locator('#share-text');
  await expect(field).toBeFocused();
  await expect(live(page)).toHaveText(/^Sorted in 1 stroke\. Par\.\s*$/);
  await page.keyboard.press('Control+C');
  await expect(live(page)).toHaveText(/^Link copied\.\s*$/);
  await expect(field).toBeFocused();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('#/card/v1/2-12');
});

test.describe('AC-38: before the script, and without it', () => {
  test('before the script runs: the name, one sentence and "Loading the course..."; then the game', async ({ page }) => {
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route('**/assets/*.js', async (route) => {
      await held;
      await route.continue();
    });
    await page.goto('/', { waitUntil: 'commit' });
    await expect(page.getByRole('link', { name: 'Sorting Network Golf' })).toBeVisible();
    await expect(page.locator('.intro')).toHaveText(/^Build a sorting machine by clicking: .+\.$/);
    await expect(page.getByText('Loading the course...', { exact: true })).toBeVisible();
    await expect(page.getByText('This game needs JavaScript.')).toBeHidden();
    release();
    await expect(heading(page)).toHaveText('Hole 3: 4 wires');
    await expect(page.getByText('Loading the course...')).toHaveCount(0);
  });

  test.describe('with JavaScript off', () => {
    test.use({ javaScriptEnabled: false });
    test('it says "This game needs JavaScript." and does not say it is loading', async ({ page }) => {
      await page.goto('/');
      await expect(page.getByText('This game needs JavaScript.', { exact: true })).toBeVisible();
      await expect(page.getByText('Loading the course...', { exact: true })).toBeHidden();
      await expect(page.getByRole('link', { name: 'Sorting Network Golf' })).toBeVisible();
    });
  });
});
