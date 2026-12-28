/**
 * Milestone 3 in Chromium: AC-29 (Push a strand by touch at 375 x 667 and by keyboard), AC-31 (the hint's move again
 * and again from the start), AC-32 (Hint on the 100 seeded positions with the page's real Web Worker, each within
 * HINT_T ms; the page answers Undo while it looks), AC-35 (the warm-up by touch), AC-36 (Watch a solution), AC-37 and
 * AC-46 (How it works). No console error anywhere.
 */
import fs from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { faces, START, type Diagram } from '../src/engine/engine';
import { lineOf } from '../src/engine/search';
import { partners, sharedRegions, strandOf } from '../src/draw/push';

const WAY = 'tr.2-sq-sk-pk-sk-so-u13-tm.1-sm-si-pi-sd-pd-s9-p9-ud-p5-u0';
const KEY = 'tangle.current.v1';
/**
 * AC-32's time limit for a hint, in ms, from the press of Hint to the move shown, with the page's own Web Worker (D-43):
 * "the slowest measure on CI plus half", over every CI run of the step on this milestone: 556 ms (run 52166595843 on
 * de863d9), 673 ms (push run 52169369104 on df62ac0), 577 ms (pull-request run 52169778608), 761 ms (push run
 * 52202771384 on 7547000), 816 ms (push run 52278944767 on 8a2f769) and 881 ms (pull-request run 52338332809 on
 * cfd4b95; its push run 771 ms), so 881 x 1.5 = 1322 (R3.1-4, R3.3-2, R5.1-8; review-m3-fix1.md, review-m5-r1.md).
 * Every run prints its 100 measures.
 */
export const HINT_T = 1322;

interface HintFixture {
  positions: { line: string; crossings: number; seen: number }[];
}
const fixture = JSON.parse(fs.readFileSync('test/fixtures/hints.json', 'utf8')) as HintFixture;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}

/** A strand's spot on the page, in CSS px. */
async function strandSpot(page: Page, dart: number): Promise<[number, number]> {
  return page.locator(`svg.board-svg [data-strand-spot="${dart}"]`).evaluate((el) => {
    const svg = (el as SVGCircleElement).ownerSVGElement as SVGSVGElement;
    const r = svg.getBoundingClientRect();
    const s = svg.viewBox.baseVal.width;
    const c = el as SVGCircleElement;
    return [r.left + (c.cx.baseVal.value * r.width) / s, r.top + (c.cy.baseVal.value * r.height) / s] as [number, number];
  });
}

/** A lit region's spot (where its number is), in CSS px. */
async function regionSpot(page: Page, token: string): Promise<[number, number]> {
  return page.locator(`svg.board-svg .tint[data-token="${token}"]`).evaluate((el) => {
    const svg = (el as SVGPathElement).ownerSVGElement as SVGSVGElement;
    const r = svg.getBoundingClientRect();
    const s = svg.viewBox.baseVal.width;
    const [x, y] = (el.getAttribute('data-spot') as string).split(',').map(Number);
    return [r.left + (x * r.width) / s, r.top + (y * r.height) / s] as [number, number];
  });
}

/** AC-23's checks of one state: nothing scrolls sideways, every shown button and link button is at least 44 x 44. */
async function phoneChecks(page: Page, state: string) {
  const r = await page.evaluate(() => {
    const small = [...document.querySelectorAll('button, a.btn, a.top-link, hw-theme-toggle')]
      .filter((b) => (b as HTMLElement).getClientRects().length > 0)
      .map((b) => {
        const box = b.getBoundingClientRect();
        return { name: b.getAttribute('aria-label') ?? b.textContent?.trim() ?? b.tagName, w: box.width, h: box.height };
      })
      .filter((b) => b.w < 44 || b.h < 44);
    const body = getComputedStyle(document.body);
    return {
      sideways: document.documentElement.scrollWidth - window.innerWidth,
      small,
      rowFlex: /flex/.test(body.display) && !body.flexDirection.startsWith('column'),
    };
  });
  expect(r.sideways, state).toBeLessThanOrEqual(0);
  expect(r.small, state).toEqual([]);
  expect(r.rowFlex, state).toBe(false);
}

/** A pair of strands at a position that share exactly one region, inside or outside. */
function pairAt(d: Diagram, outer: boolean): [number, number] {
  const all = [...new Set(d.theta.map((_, x) => strandOf(d.theta, x)))];
  for (const a of all) {
    for (const b of partners(d, a)) {
      const r = sharedRegions(d, a, b);
      if (r.length === 1 && r[0].outer === outer) return [a, b];
    }
  }
  throw new Error('no pair');
}

/** Presses Hint and returns the ms until the move is shown, with what the page said right after the press. */
async function timedHint(page: Page): Promise<{ ms: number; looking: string; disabled: boolean; said: string }> {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const status = document.querySelector('.status') as HTMLElement;
        const hint = document.querySelector('[data-action="hint"]') as HTMLButtonElement;
        const t0 = performance.now();
        const obs = new MutationObserver(() => {
          const said = status.textContent ?? '';
          if (said.startsWith('Hint: ')) {
            obs.disconnect();
            resolve({ ms: performance.now() - t0, looking, disabled, said });
          } else if (said !== looking) reject(new Error(`said: ${said}`));
        });
        hint.click();
        const looking = status.textContent ?? '';
        const disabled = hint.disabled;
        if (looking.startsWith('Hint: ')) resolve({ ms: performance.now() - t0, looking, disabled, said: looking });
        else obs.observe(status, { childList: true, characterData: true, subtree: true });
      }),
  );
}

test.describe('AC-32 Hint with the page\'s Web Worker', () => {
  test('on the 100 seeded positions a move is shown for each, within HINT_T ms; "Looking for a way…" and Hint disabled meanwhile', async ({ page }) => {
    test.setTimeout(300_000);
    const errors = watchErrors(page);
    const workers: string[] = [];
    page.on('worker', (w) => workers.push(w.url()));
    await page.goto('/');
    const times: number[] = [];
    for (const p of fixture.positions.slice(0, 100)) {
      await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify({ puzzle: 'goeritz', replay: p.line, hints: 0 })]);
      await page.reload();
      await expect(page.locator('.count')).toHaveText(String(p.crossings));
      const r = await timedHint(page);
      if (r.looking !== r.said) {
        expect(r.looking).toBe('Looking for a way…');
        expect(r.disabled).toBe(true);
      }
      times.push(r.ms);
      // the move is shown: a lit move's button focused, or a picker with its choice preselected
      const shown = await page.evaluate(() => {
        const a = document.activeElement as HTMLElement;
        return { move: a.classList.contains('move'), hinted: a.classList.contains('hinted'), outline: document.querySelectorAll('path.outline').length };
      });
      expect(shown.move || shown.hinted, p.line).toBe(true);
      expect(await page.locator('[data-action="hint"]').isDisabled()).toBe(false);
    }
    console.log(`AC-32 hint measures (ms): ${times.map((t) => t.toFixed(0)).join(' ')}; slowest ${Math.max(...times).toFixed(0)}`);
    expect(workers.length).toBeGreaterThanOrEqual(100); // a new page, a new worker
    expect(workers.every((u) => /hint\.worker/.test(u))).toBe(true);
    expect(Math.max(...times)).toBeLessThan(HINT_T);
    expect(errors).toEqual([]);
  });

  test('while it looks the page still answers: Undo is made at once, and the search\'s answer is dropped', async ({ page }) => {
    const errors = watchErrors(page);
    // the position that takes longest (most positions looked at)
    const hardest = [...fixture.positions].sort((a, b) => b.seen - a.seen)[0];
    await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify({ puzzle: 'goeritz', replay: hardest.line, hints: 0 })]);
    await page.goto('/');
    const moves = hardest.line.split('-').length;
    await expect(page.locator('.chart-point')).toHaveCount(moves + 1);
    const r = await page.evaluate(() => {
      const hint = document.querySelector('[data-action="hint"]') as HTMLButtonElement;
      const undo = document.querySelector('.count-row [data-action="undo"]') as HTMLButtonElement;
      hint.click();
      const looking = (document.querySelector('.status') as HTMLElement).textContent;
      const t0 = performance.now();
      undo.click();
      return { looking, undoMs: performance.now() - t0, said: (document.querySelector('.status') as HTMLElement).textContent };
    });
    expect(r.looking).toBe('Looking for a way…');
    expect(r.said).toMatch(/^Undone: /);
    expect(r.undoMs).toBeLessThan(100);
    await expect(page.locator('.chart-point')).toHaveCount(moves);
    await expect(page.locator('[data-action="hint"]')).toBeEnabled();
    // a new hint is for the position now shown, and the earlier answer never shows
    const again = await timedHint(page);
    expect(again.said).toMatch(/^Hint: /);
    await expect(page.locator('.chart-point')).toHaveCount(moves);
    expect(errors).toEqual([]);
  });
});

test('AC-31 from the start, Hint then Enter again and again reaches the circle within 30 moves, peak 12', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  await page.goto('/');
  for (let i = 0; i < 40; i++) {
    if (await page.locator('.win').isVisible()) break;
    await page.getByRole('button', { name: 'Hint' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.status')).toHaveText(/^Hint: /);
    await page.keyboard.press('Enter');
  }
  await expect(page.locator('.win')).toBeVisible();
  await expect(page.locator('.win-facts')).toHaveText('18 moves, peak 12 crossings, 18 hints used.');
  expect(errors).toEqual([]);
});

test.describe('AC-29 Push a strand at 375 x 667, by touch', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });

  for (const outer of [false, true]) {
    test(`two strands ${outer ? 'on the outside' : 'of an inner region'}: tap, tap, a choice; 44 px buttons, no sideways scroll`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto('/');
      const [a, b] = pairAt(START, outer);
      await page.getByRole('button', { name: 'Push a strand' }).tap();
      await expect(page.locator('.push-pick')).toHaveCount(22);
      await phoneChecks(page, 'push: first');
      await page.locator('.board-col').scrollIntoViewIfNeeded();
      let [x, y] = await strandSpot(page, a);
      await page.touchscreen.tap(x, y);
      await expect(page.locator('polyline.highlight')).toHaveCount(1);
      await expect(page.locator('.push-pick')).toHaveCount(partners(START, a).length);
      await phoneChecks(page, 'push: second');
      await page.locator('.board-col').scrollIntoViewIfNeeded();
      [x, y] = await strandSpot(page, b);
      await page.touchscreen.tap(x, y);
      await expect(page.locator('.sheet')).toBeVisible();
      await expect(page.locator('.choice')).toHaveCount(outer ? 4 : 2);
      await expect(page.locator('polyline.highlight')).toHaveCount(2);
      await phoneChecks(page, 'push: choices');
      // the picker leaves the two strands above it
      const cover = await page.evaluate(() => {
        const s = (document.querySelector('.sheet') as HTMLElement).getBoundingClientRect();
        const hs = [...document.querySelectorAll('polyline.highlight')].map((h) => h.getBoundingClientRect());
        return { top: Math.min(...hs.map((h) => h.top)), bottom: Math.max(...hs.map((h) => h.bottom)), sheetTop: s.top };
      });
      if (cover.bottom - cover.top + 16 <= cover.sheetTop) {
        expect(cover.top).toBeGreaterThanOrEqual(0);
        expect(cover.bottom).toBeLessThanOrEqual(cover.sheetTop);
      }
      await page.locator('.choice').last().tap();
      await expect(page.locator('.count')).toHaveText('13');
      await expect(page.locator('.sheet')).toBeHidden();
      expect(errors).toEqual([]);
    });
  }

  test('two shared regions: the region by a tap; above 12 crossings the button is disabled with the sentence', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify({ puzzle: 'goeritz', replay: 'tr.2', hints: 0 })]);
    await page.reload();
    const d = (lineOf(START, ['tr.2']) as Diagram[])[1];
    const all = [...new Set(d.theta.map((_, x) => strandOf(d.theta, x)))];
    const pair = all.flatMap((p) => partners(d, p).map((q) => [p, q] as const)).find(([p, q]) => sharedRegions(d, p, q).length === 2) as readonly [number, number];
    await page.getByRole('button', { name: 'Push a strand' }).tap();
    for (const s of pair) {
      await page.locator('.board-col').scrollIntoViewIfNeeded();
      const [x, y] = await strandSpot(page, s);
      await page.touchscreen.tap(x, y);
    }
    await expect(page.locator('.region-pick')).toHaveText(['Region 1', 'Region 2']);
    await phoneChecks(page, 'push: region');
    await page.getByRole('button', { name: 'Region 2' }).tap();
    await expect(page.locator('.choice')).toHaveCount(2);
    await page.locator('.choice').first().tap();
    await expect(page.locator('.count')).toHaveText('14');
    await expect(page.getByRole('button', { name: 'Push a strand' })).toBeDisabled();
    await expect(page.locator('#push-full')).toHaveText('14 crossings is the most this board holds. Undo, or use a lit move.');
    await expect(page.getByRole('button', { name: 'Push a strand' })).toHaveAttribute('aria-describedby', 'push-full');
    expect(faces(d.theta).length).toBe(14);
    expect(errors).toEqual([]);
  });
});

test('AC-29 by keyboard at 1280 x 720: Enter on Push a strand, a strand, a second, a choice; Escape cancels', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Push a strand' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.push-pick').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.status')).toHaveText('No push made.');
  await expect(page.getByRole('button', { name: 'Push a strand' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter'); // strand 1
  await expect(page.locator('.push-hint')).toHaveText(/^Pick the second strand: one on a region with strand 1\.$/);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  if (await page.locator('.region-pick').count()) await page.keyboard.press('Enter');
  await expect(page.locator('.choice').first()).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.locator('.count')).toHaveText('13');
  expect(errors).toEqual([]);
});

test.describe('AC-35 the warm-up at 375 x 667, by touch', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });

  test('"Warm up (1 minute)", five lit regions tapped, "Untied." and "Now the real one"', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await page.getByRole('link', { name: 'Warm up (1 minute)' }).tap();
    await expect(page.locator('.count')).toHaveText('6');
    await expect(page.locator('.warm-note')).toBeVisible();
    await phoneChecks(page, 'warm-up');
    for (const token of WAY.split('-').slice(13)) {
      await page.locator('.board-col').scrollIntoViewIfNeeded();
      const [x, y] = await regionSpot(page, token);
      await page.touchscreen.tap(x, y);
      await expect(page.locator('.board-old')).toHaveCount(0);
    }
    await expect(page.locator('.win')).toBeVisible();
    await expect(page.locator('#win-title')).toHaveText('Untied.');
    await expect(page.locator('.win')).not.toContainText('18 moves');
    await phoneChecks(page, 'warm-up won');
    await page.getByRole('button', { name: 'Now the real one' }).tap();
    await expect(page.locator('.count')).toHaveText('11');
    expect(page.url()).not.toContain('#w');
    expect(errors).toEqual([]);
  });
});

test('R3.1-1: a finished warm-up left by How it works and Play the puzzle, or by an edited address, starts fresh next time', async ({ page }) => {
  const errors = watchErrors(page);
  const solve = async () => {
    await page.goto('/#w');
    for (const token of WAY.split('-').slice(13)) await page.locator(`.move[data-token="${token}"]`).click();
    await expect(page.locator('#win-title')).toHaveText('Untied.');
    expect(await page.evaluate(() => localStorage.getItem('tangle.warmup.v1'))).not.toBeNull();
  };
  await solve();
  await page.getByRole('link', { name: 'How it works' }).click();
  await expect(page).toHaveURL(/about\.html$/);
  await page.getByRole('link', { name: 'Play the puzzle' }).click();
  await expect(page.locator('.count')).toHaveText('11');
  expect(await page.evaluate(() => localStorage.getItem('tangle.warmup.v1'))).toBeNull();
  await page.getByRole('link', { name: 'Warm up (1 minute)' }).click();
  await expect(page.locator('.count')).toHaveText('6');
  await expect(page.locator('.chart-point')).toHaveCount(1);
  // an address edited from /#w to / is a new page load
  await solve();
  await page.goto('/');
  expect(await page.evaluate(() => localStorage.getItem('tangle.warmup.v1'))).toBeNull();
  // the nearest case: a reload at #w keeps the finished warm-up
  await solve();
  await page.reload();
  await expect(page.locator('#win-title')).toHaveText('Untied.');
  expect(errors).toEqual([]);
});

test('AC-36 Watch a solution asks first, then opens the 18-move way, labelled', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Watch a solution' }).click();
  await expect(page.locator('.watch-ask')).toContainText('gives the puzzle away');
  await page.getByRole('button', { name: 'Show the solution' }).click();
  await expect(page.locator('.replay-label')).toHaveText('One shortest way without going above 12 crossings (18 moves)');
  await expect(page.locator('.replay-step')).toHaveText('Step 0 of 18');
  for (let k = 0; k < 18; k++) await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('.count')).toHaveText('0');
  await page.goBack();
  await expect(page.locator('.replay')).toBeHidden();
  await expect(page.locator('.count')).toHaveText('11');
  expect(errors).toEqual([]);
});

for (const size of [
  { width: 375, height: 667 },
  { width: 1280, height: 720 },
]) {
  test(`AC-37 and AC-46 How it works at ${size.width} x ${size.height}: the three moves drawn, the sources, teaching, privacy`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize(size);
    await page.goto('/');
    await page.getByRole('link', { name: 'How it works' }).click();
    await expect(page).toHaveURL(/about\.html$/);
    await expect(page).toHaveTitle('How it works: Tangle to Untie');
    await expect(page.locator('figure.move-shown')).toHaveCount(3);
    await expect(page.locator('figure.move-shown svg.board-svg')).toHaveCount(6);
    // styled: the strand has the theme's colour and the outlines show
    const strand = await page.locator('figure.move-shown path.strand').first().evaluate((e) => getComputedStyle(e).stroke);
    expect(strand).toBe('rgb(49, 46, 129)');
    expect(await page.locator('figure.move-shown path.outline').count()).toBeGreaterThanOrEqual(6);
    await expect(page.locator('main')).toContainText('The loop is drawn on a grid, so it looks different from the drawings in those sources. It has the same crossings and regions.');
    await expect(page.locator('.privacy')).toContainText('Visits are counted without cookies, with counts only.');
    await phoneChecks(page, 'about');
    // the theme switch works here too
    await page.locator('hw-theme-toggle').click();
    expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
    // the teaching link opens the replay
    await page.locator('.teaching a').click();
    await expect(page.locator('.replay-step')).toHaveText('Step 0 of 18');
    expect(errors).toEqual([]);
  });
}

test.describe('Manager\'s m3 notes 1 and 4 at 375 x 667, by touch', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });

  /** The top of an element and the bottom of another are inside the screen. */
  async function shown(page: Page, top: string, bottom: string) {
    return page.evaluate(
      ([t, b]) => {
        const a = (document.querySelector(t) as HTMLElement).getBoundingClientRect();
        const z = (document.querySelector(b) as HTMLElement).getBoundingClientRect();
        return { top: a.top, bottom: z.bottom, h: window.innerHeight, focus: (document.activeElement as HTMLElement).className };
      },
      [top, bottom],
    );
  }

  test('note 1: "Warm up (1 minute)" tapped below the fold opens with the note, the count and the board in view', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    const link = page.getByRole('link', { name: 'Warm up (1 minute)' });
    await link.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100); // it was below the fold
    await link.tap();
    await expect(page.locator('.count')).toHaveText('6');
    const r = await shown(page, '.warm-note', '.board');
    expect(r.top).toBeGreaterThanOrEqual(0);
    expect(r.bottom).toBeLessThanOrEqual(r.h);
    expect(r.focus).toContain('move'); // the first lit move, not body
    // and "Show the solution" opens with the board in view
    await page.goto('/');
    const watch = page.getByRole('button', { name: 'Watch a solution' });
    await watch.scrollIntoViewIfNeeded();
    await watch.tap();
    await page.getByRole('button', { name: 'Show the solution' }).tap();
    await expect(page.locator('.replay-step')).toHaveText('Step 0 of 18');
    const w = await shown(page, '.board-col', '.board-col');
    expect(w.top).toBeGreaterThanOrEqual(0);
    expect(w.bottom).toBeLessThanOrEqual(w.h);
    expect(errors).toEqual([]);
  });

  for (const name of ['Push a strand', 'Add a twist']) {
    test(`note 4: "${name}" pressed below the board brings the board back into view`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto('/');
      const button = page.getByRole('button', { name });
      // as a player reading on down: the button near the top of the screen
      await button.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 120));
      const before = await shown(page, '.board', '.board');
      expect(before.top).toBeLessThan(0); // the board's top was above the screen
      await button.tap();
      await expect(page.locator(name === 'Push a strand' ? '.push-pick' : '.strand-pick')).toHaveCount(22);
      const after = await shown(page, '.board-col', '.board-col');
      expect(after.top).toBeGreaterThanOrEqual(0);
      expect(after.bottom).toBeLessThanOrEqual(after.h);
      expect(errors).toEqual([]);
    });
  }
});
