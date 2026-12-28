/**
 * Milestone 4 in Chromium, on the build with the production values ("live-build" in playwright.config.ts), every
 * request to auth.hintwise.org answered by the stand-in over migration 0001 (e2e/stand-in.ts): sign-in cannot finish
 * on localhost, so Google's round trip, the emailed code and the emailed link are mocked, with the real sign-in library.
 *
 * AC-38: the two buttons, their colours in both themes (Google's light and dark themes, the dark G), the panel and the
 * code box following the theme, record_visit() on load and on each sign-in, 44 px icons and AC-11 at 375 x 667.
 * AC-40: the finishing move saves once; Google's return (a reload) and the emailed link (a new page in the same
 * context) never save on their own, and offer "Save to my solves"; My solves; a sign-out closes it. The change of
 * person. AC-41: the export file and Delete all my solves. AC-42: admin.html at 375 px. AC-43: the events. AC-51: the
 * sign-in panels inside the screen at 320 to 414 px. R4.1-5: the sign-in chunk refused.
 */
import { expect, test, type Page } from '@playwright/test';
import { WAY } from '../src/engine/engine';
import { ADA, ANN, BOB, GOOD_CODE, Hub } from '../test/hub';
import { keepLine, serve, storeSession } from './stand-in';

const ALMOST = WAY.split('-').slice(0, -1).join('-');
let hub: Hub;

test.beforeEach(async () => {
  hub = await Hub.start();
});

const inserts = () => hub.rest.log.filter((e) => e.method === 'POST' && e.path === '/rest/v1/solves');
const keepText = (page: Page) => page.locator('.win-keep');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** The page at `/`, served by the stand-in, with `line` kept and `who` signed in (stored after a first load). */
async function open(page: Page, opts: { who?: typeof ANN; line?: string; theme?: 'light' | 'dark' } = {}) {
  await serve(page, hub);
  await page.goto('/');
  if (opts.line) await keepLine(page, opts.line);
  if (opts.who) await storeSession(page, opts.who);
  if (opts.theme) await page.evaluate((t) => localStorage.setItem('hw-theme', t), opts.theme);
  await page.reload();
  await expect(page.locator('.signin-slot > button').first()).toBeVisible();
}
async function finish(page: Page) {
  await page.locator('.move[data-token="u0"]').click();
  await expect(page.locator('.count')).toHaveText('0');
}
async function signInByCode(page: Page, who: typeof ANN) {
  await button(page, 'Email code').click();
  await page.getByLabel('Email for a sign-in code', { exact: true }).fill(who.email);
  await button(page, 'Email me a sign-in code').click();
  await page.getByLabel('Sign-in code', { exact: true }).fill(GOOD_CODE);
  await button(page, 'Sign in').click();
  await expect(page.locator('.hw-signin-person')).toContainText(who.email);
}

test.describe('AC-38 sign-in in the header', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`the buttons, the panel and the code box in the ${theme} theme`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 720 });
      await open(page, { theme });
      const google = button(page, 'Sign in with Google');
      const email = button(page, 'Email code');
      const css = (sel: ReturnType<Page['locator']>, prop: string) => sel.evaluate((e, p) => getComputedStyle(e).getPropertyValue(p), prop);
      const want =
        theme === 'dark'
          ? { bg: 'rgb(19, 19, 20)', border: 'rgb(142, 145, 143)', text: 'rgb(227, 227, 227)' }
          : { bg: 'rgb(255, 255, 255)', border: 'rgb(116, 119, 117)', text: 'rgb(31, 31, 31)' };
      for (const b of [google, email]) {
        expect(await css(b, 'background-color')).toBe(want.bg);
        expect(await css(b, 'border-top-color')).toBe(want.border);
        expect(await css(b, 'border-top-width')).toBe('1px');
        expect(await css(b, 'color')).toBe(want.text);
      }
      // the G of the theme, Google's asset from signin-assets.zip, and only that one
      await expect(google.locator(`.hw-g-${theme} svg`)).toBeVisible();
      await expect(google.locator(`.hw-g-${theme === 'dark' ? 'light' : 'dark'} svg`)).toBeHidden();
      // the panel and the code box follow the page
      const pageBg = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--surface').trim());
      await email.click();
      const panel = page.locator('.hw-signin-panel');
      await expect(panel).toBeVisible();
      const hex = (rgb: string) => `#${(rgb.match(/\d+/g) ?? []).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`;
      expect(hex(await css(panel, 'background-color'))).toBe(pageBg);
      await page.getByLabel('Email for a sign-in code', { exact: true }).fill(ANN.email);
      await button(page, 'Email me a sign-in code').click();
      const box = page.getByLabel('Sign-in code', { exact: true });
      await expect(box).toBeVisible();
      expect(hex(await css(box, 'background-color'))).toBe(pageBg);
      const textColour = await page.evaluate(() => getComputedStyle(document.body).color);
      expect(await css(box, 'color')).toBe(textColour);
    });
  }

  test('at 375 x 667: the icons are 44 px, nothing scrolls sideways, and the drawing, the count and the goal are in view (AC-11, AC-23)', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await open(page);
    for (const name of ['Sign in with Google', 'Email code']) {
      const box = await button(page, name).boundingBox();
      expect(box?.width).toBe(44);
      expect(box?.height).toBe(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    for (const sel of ['.board svg.board-svg', '.count', '.goal', '.goal-next']) {
      const b = await page.locator(sel).boundingBox();
      expect(b && b.y >= 0 && b.y + b.height <= 667, sel).toBe(true);
    }
    await expect(page.locator('.count')).toHaveText('11');
  });

  test('R4.1-5: when the sign-in chunk cannot load, the header says so at 375 px, nothing scrolls sideways, and the puzzle plays', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await serve(page, hub);
    let aborted = 0;
    await page.route(/\/assets\/account-[^/]*\.js$/, (r) => {
      aborted++;
      return r.abort('internetdisconnected');
    });
    const unhandled: string[] = [];
    page.on('pageerror', (e) => unhandled.push(e.message));
    await page.goto('/');
    await expect(page.locator('.signin-slot')).toHaveText('Sign-in could not load. Reload the page to try again.');
    expect(aborted).toBeGreaterThan(0);
    await expect(page.locator('.signin-slot > button')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await expect(page.locator('.count')).toHaveText('11');
    await button(page, 'Add a twist').click();
    await page.locator('.strand-pick').first().click();
    await page.locator('.choice').first().click();
    await expect(page.locator('.count')).toHaveText('12');
    expect(unhandled).toEqual([]);
  });

  test('record_visit() on a page load while signed in, and on a sign-in by the emailed code; playing never asks for sign-in', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await open(page, { line: ALMOST });
    expect(hub.visits(ANN)).toBe(0);
    await finish(page);
    await expect(keepText(page)).toHaveText('Sign in to keep your solves.');
    await expect(page.locator('.hw-signin-panel')).toBeHidden();
    expect(hub.rest.log).toEqual([]);
    await signInByCode(page, ANN);
    await expect.poll(() => hub.visits(ANN)).toBe(1);
    await page.reload();
    await expect(page.locator('.hw-signin-person')).toBeVisible();
    await expect.poll(() => hub.visits(ANN)).toBe(2);
    // the person's panel: My solves and Delete my account
    await page.locator('.hw-signin-person').click();
    await expect(button(page, 'My solves')).toBeVisible();
    await expect(page.locator('.hw-account-delete summary')).toHaveText('Delete my account');
  });
});

test.describe('AC-40 keeping a solve', () => {
  test("Google's return is a page load: the line finished signed out is offered, not saved, and the visit is recorded", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await open(page, { line: ALMOST });
    await finish(page);
    hub.google = ANN;
    await Promise.all([page.waitForURL(/\?code=fake/), button(page, 'Sign in with Google').click()]);
    await expect(page.locator('.hw-signin-person')).toContainText(ANN.email);
    await expect(page.locator('.count')).toHaveText('0');
    await expect(button(page, 'Save to my solves')).toBeVisible();
    await expect.poll(() => hub.visits(ANN)).toBe(1);
    expect(inserts()).toHaveLength(0);
    await button(page, 'Save to my solves').click();
    await expect(keepText(page)).toHaveText('Saved to your solves.');
    expect(inserts()).toHaveLength(1);
  });

  test('the emailed link in a new page of the same context: signed in there, the finished line is offered and not saved', async ({ context, page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await serve(context, hub);
    await open(page, { line: ALMOST });
    await finish(page);
    const link = await context.newPage();
    await link.goto(`/?token_hash=${hub.linkFor(BOB)}&type=email`);
    await button(link, 'Finish signing in').click();
    await expect(link.locator('.hw-signin-person')).toContainText(BOB.email);
    await expect(link.locator('.count')).toHaveText('0');
    await expect(button(link, 'Save to my solves')).toBeVisible();
    // the first page hears of the sign-in from the library, and offers too
    await expect(button(page, 'Save to my solves')).toBeVisible();
    // each open page records the person it now shows once (D-52): the link's page and the first page
    await expect.poll(() => hub.visits(BOB)).toBe(2);
    expect(inserts()).toHaveLength(0);
  });

  test('signed in, the finishing move saves once; My solves lists it; a sign-out closes My solves and keeps the game', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await open(page, { who: ANN, line: ALMOST });
    await finish(page);
    await expect(keepText(page)).toHaveText('Saved to your solves.');
    expect(inserts()).toHaveLength(1);
    await page.locator('.hw-signin-person').click();
    await button(page, 'My solves').click();
    const list = page.locator('.solves-list li');
    await expect(list).toHaveCount(1);
    await expect(list).toContainText("Goeritz's loop: 18 moves, peak 12, 0 hints.");
    await expect(page.locator('.solves-list a')).toHaveAttribute('href', `./#r=1:${WAY}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await page.locator('.hw-signin-person').click();
    await page.locator('.hw-signin-signout').click();
    await expect(page.locator('.my-solves')).toBeHidden();
    await expect(page.locator('.solves-list li')).toHaveCount(0);
    await expect(page.locator('.count')).toHaveText('0');
    await expect(keepText(page)).toHaveText('Sign in to keep your solves.');
  });

  test('the change of person: A signs out, B signs in; nothing of A\'s reaches B\'s view or B\'s save', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await open(page, { who: ANN, line: ALMOST });
    await finish(page);
    await expect(keepText(page)).toHaveText('Saved to your solves.');
    await page.locator('.hw-signin-person').click();
    await page.locator('.hw-signin-signout').click();
    await signInByCode(page, BOB);
    await expect(button(page, 'Save to my solves')).toBeVisible();
    await page.locator('.hw-signin-person').click();
    await button(page, 'My solves').click();
    await expect(page.locator('.solves-status')).toHaveText('No solves yet. Finish the puzzle and it appears here.');
    await button(page, 'Save to my solves').click();
    await expect(keepText(page)).toHaveText('Saved to your solves.');
    await expect(page.locator('.solves-list li')).toHaveCount(1);
    expect(inserts().map((e) => e.who)).toEqual([ANN.id, BOB.id]);
    expect((await hub.rest.rows<{ user_id: string }>('solves')).map((r) => r.user_id).sort()).toEqual([ANN.id, BOB.id].sort());
  });
});

test.describe('AC-41 export and delete', () => {
  test('Export my data downloads the solves and the first and last visit; Delete all my solves asks once, then removes them', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await open(page, { who: ANN, line: ALMOST });
    await finish(page);
    await expect(keepText(page)).toHaveText('Saved to your solves.');
    await page.locator('.hw-signin-person').click();
    await button(page, 'My solves').click();
    await expect(page.locator('.solves-list li')).toHaveCount(1);
    const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Export my data').click()]);
    expect(download.suggestedFilename()).toBe('tangle-to-untie-my-data.json');
    const text = await (await download.createReadStream()).toArray().then((c) => Buffer.concat(c).toString('utf8'));
    const v = JSON.parse(text);
    expect(v.first_seen).toBeTruthy();
    expect(v.last_seen).toBeTruthy();
    expect(v.solves).toEqual([expect.objectContaining({ puzzle: 'goeritz', replay: WAY, moves: 18, peak: 12, hints: 0 })]);
    expect(text).not.toContain(ANN.email);
    await button(page, 'Delete all my solves').click();
    await expect(button(page, 'Keep them')).toBeFocused();
    await button(page, 'Yes, delete them').click();
    await expect(page.locator('.solves-status')).toHaveText('Your saved solves are deleted.');
    expect(await hub.rest.rows('solves')).toEqual([]);
    await expect(button(page, 'Save to my solves')).toBeVisible();
  });
});

test.describe('AC-42 the admin page', () => {
  test('at 375 px: signed out the buttons; a non-admin is told; an admin sees the people; nothing scrolls sideways', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await hub.rest.makeAdmin(ADA.id);
    await hub.rest.db.query(`insert into app_tangle_to_untie.visits (user_id) values ($1)`, [ANN.id]);
    await hub.rest.db.query(`insert into app_tangle_to_untie.solves (user_id, puzzle, replay, moves, peak, hints) values ($1, 'goeritz', 'a', 18, 12, 0)`, [ANN.id]);
    await serve(page, hub);
    await page.goto('/admin.html');
    await expect(page.locator('.admin-status')).toHaveText('Sign in with the buttons above to see who signed in.');
    await expect(button(page, 'Sign in with Google')).toBeVisible();
    await storeSession(page, BOB);
    await page.reload();
    await expect(page.locator('.admin-status')).toHaveText('This page is for HintWise admins.');
    await storeSession(page, ADA);
    await page.reload();
    await expect(page.locator('.admin-table')).toBeVisible();
    const row = page.locator('.admin-table tbody tr', { hasText: ANN.email });
    await expect(row).toContainText(ANN.name);
    await expect(row.locator('td[data-label="Solves"]')).toHaveText('1');
    await expect(row.locator('td[data-label="Fewest moves"]')).toHaveText('18');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  });
});

test.describe('AC-51 the sign-in panels stay inside the screen on a phone', () => {
  const WIDTHS = [320, 360, 375, 390, 414];
  for (const path of ['/', '/admin.html']) {
    for (const theme of ['light', 'dark'] as const) {
      test(`${path} in the ${theme} theme: the email box, the code box, the person's panel and Delete my account opened`, async ({ page }) => {
        await serve(page, hub);
        await page.setViewportSize({ width: 414, height: 800 });
        await page.goto(path);
        await page.evaluate((t) => localStorage.setItem('hw-theme', t), theme);
        await page.reload();
        await expect(page.locator('.signin-slot > button').first()).toBeVisible();
        const panel = page.locator('.hw-signin-panel:visible');
        const inside = async (state: string) => {
          for (const w of WIDTHS) {
            await page.setViewportSize({ width: w, height: 800 });
            await expect(panel, `${state} at ${w}`).toHaveCount(1);
            const box = await panel.boundingBox();
            expect(box, `${state} at ${w}`).not.toBeNull();
            const b = box as { x: number; width: number };
            expect(b.x, `${state} at ${w}: the left edge`).toBeGreaterThanOrEqual(0);
            expect(b.x + b.width, `${state} at ${w}: the right edge`).toBeLessThanOrEqual(w);
            expect(await page.evaluate(() => document.documentElement.scrollWidth), `${state} at ${w}: no sideways scroll`).toBeLessThanOrEqual(w);
          }
        };
        await button(page, 'Email code').click();
        const email = page.getByLabel('Email for a sign-in code', { exact: true });
        await expect(email).toBeVisible();
        await inside('the email box');
        await email.fill(ANN.email);
        await button(page, 'Email me a sign-in code').click();
        const code = page.getByLabel('Sign-in code', { exact: true });
        await expect(code).toBeVisible();
        await inside('the code box');
        await code.fill(GOOD_CODE);
        await button(page, 'Sign in').click();
        await expect(page.locator('.hw-signin-person')).toContainText(ANN.email);
        await page.locator('.hw-signin-person').click();
        await expect(panel.locator('.hw-account-delete summary')).toHaveText('Delete my account');
        if (path === '/') await expect(button(page, 'My solves')).toBeVisible();
        await inside("the person's panel");
        await panel.locator('.hw-account-delete summary').click();
        await expect(panel.locator('.hw-account-delete[open]')).toHaveCount(1);
        await inside('Delete my account opened');
      });
    }
  }
});

test.describe('AC-43 analytics', () => {
  test('a first twist, a solve and a replay call window.hintwise.track with a short name and counts only', async ({ page }) => {
    await page.addInitScript(() => {
      const calls: unknown[] = [];
      (window as unknown as { calls: unknown[] }).calls = calls;
      (window as unknown as { hintwise: unknown }).hintwise = { track: (n: string, x?: unknown) => void calls.push([n, x ?? null]) };
    });
    await page.setViewportSize({ width: 1280, height: 720 });
    await open(page, { line: ALMOST });
    await finish(page);
    const solved = (await page.evaluate(() => (window as unknown as { calls: unknown[] }).calls)) as unknown[];
    expect(solved).toContainEqual(['solve', { moves: 18, peak: 12, hints: 0 }]);
    await page.goto(`/#r=1:${WAY}`);
    await page.reload();
    await expect(button(page, 'Play from here')).toBeVisible();
    const calls = (await page.evaluate(() => (window as unknown as { calls: [string, Record<string, unknown> | null][] }).calls)) as [string, Record<string, unknown> | null][];
    expect(calls).toContainEqual(['replay_open', { moves: 18 }]);
    await page.goto('/');
    await page.evaluate(() => localStorage.removeItem('tangle.current.v1'));
    await page.reload();
    await page.locator('[data-action="twist"]').click();
    await page.locator('.strand-pick').first().click();
    await page.locator('.choice').first().click();
    const after = (await page.evaluate(() => (window as unknown as { calls: [string, unknown][] }).calls)) as [string, unknown][];
    expect(after.map((c) => c[0])).toContain('first_twist');
    for (const [name, x] of after) {
      expect(name).toMatch(/^[a-z][a-z0-9_]{0,39}$/);
      for (const v of Object.values((x as Record<string, unknown>) ?? {})) expect(typeof v).toBe('number');
    }
  });
});
