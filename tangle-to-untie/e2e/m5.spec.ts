/**
 * Milestone 5 in Chromium, on `vite preview` built without Supabase env:
 * - AC-45: accessibility-lens's analyzer on `/` (the puzzle, the strand list, the picker, the push choices, the winning
 *   panel, the replay, the warm-up, a damaged link, the failed drawing), `about.html` and `admin.html`, both themes;
 * - AC-49: each page's title, description and favicon; `/`'s social preview (og:image), a committed Playwright
 *   screenshot of the static start drawing, which `SOCIAL_IMAGE=write npm run e2e -- e2e/m5.spec.ts` makes again;
 * - N-m3-1: when the drawing fails as a tool or a hint opens, the focused Undo (or the status line) is in view;
 * - the polish list: a 320 px phone (AC-23's checks of each state) and a keyboard pass (every Tab stop shows its focus).
 * No console error.
 */
import fs from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { lens, lensMissing, type LensReport } from './lens';

const WAY = 'tr.2-sq-sk-pk-sk-so-u13-tm.1-sm-si-pi-sd-pd-s9-p9-ud-p5-u0';
const SITE = 'https://tangle-to-untie.hintwise.org';
const SOCIAL = 'public/social.png';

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

/** The way's first move: a twist of strand 27 (the picker), then its choice. */
async function firstMove(page: Page, tap: 'mouse' | 'touch') {
  const [x, y] = await strandSpot(page, 27);
  if (tap === 'touch') await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await page.locator('.choice[data-token="tr.2"]').click();
  await expect(page.locator('.count')).toHaveText('12');
}

/** True when the element's box is wholly inside the viewport. */
async function inView(page: Page, selector: string): Promise<boolean> {
  return page.locator(selector).first().evaluate((el) => {
    const b = el.getBoundingClientRect();
    return b.height > 0 && b.top >= -0.5 && b.left >= -0.5 && b.bottom <= window.innerHeight + 0.5 && b.right <= window.innerWidth + 0.5;
  });
}

/** Makes the next drawing fail, as a fault would (the board's size read throws: Manager's m3 probe). */
async function armFault(page: Page) {
  await page.evaluate(() => {
    const board = document.querySelector('[data-board]') as HTMLElement;
    Object.defineProperty(board, 'clientWidth', {
      configurable: true,
      get(): number {
        throw new Error('fault injected by the test');
      },
    });
  });
}

test.describe('AC-45 accessibility-lens on the preview, both themes', () => {
  test.skip(() => lensMissing() !== null, lensMissing() ?? '');

  for (const theme of ['light', 'dark'] as const) {
    test(`every state of /, about.html and admin.html in the ${theme} theme: no serious issue`, async ({ page, context }) => {
      test.setTimeout(120_000);
      const errors = watchErrors(page);
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      const analyze = await lens();
      const reports: { state: string; report: LensReport }[] = [];
      const scan = async (state: string) => {
        expect(await page.evaluate(() => document.documentElement.dataset.theme), state).toBe(theme);
        reports.push({ state, report: analyze(await page.content(), page.url(), new Date().toISOString()) });
      };
      await page.emulateMedia({ colorScheme: theme });
      await page.goto('/');
      await scan('the puzzle');
      await page.getByRole('button', { name: 'Add a twist' }).click();
      await scan('Add a twist: the strand list');
      await page.keyboard.press('Escape');
      const [x, y] = await strandSpot(page, 27);
      await page.mouse.click(x, y);
      await expect(page.locator('.sheet')).toBeVisible();
      await scan('the twist picker');
      await page.locator('.choice[data-token="tr.2"]').click();
      await page.getByRole('button', { name: 'Push a strand' }).click();
      await scan('Push a strand: the strands');
      await page.getByRole('button', { name: 'Cancel' }).last().click();
      await page.getByRole('button', { name: 'Hint' }).click();
      await expect(page.locator('.status')).toContainText('Hint:');
      await scan('a hint shown');
      await page.goto(`/#r=1:${WAY}`);
      await expect(page.locator('.replay-step')).toHaveText('Step 0 of 18');
      await scan('the replay');
      for (let k = 0; k < 18; k++) await page.getByRole('button', { name: 'Next' }).click();
      await page.getByRole('button', { name: 'Play from here' }).click();
      await expect(page.locator('.win')).toBeVisible();
      await scan('the winning panel');
      await page.goto('/#r=1:u0');
      await expect(page.locator('.damaged')).toBeVisible();
      await scan('a damaged link');
      await page.goto('/#w');
      await expect(page.locator('.warm-note')).toBeVisible();
      await scan('the warm-up');
      await page.evaluate(() => localStorage.clear()); // a fresh game, so Watch a solution asks
      await page.goto('/');
      await page.getByRole('button', { name: 'Watch a solution' }).click();
      await expect(page.locator('.watch-ask')).toBeVisible();
      await scan('Watch a solution asks');
      await page.reload();
      await armFault(page);
      await page.getByRole('button', { name: 'Add a twist' }).click();
      await expect(page.locator('.fault')).toBeVisible();
      await scan('the failed drawing');
      await page.goto('/about.html');
      await scan('about.html');
      await page.goto('/admin.html');
      await scan('admin.html (no sign-in in this build)');
      const found = reports.map(({ state, report }) => ({ state, summary: report.summary, serious: report.issues.filter((i) => i.severity === 'serious' || i.severity === 'critical').map((i) => `${i.ruleId}: ${i.snippet ?? i.title}`) }));
      console.log(`accessibility-lens, ${theme}: ${JSON.stringify(found.map((f) => [f.state, f.summary]))}`);
      for (const f of found) expect(f.serious, f.state).toEqual([]);
      expect(errors.filter((e) => !e.includes('fault injected by the test'))).toEqual([]);
    });
  }
});

test.describe('AC-49 titles, descriptions, the favicon and the social preview', () => {
  test('each page has a title, a description and the favicon; / has og:image, the committed screenshot', async ({ page, request }) => {
    for (const path of ['/', '/about.html', '/admin.html']) {
      await page.goto(path);
      expect((await page.title()).length, path).toBeGreaterThan(10);
      const description = await page.locator('meta[name="description"]').getAttribute('content');
      expect(description?.length ?? 0, path).toBeGreaterThan(40);
      const icon = await page.locator('link[rel="icon"]').getAttribute('href');
      expect(icon, path).toMatch(/^data:image\/svg\+xml,/);
      expect(icon, path).not.toMatch(/[ #<>]/); // percent-encoded, as the brand kit's tag (docs/new-app-guide.md)
    }
    await page.goto('/');
    const meta = async (property: string) => {
      const tag = page.locator(`meta[property="${property}"], meta[name="${property}"]`);
      await expect(tag, property).toHaveCount(1);
      return tag.getAttribute('content');
    };
    expect(await meta('og:image')).toBe(`${SITE}/social.png`);
    expect(await meta('og:url')).toBe(`${SITE}/`);
    expect(await meta('og:title')).toBe(await page.title());
    expect(await meta('og:description')).toBe(await page.locator('meta[name="description"]').getAttribute('content'));
    expect(await meta('og:image:width')).toBe('1200');
    expect(await meta('og:image:height')).toBe('630');
    expect((await meta('og:image:alt'))?.length ?? 0).toBeGreaterThan(20);
    expect(await meta('twitter:card')).toBe('summary_large_image');
    // the image is in the build, a 1200 x 630 PNG, and the committed file
    const res = await request.get('/social.png');
    expect(res.status()).toBe(200);
    const png = await res.body();
    expect(png.subarray(1, 4).toString('latin1')).toBe('PNG');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
    expect(png.equals(fs.readFileSync(SOCIAL))).toBe(true);
  });

  test('the social preview is a screenshot of the static start drawing (SOCIAL_IMAGE=write makes it again)', async ({ page }) => {
    test.skip(process.env.SOCIAL_IMAGE !== 'write', 'makes public/social.png only when asked');
    await page.setViewportSize({ width: 1200, height: 630 });
    await page.emulateMedia({ colorScheme: 'light' });
    // the page as sent, before its script: the start drawing the build writes into index.html (AC-28)
    await page.route('**/assets/*.js', (r) => r.abort());
    await page.goto('/');
    await expect(page.locator('[data-board] svg.board-svg')).toBeVisible();
    await page.evaluate(() => {
      const board = document.querySelector('[data-board]') as HTMLElement;
      const card = document.createElement('div');
      card.className = 'og-card';
      card.innerHTML = '<div class="og-text"><p class="og-name">Tangle to Untie</p><p class="og-lead">This loop is not really knotted.</p><p class="og-sub">No move makes it smaller until you first make it bigger. Get it from 11 crossings to 0.</p><p class="og-url">tangle-to-untie.hintwise.org</p></div>';
      const frame = document.createElement('div');
      frame.className = 'og-board';
      frame.append(board);
      card.append(frame);
      const style = document.createElement('style');
      style.textContent = `
        body { margin: 0; background: var(--bg); }
        .og-card { box-sizing: border-box; width: 1200px; height: 630px; display: grid; grid-template-columns: 1fr 560px; gap: 48px; align-items: center; padding: 35px 60px; }
        .og-name { margin: 0 0 24px; font-size: 64px; font-weight: 700; color: var(--accent); line-height: 1.05; }
        .og-lead { margin: 0 0 16px; font-size: 34px; font-weight: 600; color: var(--text); line-height: 1.2; }
        .og-sub { margin: 0 0 36px; font-size: 26px; color: var(--muted); line-height: 1.35; }
        .og-url { margin: 0; font-size: 22px; color: var(--accent); }
        .og-board { width: 560px; height: 560px; }
        .og-board [data-board], .og-board svg { width: 560px !important; height: 560px !important; max-width: none !important; }
      `;
      document.body.replaceChildren(style, card);
    });
    await page.screenshot({ path: SOCIAL, clip: { x: 0, y: 0, width: 1200, height: 630 } });
  });
});

test.describe('N-m3-1 the drawing fails as a tool or a hint opens: the focus stays in view', () => {
  test('at 1280 x 720, by keyboard: Hint with Add a twist open after a move; the focused Undo of the box is in view', async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await firstMove(page, 'mouse');
    await page.getByRole('button', { name: 'Add a twist' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.strands')).toBeVisible();
    await armFault(page);
    await page.getByRole('button', { name: 'Hint' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.fault')).toBeVisible();
    const undo = page.locator('.fault [data-action="undo"]');
    await expect(undo).toBeFocused();
    expect(await inView(page, '.fault [data-action="undo"]')).toBe(true);
    expect(await inView(page, '.fault p')).toBe(true);
    expect(errors.filter((e) => !e.includes('fault injected by the test'))).toEqual([]);
  });

  test('at 375 x 667: Hint at the start, with no move; the focused status line is in view', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/');
    await armFault(page);
    await page.getByRole('button', { name: 'Hint' }).click();
    await expect(page.locator('.fault')).toBeVisible();
    await expect(page.locator('.status')).toBeFocused();
    expect(await inView(page, '.status')).toBe(true);
  });

  test('the nearest case: a move that fails to draw still brings the box and its focused Undo into view, as before', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await firstMove(page, 'mouse');
    await armFault(page);
    await page.locator('.move').first().click();
    await expect(page.locator('.fault')).toBeVisible();
    await expect(page.locator('.fault [data-action="undo"]')).toBeFocused();
    expect(await inView(page, '.fault [data-action="undo"]')).toBe(true);
  });
});

test.describe("Manager's launch note: the focus after the winning move, at 375 x 667 by keyboard", () => {
  test('the winning move by Enter: the focus goes to the winning panel\'s title, in view with the count; Tab goes on to Copy replay link', async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/');
    await page.evaluate((w) => localStorage.setItem('tangle.current.v1', JSON.stringify({ puzzle: 'goeritz', replay: w, hints: 0, turn: 0 })), WAY.split('-').slice(0, -1).join('-'));
    await page.reload();
    const last = page.locator('.move[data-token="u0"]');
    await last.focus();
    expect(await inView(page, '.move[data-token="u0"]')).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page.locator('.win')).toBeVisible();
    await expect(page.locator('#win-title')).toBeFocused();
    expect(await inView(page, '#win-title')).toBe(true);
    expect(await inView(page, '.count')).toBe(true); // AC-23 still holds
    expect(await inView(page, '.move-mark')).toBe(true);
    await expect(page.locator('.status')).toHaveText('Untwisted loop 1: 0 crossings. Untied. It was never knotted.');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Copy replay link' })).toBeFocused();
    expect(errors).toEqual([]);
  });

  test('the nearest case: a move that leaves lit moves keeps the focus on the first of them, where it was', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/');
    await page.evaluate(() => localStorage.setItem('tangle.current.v1', JSON.stringify({ puzzle: 'goeritz', replay: 'tr.2', hints: 0, turn: 0 })));
    await page.reload();
    await page.locator('.move[data-token="sq"]').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.count')).toHaveText('12');
    await expect(page.locator('.move').first()).toBeFocused();
    expect(await inView(page, '.count')).toBe(true);
  });
});

/** AC-23's checks of one state: nothing scrolls sideways, every shown button is at least 44 x 44, body is no row flexbox. */
async function phoneChecks(page: Page, state: string) {
  const r = await page.evaluate(() => {
    const small = [...document.querySelectorAll('button, hw-theme-toggle, a.btn')]
      .filter((b) => (b as HTMLElement).getClientRects().length > 0)
      .map((b) => {
        const box = b.getBoundingClientRect();
        return { name: b.getAttribute('aria-label') ?? b.textContent?.trim() ?? b.tagName, w: box.width, h: box.height, right: box.right };
      });
    const body = getComputedStyle(document.body);
    return {
      sideways: document.documentElement.scrollWidth - window.innerWidth,
      small: small.filter((b) => b.w < 44 || b.h < 44),
      outside: small.filter((b) => b.right > window.innerWidth + 0.5),
      rowFlex: /flex/.test(body.display) && !body.flexDirection.startsWith('column'),
    };
  });
  expect(r.sideways, state).toBeLessThanOrEqual(0);
  expect(r.small, state).toEqual([]);
  expect(r.outside, state).toEqual([]);
  expect(r.rowFlex, state).toBe(false);
}

test.describe('the polish list: a 320 px phone, by touch', () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true });

  test('the two-row header, the puzzle, the strand list, the picker, the winning panel, the replay, How it works and admin.html', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    // the header: the name on the first row, the links and the theme switch on the second, none overlapping
    const boxes = await page.evaluate(() =>
      ['.top-bar h1', '.top-link', 'hw-theme-toggle'].map((s) => {
        const b = (document.querySelector(s) as HTMLElement).getBoundingClientRect();
        return { s, top: b.top, bottom: b.bottom, left: b.left, right: b.right };
      }),
    );
    const [name, link, toggle] = boxes;
    expect(link.top).toBeGreaterThanOrEqual(name.bottom - 0.5);
    expect(toggle.left).toBeGreaterThanOrEqual(link.right);
    expect(toggle.right).toBeLessThanOrEqual(320);
    await phoneChecks(page, 'puzzle');
    expect(await inView(page, '.count')).toBe(true);
    expect(await inView(page, '.goal-next')).toBe(true);
    await page.getByRole('button', { name: 'Add a twist' }).tap();
    await expect(page.locator('.strand-pick')).toHaveCount(22);
    await phoneChecks(page, 'strand list');
    await page.keyboard.press('Escape');
    const [x, y] = await strandSpot(page, 27);
    await page.touchscreen.tap(x, y);
    await expect(page.locator('.sheet')).toBeVisible();
    await phoneChecks(page, 'picker');
    await page.locator('.choice[data-token="tr.2"]').tap();
    await page.goto(`/#r=1:${WAY}`);
    await expect(page.locator('.replay-step')).toHaveText('Step 0 of 18');
    await phoneChecks(page, 'replay');
    await page.goto('/');
    await page.evaluate((w) => localStorage.setItem('tangle.current.v1', JSON.stringify({ puzzle: 'goeritz', replay: w, hints: 0, turn: 0 })), WAY);
    await page.reload();
    await expect(page.locator('.win')).toBeVisible();
    await phoneChecks(page, 'winning panel');
    await page.goto('/about.html');
    await phoneChecks(page, 'How it works');
    await page.goto('/admin.html');
    await phoneChecks(page, 'admin.html');
    expect(errors).toEqual([]);
  });
});

test.describe('the polish list: a keyboard pass', () => {
  for (const path of ['/', '/about.html', '/admin.html']) {
    test(`${path}: every Tab stop is visible, in view and shows a focus ring of 2 px or more`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.goto(path);
      const seen = new Set<string>();
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press('Tab');
        const stop = await page.evaluate(() => {
          let el = document.activeElement as HTMLElement | null;
          while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement as HTMLElement;
          if (!el || el === document.body) return null;
          const s = getComputedStyle(el);
          const b = el.getBoundingClientRect();
          return {
            id: `${el.tagName}|${el.getAttribute('data-action') ?? ''}|${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 30)}|${Math.round(b.top + window.scrollY)}`,
            ring: s.outlineStyle !== 'none' ? parseFloat(s.outlineWidth) : 0,
            shadow: s.boxShadow !== 'none',
            visible: b.width > 0 && b.height > 0,
            inView: b.top >= -1 && b.bottom <= window.innerHeight + 1,
          };
        });
        if (!stop) break; // past the last stop
        if (seen.has(stop.id)) break; // round again
        seen.add(stop.id);
        expect(stop.visible, stop.id).toBe(true);
        expect(stop.inView, stop.id).toBe(true);
        expect(stop.ring >= 2 || stop.shadow, `${stop.id}: focus ring`).toBe(true);
      }
      expect(seen.size).toBeGreaterThan(1);
    });
  }
});
