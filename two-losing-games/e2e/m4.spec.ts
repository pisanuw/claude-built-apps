/**
 * Milestone 4 on the build with the production URL (the "live-build" project): the real sign-in library and panel,
 * auth.hintwise.org answered by e2e/stubs.ts, and its Data API by test/pglite-rest.ts, a real Postgres with migration
 * 0001 in which row level security, the grants and the 500 trigger decide. A signed-out visit asks nothing (AC-28);
 * the panel follows the theme (AC-25); a sign-in by code merges the device's patterns (AC-29); a sign-out and another
 * person leave nothing (AC-30); failures (AC-31); Google's round trip brings the run back (AC-32); My data (AC-33);
 * the admin page (AC-34, AC-35); About (AC-52).
 */
import { expect, test, type Page } from '@playwright/test';
import { PgRest, SCHEMA } from '../test/pglite-rest';
import { ANN, BOB, serve, signedIn, signInByCode } from './stubs';

let rest: PgRest;
test.beforeAll(async () => {
  rest = await PgRest.start();
});
test.beforeEach(async () => {
  await rest.db.exec(`delete from ${SCHEMA}.patterns; delete from ${SCHEMA}.visits; delete from platform.admins;`);
});

const rows = async (who: string) => (await rest.db.query<{ pattern: string }>(`select pattern from ${SCHEMA}.patterns where user_id = $1 order by pattern`, [who])).rows.map((r) => r.pattern);
const visits = async (who: string) => (await rest.db.query(`select * from ${SCHEMA}.visits where user_id = $1`, [who])).rows.length;
const entries = (page: Page) => page.locator('.tried-list li').evaluateAll((lis) => lis.map((li) => (li as HTMLElement).dataset.form).sort());
const bar = (page: Page) => page.locator('.signin-slot');
const deviceList = (page: Page) => page.evaluate(() => localStorage.getItem('two-losing-games.patterns'));

test('AC-28: a signed-out visit asks auth.hintwise.org for nothing: no Data API call, no database function', async ({ page }) => {
  const served = await serve(page, rest);
  await page.goto('/');
  await expect(bar(page).getByRole('button', { name: 'Sign in with Google', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Play game A' }).click();
  await page.getByRole('button', { name: 'Play game B' }).click();
  await page.getByRole('button', { name: 'Run ABB' }).first().click();
  await page.getByRole('button', { name: 'Remove B', exact: true }).click();
  await page.goto('/#/data');
  await expect(page.locator('.data-summary')).toHaveText('2 patterns are saved on this device.');
  await page.goto('/#/admin');
  await expect(page.locator('.admin-body')).toHaveText('This page is for HintWise admins');
  await page.goto('/#/about');
  expect(served.seen).toEqual([]);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`AC-25 (${scheme}): the two separate buttons at the right of the top bar, in Google's ${scheme} values, and the panel in the page's theme`, async ({ page }) => {
    await serve(page, rest);
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/');
    const google = bar(page).getByRole('button', { name: 'Sign in with Google', exact: true });
    const email = bar(page).getByRole('button', { name: 'Email code', exact: true });
    await expect(google).toBeVisible();
    await expect(email).toBeVisible();
    const style = await google.evaluate((b) => {
      const s = getComputedStyle(b);
      return [s.backgroundColor, s.borderTopColor, s.color];
    });
    expect(style).toEqual(scheme === 'dark' ? ['rgb(19, 19, 20)', 'rgb(142, 145, 143)', 'rgb(227, 227, 227)'] : ['rgb(255, 255, 255)', 'rgb(116, 119, 117)', 'rgb(31, 31, 31)']);
    // At the right: after the name, before the theme switch.
    const [h1, g, toggle] = await Promise.all([page.locator('.top-bar h1').boundingBox(), google.boundingBox(), page.locator('hw-theme-toggle').boundingBox()]);
    expect(g!.x).toBeGreaterThan(h1!.x + h1!.width);
    expect(g!.x + g!.width).toBeLessThanOrEqual(toggle!.x);
    await email.click();
    const panel = page.locator('.hw-signin-panel');
    await expect(panel).toBeVisible();
    const [panelBg, surface] = await Promise.all([panel.evaluate((p) => getComputedStyle(p).backgroundColor), page.locator('.chart-svg').evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--surface').trim())]);
    expect(panelBg).toBe(scheme === 'dark' ? 'rgb(24, 27, 41)' : 'rgb(255, 255, 255)');
    expect(surface).toBe(scheme === 'dark' ? '#181b29' : '#ffffff');
  });
}

for (const width of [320, 360, 375]) {
  for (const wide of [false, true]) {
    test(`AC-25 and R4.1-3 at ${width} px${wide ? ', with a wider font' : ''}: the top bar holds one row, round icon buttons with their full names, nothing past the edge`, async ({ page }) => {
      await serve(page, rest);
      await page.setViewportSize({ width, height: 667 });
      await page.goto('/');
      const google = bar(page).getByRole('button', { name: 'Sign in with Google', exact: true });
      await expect(google).toBeVisible();
      // A system font wider than this machine's (CI's wrapped the bar at 375 px): a wide face and more spacing.
      if (wide) await page.addStyleTag({ content: '.top-bar, .top-bar button { font-family: "DejaVu Sans", Verdana, sans-serif !important; letter-spacing: 0.08em !important; }' });
      const parts = [page.locator('.top-bar h1'), google, bar(page).getByRole('button', { name: 'Email code', exact: true }), page.locator('hw-theme-toggle')];
      const boxes = await Promise.all(parts.map((p) => p.boundingBox()));
      // One row: every part's box overlaps every other's vertically, whatever their widths.
      const top = Math.max(...boxes.map((b) => b!.y));
      const bottom = Math.min(...boxes.map((b) => b!.y + b!.height));
      expect(top, `tops ${boxes.map((b) => b!.y)}`).toBeLessThan(bottom);
      for (const b of boxes) expect(b!.x + b!.width).toBeLessThanOrEqual(width + 0.5);
      expect(Math.round(boxes[1]!.width)).toBe(40);
      expect(Math.round(boxes[2]!.width)).toBe(40);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.getByRole('button', { name: 'Play game A' }).click();
      await expect(page.locator('.result .verdict')).toHaveText('Sinks');
    });
  }
}

test("AC-28, AC-29, AC-56: a sign-in by the emailed code records the visit; on the yes the device's patterns join the account and the device is emptied", async ({ page }) => {
  const served = await serve(page, rest);
  await rest.addUser(ANN.id, ANN.email);
  await rest.db.query(`insert into ${SCHEMA}.patterns (user_id, pattern) values ($1, 'ABB'), ($1, 'B')`, [ANN.id]);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play game A' }).click();
  await page.getByLabel('Your pattern').fill('AAB');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await page.getByLabel('Your pattern').fill('BAB');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect.poll(async () => JSON.parse((await deviceList(page)) ?? '[]').sort()).toEqual(['A', 'AAB', 'ABB']);
  await signInByCode(page, ANN.email);
  // Milestone 5 (AC-55): nothing is added before the yes.
  await expect(page.locator('.browser-question')).toHaveText('This browser has patterns that are not in your account: 2. Add them to your account?');
  expect(await rows(ANN.id)).toEqual(['ABB', 'B']);
  await page.getByRole('button', { name: 'Add them', exact: true }).click();
  await expect.poll(() => entries(page)).toEqual(['A', 'AAB', 'ABB', 'B']);
  expect(await rows(ANN.id)).toEqual(['A', 'AAB', 'ABB', 'B']);
  expect(await deviceList(page)).toBeNull();
  expect(await visits(ANN.id)).toBe(1);
  expect(served.seen.filter((s) => s === 'POST /rest/v1/rpc/touch_visit')).toHaveLength(1);
  // The tab shown again says SIGNED_IN again: no second visit record.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.getByRole('button', { name: 'Play game B' }).click();
  expect(served.seen.filter((s) => s === 'POST /rest/v1/rpc/touch_visit')).toHaveLength(1);
});

test('AC-29: a run signed in is saved and shows in a second browser after sign-in; "Remove" deletes it from the account', async ({ page, browser }) => {
  await serve(page, rest);
  await signedIn(page, rest, ANN);
  await expect(page.locator('.tried .empty')).toBeVisible();
  await page.getByLabel('Your pattern').fill('ABABB');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect.poll(() => entries(page)).toEqual(['ABABB']);
  expect(await rows(ANN.id)).toEqual(['ABABB']);
  expect(await deviceList(page)).toBeNull();
  const other = await browser.newContext();
  const second = await other.newPage();
  await serve(second, rest);
  await second.goto('/');
  await signInByCode(second, ANN.email);
  await expect.poll(() => entries(second)).toEqual(['ABABB']);
  await second.getByRole('button', { name: 'Remove ABABB', exact: true }).click();
  await expect(second.locator('.list-status')).toContainText('Removed ABABB.');
  expect(await rows(ANN.id)).toEqual([]);
  await other.close();
});

test('AC-30: a sign-out leaves nothing of Ann on screen or on the device; Bob then signs in and sees only his own, and Ann\'s list is untouched', async ({ page }) => {
  await serve(page, rest);
  await rest.addUser(BOB.id, BOB.email);
  await rest.db.query(`insert into ${SCHEMA}.patterns (user_id, pattern) values ($1, 'B')`, [BOB.id]);
  await signedIn(page, rest, ANN);
  await page.getByLabel('Your pattern').fill('ABABB');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect.poll(() => entries(page)).toEqual(['ABABB']);
  await expect(page.locator('.reveal')).toBeVisible();
  await bar(page).locator('.hw-signin-person').click();
  await bar(page).getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(bar(page).getByRole('button', { name: 'Sign in with Google', exact: true })).toBeVisible();
  await expect(page.locator('.tried .empty')).toHaveText('Nothing yet. Play game A to start.');
  await expect(page.locator('.result')).toHaveText('');
  await expect(page.locator('.chart')).toBeHidden();
  await expect(page.locator('.reveal')).toHaveCount(0);
  await expect(page.locator('.goal-count')).toHaveText(/^0 of 6/);
  expect(await page.evaluate(() => location.hash)).toBe('');
  expect(await page.locator('main').innerText()).not.toContain('ABABB');
  expect(await deviceList(page)).toBeNull();
  expect(await page.evaluate(() => sessionStorage.getItem('two-losing-games.last'))).toBeNull();
  await page.reload();
  expect(await page.locator('main').innerText()).not.toContain('ABABB');
  await signInByCode(page, BOB.email);
  await expect.poll(() => entries(page)).toEqual(['B']);
  expect(await page.locator('main').innerText()).not.toContain('ABABB');
  expect(await rows(BOB.id)).toEqual(['B']);
  expect(await rows(ANN.id)).toEqual(['ABABB']);
});

test('AC-31: a failing Data API: the load says so with "Try again" and keeps the device\'s patterns; a failed save and a failed removal say so', async ({ page }) => {
  const served = await serve(page, rest);
  await page.goto('/');
  await page.getByLabel('Your pattern').fill('AAB');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect.poll(() => deviceList(page)).toBe('["AAB"]');
  served.broken.add('GET /rest/v1/patterns');
  await signInByCode(page, ANN.email);
  await expect(page.locator('.account-note')).toHaveText('Your patterns could not be loaded. Try again');
  expect(await deviceList(page)).toBe('["AAB"]');
  await page.getByRole('button', { name: 'Play game A' }).click();
  await expect(page.locator('.result .verdict')).toHaveText('Sinks');
  served.broken.clear();
  await page.locator('.account-note').getByRole('button', { name: 'Try again' }).click();
  await expect.poll(() => entries(page)).toEqual(['A']);
  expect(await deviceList(page)).toBe('["AAB"]');
  await page.getByRole('button', { name: 'Add them', exact: true }).click();
  await expect.poll(() => entries(page)).toEqual(['A', 'AAB']);
  expect(await deviceList(page)).toBeNull();
  served.broken.add('POST /rest/v1/patterns');
  await page.getByLabel('Your pattern').fill('ABB');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.locator('.result-not-saved')).toHaveText('That pattern was not saved. Try again');
  served.broken.clear();
  await page.locator('.result-not-saved').getByRole('button', { name: 'Try again' }).click();
  await expect.poll(() => entries(page)).toEqual(['A', 'AAB', 'ABB']);
  served.broken.add('DELETE /rest/v1/patterns');
  await page.getByRole('button', { name: 'Remove AAB', exact: true }).click();
  await expect(page.locator('.account-note')).toHaveText('That pattern was not removed. Try again');
  expect(await rows(ANN.id)).toEqual(['A', 'AAB', 'ABB']);
});

test("AC-31: while the account's list loads, the list says \"Loading your patterns...\"", async ({ page }) => {
  await serve(page, rest);
  let release: () => void = () => undefined;
  const held = new Promise<void>((r) => (release = r));
  await page.route('https://auth.hintwise.org/rest/v1/patterns?select=pattern*', async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto('/');
  await signInByCode(page, ANN.email);
  await expect(page.locator('.tried .loading')).toHaveText('Loading your patterns...');
  release();
  await expect(page.locator('.tried .empty')).toBeVisible();
});

test('R4.1-1: signed in, a reload of a saved run\'s address (and of a rotation with a seed) says nothing about the list; signed out it never did', async ({ page }) => {
  await serve(page, rest);
  await signedIn(page, rest, ANN);
  await page.getByLabel('Your pattern').fill('ABB');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect.poll(() => entries(page)).toEqual(['ABB']);
  for (const hash of ['#/p/ABB', '#/p/BAB/9']) {
    if (hash !== '#/p/ABB') {
      await page.getByLabel('Your pattern').fill('BAB');
      await page.getByRole('button', { name: 'Run', exact: true }).click();
      await page.evaluate((h) => history.replaceState(history.state, '', h), hash);
    }
    await page.reload();
    await expect.poll(() => entries(page)).toEqual(['ABB']);
    await expect(page.locator('.result-pattern')).toHaveText(hash === '#/p/ABB' ? 'ABB' : 'BAB');
    await expect(page.locator('.result-not-listed')).toHaveCount(0);
  }
  // Signed out on a fresh browser, a listed pattern's reload: no line either.
  await bar(page).locator('.hw-signin-person').click();
  await bar(page).getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.getByLabel('Your pattern').fill('AAB');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.locator('.result-pattern')).toHaveText('AAB');
  await page.reload();
  await expect(page.locator('.result-pattern')).toHaveText('AAB');
  await expect(page.locator('.result-not-listed')).toHaveCount(0);
});

for (const width of [320, 360, 375]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`AC-59 at ${width} px (${scheme}): the email panel, the code box and the person's menu lie inside the screen`, async ({ page }) => {
      await serve(page, rest);
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 667 });
      await page.goto('/');
      const panel = page.locator('.hw-signin-panel');
      const inside = async (what: string) => {
        await expect(panel).toBeVisible();
        const b = (await panel.boundingBox())!;
        expect(b.x, `${what}: left ${b.x}`).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width, `${what}: right ${b.x + b.width} of ${width}`).toBeLessThanOrEqual(width);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      };
      await bar(page).getByRole('button', { name: 'Email code', exact: true }).click();
      await expect(bar(page).getByRole('textbox', { name: 'Email for a sign-in code', exact: true })).toBeVisible();
      await inside('the email panel');
      await bar(page).getByRole('textbox', { name: 'Email for a sign-in code', exact: true }).fill(ANN.email);
      await bar(page).getByRole('button', { name: 'Email me a sign-in code', exact: true }).click();
      await expect(bar(page).getByRole('textbox', { name: 'Sign-in code', exact: true })).toBeVisible();
      await inside('the code box');
      await bar(page).getByRole('textbox', { name: 'Sign-in code', exact: true }).fill('123456');
      await bar(page).getByRole('button', { name: 'Sign in', exact: true }).click();
      await bar(page).locator('.hw-signin-person').waitFor();
      if (!(await panel.isVisible())) await bar(page).locator('.hw-signin-person').click();
      await expect(panel.locator('.hw-account-delete summary')).toHaveText('Delete my account');
      await inside("the person's menu");
    });
  }
}

test('AC-30 path 1 (D-59): a fresh pattern link opened while signed in never reaches the device, nor announces a solved goal; with the list failing, Bob gets nothing', async ({ page, context }) => {
  const served = await serve(page, rest);
  await signedIn(page, rest, ANN);
  await page.getByLabel('Your pattern').fill('ABB');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect.poll(() => entries(page)).toEqual(['ABB']);
  // A new tab on the same session opens the link to ABB, which Ann already has.
  const tab = await context.newPage();
  await serve(tab, rest);
  await tab.goto('/#/p/ABB');
  await expect(tab.locator('.result-pattern')).toHaveText('ABB');
  await expect.poll(() => entries(tab)).toEqual(['ABB']);
  expect(await deviceList(tab)).toBeNull();
  await expect(tab.locator('.goal-status')).toHaveText('');
  await tab.close();
  // The account's list fails to load, and a link to AAB (with a seed, in lower case) is opened.
  served.broken.add('GET /rest/v1/patterns');
  await page.goto('about:blank');
  await page.goto('/#/p/aab/3');
  await expect(page.locator('.account-note')).toHaveText('Your patterns could not be loaded. Try again');
  expect(await deviceList(page)).toBeNull();
  await bar(page).locator('.hw-signin-person').click();
  await bar(page).getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.locator('.tried .empty')).toBeVisible();
  expect(await deviceList(page)).toBeNull();
  served.broken.clear();
  await signInByCode(page, BOB.email);
  await expect(page.locator('.tried .empty')).toBeVisible();
  expect(await rows(BOB.id)).toEqual([]);
  // The nearest case: signed out, a fresh link still adds to the device (D-23).
  await bar(page).locator('.hw-signin-person').click();
  await bar(page).getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.goto('/#/p/AABB');
  await expect.poll(() => deviceList(page)).toBe('["AABB"]');
});

test("AC-32: Google's round trip from a run comes back to the same pattern and seed, signed in, and the key is gone", async ({ page }) => {
  await serve(page, rest);
  await page.goto('/#/p/AAB/5');
  await expect(page.locator('.result-pattern')).toHaveText('AAB');
  await Promise.all([page.waitForURL(/\?code=fake/), bar(page).getByRole('button', { name: 'Sign in with Google', exact: true }).click()]);
  await expect(bar(page).locator('.hw-signin-person')).toBeVisible();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/p/AAB/5');
  await expect(page.locator('.result-pattern')).toHaveText('AAB');
  expect(await page.evaluate(() => sessionStorage.getItem('two-losing-games.last'))).toBeNull();
  expect(page.url()).not.toContain('code=');
  // Milestone 5 (AC-55, Manager's J1): the run comes back but is not saved by itself; AAB, kept in this browser
  // signed out, is in the question and joins on "Add them".
  await expect(page.locator('.browser-question')).toHaveText('This browser has patterns that are not in your account: 1. Add them to your account?');
  expect(await entries(page)).toEqual([]);
  await page.getByRole('button', { name: 'Add them', exact: true }).click();
  await expect.poll(() => entries(page)).toEqual(['AAB']);
});

test('AC-32 and S2-3: the emailed link opened in a new tab shows the home screen, and the tab that asked keeps its run and is signed in', async ({ page, context }) => {
  await serve(page, rest);
  await page.goto('/#/p/ABB/9');
  await expect(page.locator('.result-pattern')).toHaveText('ABB');
  await bar(page).getByRole('button', { name: 'Email code', exact: true }).click();
  await bar(page).getByRole('textbox', { name: 'Email for a sign-in code', exact: true }).fill(ANN.email);
  await bar(page).getByRole('button', { name: 'Email me a sign-in code', exact: true }).click();
  await expect(bar(page).getByRole('textbox', { name: 'Sign-in code', exact: true })).toBeVisible();
  const link = await context.newPage();
  await serve(link, rest);
  await link.goto(`/?token_hash=hash-${ANN.id}&type=email`);
  await link.getByRole('button', { name: 'Finish signing in', exact: true }).click();
  await expect(link.locator('.signin-slot .hw-signin-person')).toBeVisible();
  expect(await link.evaluate(() => location.hash)).toBe('');
  await expect(link.locator('.result')).toHaveText('');
  // The first tab hears of the sign-in and keeps its run.
  await expect(bar(page).locator('.hw-signin-person')).toBeVisible();
  await expect(page.locator('.result-pattern')).toHaveText('ABB');
  expect(await page.evaluate(() => location.hash)).toBe('#/p/ABB/9');
});

test('AC-33: My data signed in: the summary, the download with dates, and "Delete my data in this app" after a yes', async ({ page }) => {
  await serve(page, rest);
  await signedIn(page, rest, ANN);
  await page.getByLabel('Your pattern').fill('ABB');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect.poll(() => entries(page)).toEqual(['ABB']);
  await page.getByRole('link', { name: 'My data' }).click();
  await expect(page.getByRole('heading', { name: 'My data' })).toBeFocused();
  await expect(page.locator('.data-summary')).toHaveText(/^You have 1 pattern saved\. First used signed in: /);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download my data' }).click()]);
  expect(download.suggestedFilename()).toBe('two-losing-games-my-data.json');
  const file = JSON.parse(await (await download.createReadStream()).toArray().then((c) => Buffer.concat(c).toString('utf8'))) as { patterns: { pattern: string; created_at: string }[]; first_seen: string; last_seen: string };
  expect(file.patterns.map((p) => p.pattern)).toEqual(['ABB']);
  expect(Date.parse(file.patterns[0].created_at)).toBeGreaterThan(0);
  expect(Date.parse(file.first_seen)).toBeGreaterThan(0);
  await expect(page.locator('.data')).toContainText('This removes your saved patterns and your first and last visit dates. Your HintWise account stays.');
  await expect(page.locator('.data .hw-account-delete summary')).toHaveText('Delete my account');
  await page.getByRole('button', { name: 'Delete my data in this app' }).click();
  await page.getByRole('button', { name: 'Yes, delete' }).click();
  await expect(page.locator('.data-status')).toHaveText('Deleted 1 pattern. Your list is empty.');
  expect(await rows(ANN.id)).toEqual([]);
  expect(await visits(ANN.id)).toBe(0);
  await page.getByRole('link', { name: 'Back to the game' }).first().click();
  await expect(page.locator('.tried .empty')).toBeVisible();
});

test('AC-34 and AC-35: the admin page says it is for admins to a non-admin, and lists people for an admin', async ({ page }) => {
  await serve(page, rest);
  await rest.addUser(BOB.id, BOB.email);
  await rest.db.query(`update auth.users set raw_user_meta_data = '{"full_name": "Bob Example"}' where id = $1`, [BOB.id]);
  await rest.db.query(`insert into ${SCHEMA}.patterns (user_id, pattern) values ($1, 'B'), ($1, 'AB')`, [BOB.id]);
  await signedIn(page, rest, ANN, '/#/admin');
  await expect(page.locator('.admin-body')).toHaveText('This page is for HintWise admins');
  await rest.db.query('insert into platform.admins (user_id) values ($1)', [ANN.id]);
  await page.reload();
  await expect(page.locator('.admin-table')).toBeVisible();
  const table = await page.locator('.admin-table tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.children].map((td) => td.textContent)));
  // Ann has a visit (newest first), Bob only patterns (no first seen: last).
  expect(table[0][0]).toBe(ANN.email);
  expect(table[1]).toEqual([BOB.email, 'Bob Example', '-', '-', '2']);
});

test('AC-52: About on the live build says the M4 rows and the second services sentence', async ({ page }) => {
  await serve(page, rest);
  await page.goto('/#/about');
  await expect(page.locator('.about')).toContainText('If you sign in, Supabase keeps your account and your patterns, Resend sends the sign-in code, Cloudflare may check that you are a person, and Google is involved only if you choose Google sign-in.');
  await expect(page.locator('.about')).toContainText('A record of each request for a sign-in code.');
});
