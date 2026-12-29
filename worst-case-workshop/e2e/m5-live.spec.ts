/**
 * Milestone 5 on the build with the Supabase values (AC-10's "second preview build"), auth.hintwise.org answered by
 * e2e/live.ts: the sign-in service by stubs, the Data API by migration 0001 in PGlite. AC-10 (the controls, both
 * themes' computed styles, the narrow icons, signed in), AC-31 (the account's list, the visit, sign-out), AC-33's
 * download, AC-34 (the admin link and page), and every request going to a host of SPEC section 6.
 */
import { expect, test, type Page } from '@playwright/test';
import { PgRest } from '../test/pglite-rest';
import { ADMIN, ANN, BOB, serveAuth, sessionJson, signInAs } from './live';

const HOSTS = ['auth.hintwise.org', 'challenges.cloudflare.com'];
let rest: PgRest;

test.beforeEach(async () => {
  rest = await PgRest.start();
});
test.afterEach(async () => {
  await rest.db.close();
});

const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const signin = (page: Page) => page.locator('#signin');
const rowCards = (page: Page) => page.locator('.saved-row .saved-cards').allTextContents();
const hexToRgb = (hex: string) => {
  const n = parseInt(hex.trim().slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
};

test('AC-10 signed out: "Sign in with Google" and "Email code" at the right of the top bar, after the theme switch; only section 6\'s hosts', async ({ page, baseURL }) => {
  const hosts = new Set<string>();
  page.on('request', (r) => hosts.add(new URL(r.url()).host));
  await serveAuth(page, rest);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const google = signin(page).getByRole('button', { name: 'Sign in with Google', exact: true });
  const email = signin(page).getByRole('button', { name: 'Email code', exact: true });
  await expect(google).toBeVisible();
  await expect(email).toBeVisible();
  const [g, e, t, h] = await Promise.all([google.boundingBox(), email.boundingBox(), page.locator('hw-theme-toggle').boundingBox(), page.locator('header h1').boundingBox()]);
  expect(t!.x).toBeGreaterThan(h!.x + h!.width - 1);
  expect(g!.x).toBeGreaterThan(t!.x);
  expect(e!.x).toBeGreaterThan(g!.x);
  expect(e!.x + e!.width).toBeLessThanOrEqual(1280);
  // The workshop works as before; nobody signed in, so the visit is not touched.
  await page.locator('.card[data-place="0"]').click();
  await page.locator('.card[data-place="19"]').click();
  await expect(page.locator('#count')).not.toHaveText('68 comparisons');
  const own = new URL(baseURL!).host;
  expect([...hosts].filter((x) => x !== own && !HOSTS.includes(x))).toEqual([]);
});

test("AC-10 Google's light values on the light page and its dark values on the dark page, with the matching G; Email code the same; the dark panel in the page's surface and text", async ({ page }) => {
  await serveAuth(page, rest);
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const [theme, fill, stroke, text, shown] of [
    ['light', 'rgb(255, 255, 255)', 'rgb(116, 119, 117)', 'rgb(31, 31, 31)', '.hw-g-light'],
    ['dark', 'rgb(19, 19, 20)', 'rgb(142, 145, 143)', 'rgb(227, 227, 227)', '.hw-g-dark'],
  ] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const google = signin(page).getByRole('button', { name: 'Sign in with Google', exact: true });
    const email = signin(page).getByRole('button', { name: 'Email code', exact: true });
    const look = (b: typeof google) =>
      b.evaluate((el) => {
        const s = getComputedStyle(el);
        return { bg: s.backgroundColor, border: s.borderTopColor, width: s.borderTopWidth, color: s.color, weight: s.fontWeight, size: s.fontSize, line: s.lineHeight, h: el.getBoundingClientRect().height };
      });
    const gs = await look(google);
    expect(gs).toMatchObject({ bg: fill, border: stroke, width: '1px', color: text, weight: '500', size: '14px', line: '20px' });
    const es = await look(email);
    expect(es).toMatchObject({ bg: fill, border: stroke, color: text, weight: '500' });
    expect(es.h).toBe(gs.h);
    await expect(google.locator(shown)).toBeVisible();
    await expect(google.locator(shown === '.hw-g-light' ? '.hw-g-dark' : '.hw-g-light')).toBeHidden();
    expect(await google.locator(`${shown} svg`).evaluate((s) => [s.getBoundingClientRect().width, s.getBoundingClientRect().height])).toEqual([20, 20]);
    // The panel, opened by "Email code".
    await email.click();
    const panel = signin(page).locator('.hw-signin-panel');
    await expect(panel).toBeVisible();
    const ps = await panel.evaluate((el) => {
      const root = getComputedStyle(document.documentElement);
      const s = getComputedStyle(el);
      return { bg: s.backgroundColor, color: s.color, surface: root.getPropertyValue('--surface'), text: root.getPropertyValue('--text') };
    });
    if (theme === 'dark') expect([ps.bg, ps.color]).toEqual([hexToRgb(ps.surface), hexToRgb(ps.text)]);
    else expect([ps.bg, ps.color]).toEqual(['rgb(255, 255, 255)', 'rgb(31, 31, 31)']);
    await page.keyboard.press('Escape');
  }
});

for (const size of [
  { width: 375, height: 667 },
  { width: 1280, height: 800 },
]) {
  test(`AC-1 still holds with the sign-in in the bar, at ${size.width} x ${size.height}: the sentence, the count and the 20 cards in the first viewport`, async ({ page }) => {
    await serveAuth(page, rest);
    await page.setViewportSize(size);
    await page.goto('/');
    await expect(signin(page).getByRole('button', { name: 'Email code', exact: true })).toBeVisible();
    const inside = async (sel: string) => {
      const box = (await page.locator(sel).boundingBox())!;
      expect(box.y + box.height, sel).toBeLessThanOrEqual(size.height);
      expect(box.x + box.width, sel).toBeLessThanOrEqual(size.width);
    };
    await inside('.lede');
    await inside('#count');
    await inside('.card[data-place="19"]');
    const bar = (await page.locator('header.top-bar').boundingBox())!;
    test.info().annotations.push({ type: 'measure', description: `${size.width}: the top bar is ${Math.round(bar.height)} px high; the last card ends at ${Math.round(((await page.locator('.card[data-place="19"]').boundingBox())!).y + 0)}` });
  });
}

test.describe('below 640 px', () => {
  test.use({ viewport: { width: 375, height: 667 } });
  test('AC-10 each is a round icon button with its full accessible name; nothing scrolls sideways', async ({ page }) => {
    await serveAuth(page, rest);
    await page.goto('/');
    for (const name of ['Sign in with Google', 'Email code']) {
      const b = signin(page).getByRole('button', { name, exact: true });
      await expect(b).toBeVisible();
      const box = (await b.boundingBox())!;
      expect(Math.abs(box.width - box.height)).toBeLessThan(2);
      expect(box.width).toBeGreaterThanOrEqual(40);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});

test('AC-10, AC-31 signed in: the person, "Sign out" and "Delete my account"; Save goes to the account; the visit once per load; sign-out takes the list away', async ({ page }) => {
  const asked = await serveAuth(page, rest);
  await signInAs(page, ANN);
  await page.goto('/');
  await expect(signin(page).locator('.hw-signin-person')).toContainText(ANN.email);
  await expect(signin(page).getByRole('button', { name: 'Sign out' })).toBeVisible();
  await signin(page).locator('.hw-signin-person').click();
  await expect(signin(page).locator('summary', { hasText: 'Delete my account' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.saved-where')).toHaveText('Kept in your account.');
  await expect(page.locator('.saved-empty')).toHaveText('Nothing saved yet. Press Save to keep the cards as they are now.');
  await btn(page, 'Reversed').click();
  await btn(page, 'Save').click();
  await expect(page.locator('#saved-status')).toHaveText('Saved.');
  expect(await rowCards(page)).toEqual(['20 19 18 17 16 15 14 13 12 11 10 9 8 7 6 5 4 3 2 1']);
  const stored = await rest.db.query<{ cards: number[] }>('select cards from app_worst_case_workshop.arrangements where user_id = $1', [ANN.id]);
  expect(stored.rows.map((r) => r.cards)).toEqual([[20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]]);
  await btn(page, 'Save').click();
  await expect(page.locator('#saved-status')).toHaveText('Already saved.');
  expect(asked.filter((a) => a.endsWith('/rpc/touch_visit'))).toHaveLength(1);
  // A reload reads the account again, and touches the visit once more.
  await page.reload();
  await expect.poll(() => rowCards(page)).toEqual(['20 19 18 17 16 15 14 13 12 11 10 9 8 7 6 5 4 3 2 1']);
  await expect.poll(() => asked.filter((a) => a.endsWith('/rpc/touch_visit')).length).toBe(2);
  const visits = await rest.db.query('select 1 from app_worst_case_workshop.visits where user_id = $1', [ANN.id]);
  expect(visits.rows).toHaveLength(1);
  // Sign-out: the account's list leaves at once; the cards and the best stay.
  await signin(page).getByRole('button', { name: 'Sign out' }).click();
  await expect(page.locator('.saved-where')).toHaveText('Kept in this browser.');
  expect(await rowCards(page)).toEqual([]);
  await expect(page.locator('#count')).toHaveText('75 comparisons');
  await expect(page.locator('.best-value')).toHaveText('Your best: 75');
  await expect(signin(page).getByRole('button', { name: 'Sign in with Google', exact: true })).toBeVisible();
});

test('AC-33 "Download my data" hands over a JSON file of the arrangements and the visit', async ({ page }) => {
  await serveAuth(page, rest);
  await signInAs(page, ANN);
  await page.goto('/');
  await expect(page.locator('.saved-where')).toHaveText('Kept in your account.');
  await btn(page, 'Save').click();
  await expect(page.locator('#saved-status')).toHaveText('Saved.');
  const [download] = await Promise.all([page.waitForEvent('download'), btn(page, 'Download my data').click()]);
  expect(download.suggestedFilename()).toBe('worst-case-workshop-my-data.json');
  const file = test.info().outputPath('data.json');
  await download.saveAs(file);
  const { readFileSync } = await import('node:fs');
  const data = JSON.parse(readFileSync(file, 'utf8')) as { arrangements: { cards: number[] }[]; visit: { first_seen: string } | null };
  expect(data.arrangements.map((a) => a.cards)).toEqual([Array.from({ length: 20 }, (_, i) => i + 1)]);
  expect(data.visit).not.toBeNull();
});

test('AC-34 the "Admin" link and the list for an admin; anyone else gets "Not found" and no list is asked for', async ({ page, browser }) => {
  await rest.addUser(ADMIN.id, ADMIN.email);
  await rest.db.query('insert into platform.admins (user_id) values ($1)', [ADMIN.id]);
  await rest.addUser(BOB.id, BOB.email);
  // Bob uses the app first, so he is listed.
  const bobPage = await browser.newPage({ baseURL: test.info().project.use.baseURL });
  await serveAuth(bobPage, rest);
  await signInAs(bobPage, BOB);
  await bobPage.goto('/');
  await expect(bobPage.locator('.saved-where')).toHaveText('Kept in your account.');
  await expect(bobPage.locator('#admin-link')).toBeHidden();
  const bobAsked: string[] = [];
  bobPage.on('request', (r) => bobAsked.push(new URL(r.url()).pathname));
  await bobPage.goto('/#/admin');
  await expect(bobPage.getByRole('heading', { name: 'Not found' })).toBeVisible();
  expect(bobAsked.filter((p) => p.endsWith('/rpc/admin_users'))).toEqual([]);
  await bobPage.close();
  // The admin.
  await serveAuth(page, rest);
  await signInAs(page, ADMIN);
  await page.goto('/');
  const link = page.getByRole('link', { name: 'Admin', exact: true });
  await expect(link).toBeVisible();
  await link.click();
  await expect(page.getByRole('heading', { name: 'People who signed in' })).toBeVisible();
  const emails = page.locator('.admin-table tbody tr td:first-child');
  await expect(emails).toHaveText([ADMIN.email, BOB.email]);
});

test('R5.1-1 another tab signs A out and B in while A\'s copy waits for an answer: nothing more is sent, and B\'s account stays empty', async ({ page }) => {
  const SORTED = Array.from({ length: 20 }, (_, i) => i + 1);
  const REVERSED = [...SORTED].reverse();
  await rest.addUser(ANN.id, ANN.email);
  await rest.addUser(BOB.id, BOB.email);
  await rest.db.query('insert into app_worst_case_workshop.arrangements (user_id, cards) values ($1, $2)', [ANN.id, SORTED]);
  await serveAuth(page, rest);
  // A's list and A's first add are answered only when the step says (both requests already sent).
  const held: Record<string, () => void> = {};
  const gates: Record<string, Promise<void>> = {};
  for (const m of ['GET', 'POST']) gates[m] = new Promise((r) => (held[m] = r));
  const once = new Set<string>();
  const posts: string[] = [];
  await page.route('https://auth.hintwise.org/rest/v1/arrangements*', async (route) => {
    const m = route.request().method();
    if (m === 'POST') posts.push(route.request().headers().authorization ?? '');
    if ((m === 'GET' || m === 'POST') && !once.has(m)) {
      once.add(m);
      await gates[m];
    }
    await route.fallback();
  });
  await signInAs(page, ANN);
  // This browser holds the sorted cards (older, already in A's account) and the reversed ones.
  await page.addInitScript(
    (saves) => {
      if (!localStorage.getItem('wcw.saved')) localStorage.setItem('wcw.saved', saves);
    },
    JSON.stringify([
      { cards: REVERSED, saved_at: '2026-12-21T10:00:00.000Z' },
      { cards: SORTED, saved_at: '2026-12-20T10:00:00.000Z' },
    ]),
  );
  await page.goto('/');
  await expect(signin(page).locator('.hw-signin-person')).toContainText(ANN.email);
  await btn(page, "Copy this browser's saved arrangements to my account").click();
  await expect.poll(() => posts.length).toBe(1);
  // Another tab of the same browser: A signs out and B signs in, as supabase-js tells its other tabs.
  const other = await page.context().newPage();
  await serveAuth(other, rest);
  await other.goto(test.info().project.use.baseURL!);
  await other.evaluate((bob) => {
    const channel = new BroadcastChannel('sb-auth-auth-token');
    localStorage.removeItem('sb-auth-auth-token');
    channel.postMessage({ event: 'SIGNED_OUT', session: null });
    localStorage.setItem('sb-auth-auth-token', bob);
    channel.postMessage({ event: 'SIGNED_IN', session: JSON.parse(bob) });
    channel.close();
  }, sessionJson(BOB));
  await expect(signin(page).locator('.hw-signin-person')).toContainText(BOB.email);
  held.POST();
  held.GET();
  // The one wait on the clock in the suite (R5.2-2, D-58): what this whole-browser step checks is that nothing more is
  // sent, which no event marks. 1.5 s is the page's own budget for a call that has lost its person (20 session checks
  // 50 ms apart) with room to spare; each of the three layers that stop such a call is held without the clock by
  // test/m5-shared-client.test.ts, test/account-data.test.ts and test/m5-page.test.ts.
  await page.waitForTimeout(1500);
  expect(posts).toHaveLength(1);
  const bob = await rest.db.query('select cards from app_worst_case_workshop.arrangements where user_id = $1', [BOB.id]);
  expect(bob.rows).toEqual([]);
  const ann = await rest.db.query<{ cards: number[] }>('select cards from app_worst_case_workshop.arrangements where user_id = $1', [ANN.id]);
  expect(ann.rows.map((r) => r.cards)).toEqual([SORTED]);
  await expect(page.locator('.saved-empty')).toBeVisible();
  await expect(page.locator('#saved-status')).toHaveText('');
  await other.close();
});
