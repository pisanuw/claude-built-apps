/**
 * Milestone 3 on the live build (deploy/target.yml's public values), with auth.hintwise.org answered by stubs and the
 * Data API by PGlite holding 0001 (e2e/stubs.ts): the sign-in controls (AC-48), Google's round trip and the emailed
 * link back to the level (AC-51), progress merged into the account and a second device (AC-49), a change of person
 * (AC-50), a save that fails (AC-52), `#/me` (AC-53), `#/admin` (AC-54), and axe on the signed-in screens (AC-30).
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { backend, BOB, reset, serve, type Backend } from './stubs';
import { fakeAnswers, LEVELS, noSidewaysScroll, optimumOf, tapWord, watchErrors } from './helpers';
import { allowedHost } from '../src/core/hosts';

let b: Backend;
test.beforeAll(async () => {
  b = await backend();
});
test.beforeEach(async ({ context }) => {
  await reset(b);
  await serve(context, b);
  await fakeAnswers(context);
});

const touch = (name: string) => name === 'live-phone';
const google = (page: Page) => page.getByRole('button', { name: 'Sign in with Google' });
const signOut = (page: Page) => page.getByRole('button', { name: 'Sign out' });
const rowsOf = (id: string) => b.rest.d.su<{ level_id: string; level_key: string; answer: number[]; updated_at: Date }>('select level_id, level_key, answer, updated_at from app_line_break.progress where user_id = $1 order by level_id', [id]);
const touches = () => b.rest.seen.filter((s) => s.startsWith('POST /rest/v1/rpc/touch_person')).length;
/** The breaks the open level shows: each set line's end marker. */
const shownBreaks = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.play .editor .end')].map((e) => Number(e.dataset.k)));

async function solve(page: Page, id: string, isTouch: boolean) {
  await page.goto(`/#/level/${id}`);
  for (const k of optimumOf(id)) await tapWord(page, k - 1, isTouch);
  await page.getByRole('button', { name: 'Set it' }).click();
  await expect(page.locator('#reveal-title')).toBeVisible();
}

test('AC-48 and AC-51: the sign-in controls at the right of the top bar; Google returns to the level with its breaks', async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto('/#/level/w1-02');
  // At the right of the top bar: round icon buttons with their full names below 640 px.
  const g = await google(page).boundingBox();
  const bar = await page.locator('.top-bar').boundingBox();
  expect(g && bar && g.x + g.width > bar.x + bar.width / 2).toBe(true);
  if (touch(info.project.name)) expect([Math.round(g?.width ?? 0), Math.round(g?.height ?? 0)]).toEqual([40, 40]);
  else expect(g?.width).toBeGreaterThan(120);
  await expect(page.getByRole('button', { name: 'Email code' })).toBeVisible();
  await tapWord(page, 2, touch(info.project.name));
  await tapWord(page, 6, touch(info.project.name));
  expect(await shownBreaks(page)).toEqual([3, 7]);
  await google(page).click();
  await expect(signOut(page)).toBeVisible();
  expect(new URL(page.url()).hash).toBe('#/level/w1-02');
  expect(await shownBreaks(page)).toEqual([3, 7]);
  expect(b.auth).toContain('GET /auth/v1/authorize');
  expect(b.auth).toContain('POST /auth/v1/token');
  await expect.poll(touches).toBe(1);
  expect(await page.evaluate(() => localStorage.getItem('line-break:progress'))).toBeNull();
  // A reload with the session: touch_person once more (once per page load), the breaks still there.
  await page.reload();
  await expect(signOut(page)).toBeVisible();
  await expect.poll(touches).toBe(2);
  expect(await shownBreaks(page)).toEqual([3, 7]);
  errors.expectNone();
});

test('AC-33 on the live build: signed in, every route and a solve ask only the allowed hosts', async ({ page, baseURL }, info) => {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.goto('/#/');
  await google(page).click();
  await expect(signOut(page)).toBeVisible();
  for (const hash of ['#/', '#/about', '#/me', '#/admin', '#/nowhere', '#/level/w2-01']) await page.goto(`/${hash}`);
  await solve(page, 'w1-01', touch(info.project.name));
  await expect.poll(async () => (await rowsOf(b.who.id)).length).toBe(1);
  const origin = new URL(baseURL ?? '').origin;
  const others = requests.filter((u) => !u.startsWith('data:') && new URL(u).origin !== origin && !allowedHost(u));
  expect(others).toEqual([]);
  expect(requests.some((u) => u.startsWith('https://auth.hintwise.org/rest/v1/'))).toBe(true);
});

test('AC-51: the emailed link opens a new page on the level, and "Finish signing in" keeps its breaks', async ({ page, context }, info) => {
  await page.goto('/#/level/w1-03');
  await tapWord(page, 3, touch(info.project.name));
  await page.getByRole('button', { name: 'Email code' }).click();
  await expect(page.getByLabel('Email for a sign-in code')).toBeVisible();
  const link = await context.newPage();
  await link.goto('/?token_hash=abc123&type=email');
  expect(new URL(link.url()).hash).toBe('#/level/w1-03');
  expect(await shownBreaks(link)).toEqual([4]);
  await link.getByRole('button', { name: 'Finish signing in' }).click();
  await expect(signOut(link)).toBeVisible();
  expect(b.auth).toContain('POST /auth/v1/verify');
  expect(new URL(link.url()).search).toBe('');
  expect(await shownBreaks(link)).toEqual([4]);
});

test('AC-49 and AC-50: signed-out progress goes to the account; a second device shows it; a sign-out and another person see none of it', async ({ page, browser }, info) => {
  await solve(page, 'w1-01', touch(info.project.name));
  await page.goto('/#/');
  await google(page).click();
  await expect(signOut(page)).toBeVisible();
  await expect.poll(async () => (await rowsOf(b.who.id)).map((r) => r.level_id)).toEqual(['w1-01']);
  const [row] = await rowsOf(b.who.id);
  expect(row.level_key).toBe(LEVELS[0].key);
  expect(row.answer).toEqual(optimumOf('w1-01'));
  expect(Date.now() - new Date(row.updated_at).getTime()).toBeLessThan(60_000);
  await expect(page.locator('a[href="#/level/w1-01"] .mark')).toContainText('Optimal');

  // A second device, the same account.
  const other = await browser.newContext({ ...info.project.use });
  await serve(other, b);
  await fakeAnswers(other);
  const p2 = await other.newPage();
  await p2.goto('/#/');
  await expect(p2.locator('a[href="#/level/w1-01"] .unplayed')).toHaveText('Not set yet');
  await google(p2).click();
  await expect(signOut(p2)).toBeVisible();
  await expect(p2.locator('a[href="#/level/w1-01"] .mark')).toContainText('Optimal');

  // The second device signs out: nothing of Ann's stays, on the page or in storage.
  await signOut(p2).click();
  await expect(google(p2)).toBeVisible();
  await expect(p2.locator('a[href="#/level/w1-01"] .unplayed')).toHaveText('Not set yet');
  expect(await p2.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('line-break:progress')))).toEqual([]);
  // Bob signs in there: Ann's progress reaches neither his page nor his account.
  b.who = BOB;
  await google(p2).click();
  await expect(signOut(p2)).toBeVisible();
  await expect(p2.locator('a[href="#/level/w1-01"] .unplayed')).toHaveText('Not set yet');
  expect(await rowsOf(BOB.id)).toEqual([]);
  await other.close();
});

test('AC-52: a save that fails says so with "Try again", and the next write saves it', async ({ page }, info) => {
  await page.goto('/#/');
  await google(page).click();
  await expect(signOut(page)).toBeVisible();
  b.rest.failing = /^POST \/rest\/v1\/progress$/;
  await solve(page, 'w1-04', touch(info.project.name));
  const note = page.locator('.sync-note');
  await expect(note).toContainText('Not saved to your account yet.');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('line-break:pending') ?? 'null'))).toEqual({ userId: b.who.id, levels: ['w1-04'] });
  b.rest.failing = null;
  await note.getByRole('button', { name: 'Try again' }).click();
  await expect.poll(async () => (await rowsOf(b.who.id)).map((r) => r.level_id)).toEqual(['w1-04']);
  await expect(note).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('line-break:pending'))).toBeNull();
});

test('AC-53: #/me signed in: the solved levels, "Download my data" and "Delete my data"', async ({ page }, info) => {
  await page.goto('/#/');
  await google(page).click();
  await expect(signOut(page)).toBeVisible();
  await solve(page, 'w1-01', touch(info.project.name));
  await expect.poll(async () => (await rowsOf(b.who.id)).length).toBe(1);
  await page.goto('/#/me');
  await expect(page.locator('.solved-list li')).toHaveCount(1);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download my data' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('line-break-my-data.json');
  const data = JSON.parse(await (await file.createReadStream()).toArray().then((c) => Buffer.concat(c).toString('utf8')));
  expect(data).toMatchObject({ ok: true, format: 'line-break-export-1', progress: [{ level_id: 'w1-01' }], rule: null, classes: [] });
  expect(data.person.first_seen).toBeTruthy();
  await page.getByRole('button', { name: 'Delete my data' }).click();
  await expect(page.locator('.confirm')).toContainText('Your sign-in record');
  await page.getByRole('button', { name: 'Yes, delete my data' }).click();
  await expect(page.locator('.me-message')).toHaveText('Deleted from your account: 1 level of progress, no saved rule and no classes. This browser’s copy is cleared too.');
  expect(await rowsOf(b.who.id)).toEqual([]);
  await expect(page.locator('.solved')).toContainText('Nothing solved yet.');
  // The sign-in record stays (it goes with the account).
  expect(await b.rest.d.su('select 1 from app_line_break.people where user_id = $1', [b.who.id])).toHaveLength(1);
});

test('AC-54: #/admin for an admin; "That page is not here" for anyone else', async ({ page }) => {
  await b.rest.d.makeAdmin(b.who.id);
  await page.goto('/#/admin');
  await expect(page.locator('h1')).toHaveText('That page is not here');
  await google(page).click();
  await expect(signOut(page)).toBeVisible();
  await expect(page.locator('h1')).toHaveText('Admin');
  await expect(page.locator('.admin-table').first()).toContainText('ann@example.com');
  await expect(page.locator('main')).toContainText('Answers in all: 0');
  await signOut(page).click();
  await expect(page.locator('h1')).toHaveText('That page is not here');
  b.who = BOB;
  await google(page).click();
  await expect(signOut(page)).toBeVisible();
  await page.goto('/#/admin');
  await expect(page.locator('h1')).toHaveText('That page is not here');
});

for (const theme of ['light', 'dark'] as const) {
  test(`AC-30 for milestone 3, ${theme}: the signed-in screens have no sideways scroll and no serious or critical axe violation`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem('hw-theme', t), theme);
    await b.rest.d.makeAdmin(b.who.id);
    await page.goto('/#/');
    await google(page).click();
    await expect(signOut(page)).toBeVisible();
    for (const hash of ['#/', '#/me', '#/admin', '#/level/w1-01']) {
      await page.goto(`/${hash}`);
      await expect(signOut(page)).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      if (hash === '#/admin') await expect(page.locator('h1')).toHaveText('Admin');
      expect([hash, await noSidewaysScroll(page)]).toEqual([hash, true]);
      const result = await new AxeBuilder({ page }).analyze();
      const bad = result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
      expect([hash, bad]).toEqual([hash, []]);
    }
    // The signed-in panel, open.
    await page.locator('.hw-signin-person').click();
    const result = await new AxeBuilder({ page }).analyze();
    expect(result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
  });
}
