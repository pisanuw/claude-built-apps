import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type BrowserContext, type Page, type Route } from '@playwright/test';
import { PgRest, SCHEMA } from '../test/pglite-rest';
import { STATES } from '../src/ui/states';
import { axe, brokenWords, serious, sideways, smallControls, wideCanvases } from './a11y';
import { authRoundTrip, BOB, CORS, signIn, USER } from './stubs';
import { MONOREPO, NOT_IN_MIRROR } from './monorepo';
import { inViewport, pickSample } from './start-from';

/**
 * Milestone 6 on the build with the production values, sign-in stubbed and the Data API answered by
 * test/pglite-rest.ts (migration 0001 in PGlite): the screens behind sign-in and the shared page with data. AC-69's
 * axe and AC-71's phone checks on them; AC-72's words for every account action's loading and failure, each failure
 * made by a fake that answers 500, and the list or model unchanged; AC-74's hosts over the whole walkthrough;
 * R5b.1-2's print; M5a-O4's sign-in words in view; and AC-79's four screenshots in docs/.
 */
const HERE = path.dirname(fileURLToPath(import.meta.url));
const DOCS = path.join(HERE, '..', 'docs');
let rest: PgRest;

/** Requests that answer 500 (AC-72's failures), and requests held until released (its loading words). */
const fail = new Set<string>();
const held = new Map<string, Promise<void>>();
const key = (method: string, pathname: string) => `${method} ${pathname.replace('/rest/v1/', '')}`;
function hold(k: string): () => void {
  let go: () => void = () => undefined;
  held.set(k, new Promise<void>((r) => (go = r)));
  return () => {
    held.delete(k);
    go();
  };
}

test.beforeAll(async () => {
  rest = await PgRest.start();
});

test.beforeEach(async () => {
  fail.clear();
  held.clear();
  await rest.db.exec(`delete from ${SCHEMA}.models; delete from ${SCHEMA}.visits; delete from ${SCHEMA}.share_blocks; delete from platform.admins; delete from platform.profiles;`);
});

/** Every request the page makes, by host (AC-74). */
const hosts = new Set<string>();

async function serve(target: Page | BrowserContext, who: typeof USER = USER): Promise<void> {
  (target as Page).on('request', (r) => void hosts.add(new URL(r.url()).host));
  await target.route('https://challenges.cloudflare.com/**', (r) => r.fulfill({ status: 200, body: '', contentType: 'text/javascript' }));
  await target.route('https://auth.hintwise.org/**', async (route: Route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (u.pathname.startsWith('/rest/v1/')) {
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      const k = key(req.method(), u.pathname);
      const wait = held.get(k);
      if (wait) await wait;
      if (fail.has(k)) return route.fulfill({ status: 500, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify({ code: 'XX000', message: 'boom' }) });
      const r = await rest.handle({ method: req.method(), url: req.url(), headers: await req.allHeaders(), body: req.postData() });
      return route.fulfill({ status: r.status, headers: { ...CORS, ...r.headers }, body: r.body });
    }
    if (await authRoundTrip(route, who)) return;
    return route.fulfill({ status: 200, json: null, headers: CORS });
  });
}

const ARCH = 'layer 0\n1....1\n1....1\nlayer 1\n1....1\n1....1\nlayer 2\n111111\n111111\n';
const TOWER = 'layer 0\n111\n111\nlayer 1\n1.1\n111\nlayer 2\n111\n111\n';

async function model(who: string, name: string, voxels = ARCH): Promise<string> {
  await rest.addUser(who, who === USER.id ? USER.email : BOB.email);
  const r = await rest.db.query<{ id: string }>(`insert into ${SCHEMA}.models (user_id, name, source_kind, voxels) values ($1, $2, 'drawn', $3) returning id`, [who, name, voxels]);
  return r.rows[0].id;
}
async function share(who: string, id: string): Promise<string> {
  const code = (await rest.db.query<{ c: string }>(`select encode(extensions.gen_random_bytes(8), 'hex') as c`)).rows[0].c;
  await rest.db.query(`insert into ${SCHEMA}.shares (code, model_id, user_id) values ($1, $2, $3)`, [code, id, who]);
  return code;
}
const names = async (page: Page) => page.locator('.model-row .model-name').allTextContents();
const row = (page: Page, name: string) => page.locator('.model-row', { has: page.locator('.model-name', { hasText: name }) });

/** The signed-in screens with data, for axe and the phone checks. */
async function screens(): Promise<{ name: string; url: string; who: typeof USER; ready: (p: Page) => Promise<void> }[]> {
  const a = await model(USER.id, 'Castle');
  await model(USER.id, 'A very long model name that wraps on a phone screen');
  const code = await share(USER.id, a);
  await rest.db.query(`insert into platform.profiles (id, email, display_name) values ($1, $2, 'Ann Example')`, [USER.id, USER.email]);
  await rest.addUser(BOB.id, BOB.email);
  await rest.db.query('insert into platform.admins (user_id) values ($1)', [BOB.id]);
  await rest.db.query(`insert into ${SCHEMA}.visits (user_id) values ($1), ($2)`, [USER.id, BOB.id]);
  return [
    { name: 'the workspace, signed in, with Save', url: '/#/sample/arch', who: USER, ready: async (p) => void (await expect(p.locator('#save')).toBeVisible()) },
    { name: 'My models with a shared row', url: '/#/models', who: USER, ready: async (p) => void (await expect(p.locator('.model-row')).toHaveCount(2)) },
    { name: 'Admin with people and shares', url: '/#/admin', who: BOB, ready: async (p) => void (await expect(p.locator('.admin-share')).toHaveCount(1)) },
    { name: 'a shared model', url: `/#/s/${code}`, who: BOB, ready: async (p) => void (await expect(p.locator('#shared .step-count')).toBeVisible()) },
  ];
}

for (const t of ['light', 'dark'] as const) {
  for (const width of [375, 1280]) {
    test(`AC-69: axe finds no serious or critical issue on the signed-in screens and the shared page, ${t} theme, ${width} px`, async ({ browser, baseURL }) => {
      const found: string[] = [];
      for (const s of await screens()) {
        const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 600 ? 812 : 800 }, colorScheme: t });
        await serve(ctx, s.who);
        const page = await ctx.newPage();
        await signIn(page, s.who);
        await page.addInitScript((v) => localStorage.setItem('hw-theme', v), t);
        await page.goto(s.url);
        await s.ready(page);
        for (const v of serious(await axe(page))) found.push(`${s.name}: ${v.id} ${v.nodes.join(' | ')}`);
        await ctx.close();
      }
      expect(found).toEqual([]);
    });
  }
}

/**
 * R6.1-1: the sign-in panel's email-code step, opened with a wrong code so its
 * hint, its error line and its two text buttons all show, in both themes.
 * The light panel keeps the template's colours (the nearest case); the dark
 * one takes the page's (styles.css, the --signin-* tokens).
 */
/**
 * Opens the code step and sends a wrong code. D-105 and D-110: in two full runs a first try showed no answer within
 * 5 s, and the cause was not found (the Reviewer saw 96 first tries of 96 answered). So the step tries again, but
 * counts the passes of its try (a lost click sends nothing, so the requests alone would not show it) and the
 * requests, reports any second pass in the test report, and fails after two passes. `swallow` drops the first click
 * on "Sign in", as a lost first try would, to show that the report says so.
 */
async function wrongCode(browser: Browser, baseURL: string | undefined, t: 'light' | 'dark', swallow = false) {
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 }, colorScheme: t });
  let tries = 0;
  let passes = 0;
  await serve(ctx);
  await ctx.route('https://auth.hintwise.org/functions/v1/sign-in-link', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const body = JSON.parse(route.request().postData() ?? '{}') as { action?: string };
    if (body.action === 'verify') tries += 1;
    return route.fulfill({ status: 200, headers: CORS, json: body.action === 'verify' ? { status: 'wrong', left: 4 } : { status: 'sent', withCode: true } });
  });
  const page = await ctx.newPage();
  await page.addInitScript((v) => localStorage.setItem('hw-theme', v), t);
  await page.goto('/');
  await page.locator('#signin').getByRole('button', { name: 'Email code', exact: true }).click();
  // R6.2-1: the email box's placeholder, its only visible hint, takes the hint's colour (light: the template's).
  const placeholder = await page.getByRole('textbox', { name: 'Email for a sign-in code' }).evaluate((i) => getComputedStyle(i, '::placeholder').color);
  expect(placeholder).toBe(t === 'light' ? 'rgb(68, 71, 70)' : 'rgb(168, 174, 185)');
  await page.getByRole('textbox', { name: 'Email for a sign-in code' }).fill('ann@example.com');
  await page.getByRole('textbox', { name: 'Email for a sign-in code' }).press('Enter');
  const code = page.getByRole('textbox', { name: 'Sign-in code' });
  await expect(page.locator('#signin [role="status"]').first()).toContainText('We sent a 6-digit code');
  if (swallow) {
    await page.evaluate(() => {
      let first = true;
      const drop = (e: Event) => {
        const b = (e.target as Element).closest('button');
        if (first && b?.textContent === 'Sign in') {
          first = false;
          e.stopImmediatePropagation();
          e.preventDefault();
        }
      };
      document.addEventListener('click', drop, true);
    });
  }
  await expect(async () => {
    passes += 1;
    await code.fill('123456');
    await page.locator('#signin').getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.locator('.hw-signin-error')).toHaveText(/That code is wrong/, { timeout: 5000 });
  }).toPass({ timeout: 20000 });
  if (passes > 1) {
    const words = `the code step needed ${passes} passes and sent ${tries} ${tries === 1 ? 'code' : 'codes'} before the panel answered (D-105)`;
    test.info().annotations.push({ type: 'retry', description: words });
    console.warn(`R6.1-1 step, ${t}${swallow ? ', the R6.2-2 check that swallows a click on purpose' : ''}: ${words}`);
  }
  expect(passes, 'more than two passes: a first try is being lost').toBeLessThanOrEqual(2);
  return { ctx, page, passes, tries };
}

/**
 * R6.1-1: the sign-in panel's email-code step, opened with a wrong code so its
 * hint, its error line and its two text buttons all show, in both themes.
 * The light panel keeps the template's colours (the nearest case); the dark
 * one takes the page's (styles.css, the --signin-* tokens).
 */
for (const t of ['light', 'dark'] as const) {
  test(`R6.1-1 (AC-69): axe finds no serious or critical issue on the sign-in panel's code step after a wrong code, ${t} theme`, async ({ browser, baseURL }) => {
    const { ctx, page } = await wrongCode(browser, baseURL, t);
    await expect(page.locator('.hw-signin-hint')).toBeVisible();
    await expect(page.locator('.hw-signin-text')).toHaveCount(2);
    const found = serious(await axe(page)).map((v) => `${v.id} ${v.nodes.join(' | ')}`);
    expect(found).toEqual([]);
    const colours = await page.evaluate(() => {
      const c = (sel: string) => getComputedStyle(document.querySelector(sel)!).color;
      return { hint: c('.hw-signin-hint'), error: c('.hw-signin-error'), text: c('.hw-signin-text') };
    });
    if (t === 'light') expect(colours).toEqual({ hint: 'rgb(68, 71, 70)', error: 'rgb(179, 38, 30)', text: 'rgb(11, 87, 208)' });
    else expect(colours).toEqual({ hint: 'rgb(168, 174, 185)', error: 'rgb(255, 155, 145)', text: 'rgb(141, 180, 255)' });
    await ctx.close();
  });
}

test('R6.2-2: a first try lost before anything is sent (its click swallowed) is reported as a retry, with one code sent', async ({ browser, baseURL }) => {
  const { ctx, passes, tries } = await wrongCode(browser, baseURL, 'light', true);
  expect([passes, tries]).toEqual([2, 1]);
  expect(test.info().annotations).toContainEqual({ type: 'retry', description: 'the code step needed 2 passes and sent 1 code before the panel answered (D-105)' });
  await ctx.close();
});

test('R6.1-2 in Chromium: typing in the middle of a full name adds nothing and keeps the caret; a paste keeps its start; an IME commit is cut once at its end', async ({ page }) => {
  await serve(page);
  await signIn(page, USER);
  await page.goto('/#/sample/arch');
  await page.locator('#save').click();
  const box = page.locator('#save-name');
  const full = `Castle${'x'.repeat(54)}`;
  await box.fill(full);
  await box.evaluate((i: HTMLInputElement) => i.setSelectionRange(6, 6));
  await page.keyboard.type('X');
  await expect(box).toHaveValue(full);
  expect(await box.evaluate((i: HTMLInputElement) => i.selectionStart)).toBe(6);
  // A paste in the middle (the keyboard's insertText, as a paste arrives) keeps its start and the rest of the name.
  await box.fill('a'.repeat(50));
  await box.evaluate((i: HTMLInputElement) => i.setSelectionRange(10, 10));
  await page.keyboard.insertText('b'.repeat(30));
  await expect(box).toHaveValue(`${'a'.repeat(10)}${'b'.repeat(10)}${'a'.repeat(40)}`);
  // 60 astral characters go in whole.
  await box.fill('');
  await page.keyboard.insertText('\u{1F9F1}'.repeat(60));
  await expect(box).toHaveValue('\u{1F9F1}'.repeat(60));
  // An IME at 59 characters (Chromium's own composition): nothing is cut while it runs; of "漢字" the first is kept.
  await box.fill('e'.repeat(59));
  await box.evaluate((i: HTMLInputElement) => i.setSelectionRange(59, 59));
  const cdp = await page.context().newCDPSession(page);
  for (const text of ['か', 'かん']) {
    await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
    await expect(box).toHaveValue(`${'e'.repeat(59)}${text}`);
  }
  await cdp.send('Input.insertText', { text: '漢字' });
  await expect(box).toHaveValue(`${'e'.repeat(59)}漢`);
});

test('R6.F-1 and R6.F-2 in Chromium: Ctrl+Z after a paste the box cuts gives back the name before it; a paste with line breaks keeps its spaces and reaches 60', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await serve(page);
  await signIn(page, USER);
  await page.goto('/#/sample/arch');
  await page.locator('#save').click();
  const box = page.locator('#save-name');
  const paste = async (text: string) => {
    await page.evaluate((v) => navigator.clipboard.writeText(v), text);
    await page.keyboard.press('ControlOrMeta+V');
  };
  // The finding's first row: "Old name", select all, Backspace, "Tower ", a paste of 80 "z", Ctrl+Z.
  await box.fill('');
  await box.focus();
  await page.keyboard.type('Old name');
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('Tower ');
  await paste('z'.repeat(80));
  await expect(box).toHaveValue(`Tower ${'z'.repeat(54)}`);
  await page.keyboard.press('ControlOrMeta+Z');
  await expect(box).toHaveValue('Tower ');
  // The nearest case: a paste that fits is undone the same way.
  await paste('of Light');
  await expect(box).toHaveValue('Tower of Light');
  await page.keyboard.press('ControlOrMeta+Z');
  await expect(box).toHaveValue('Tower ');
  // R6.F-2: 50 letters, then two lines pasted: the breaks are spaces, and the name reaches 60.
  await box.fill('a'.repeat(50));
  await box.press('End');
  await paste('Tower\nof\r\nLight end');
  await expect(box).toHaveValue(`${'a'.repeat(50)}Tower of L`);
  // Where it fits, the browser's own spaces.
  await box.fill('a'.repeat(40));
  await box.press('End');
  await paste('Tower\nof\r\nLight end');
  await expect(box).toHaveValue(`${'a'.repeat(40)}Tower of Light end`);
});

test.describe('AC-71 at 375 x 812, signed in and on the shared page', () => {
  test('no sideways scroll, controls of 44 x 44 px, canvases within the width, no word broken a letter a line', async ({ browser, baseURL }) => {
    const found: string[] = [];
    for (const s of await screens()) {
      const ctx = await browser.newContext({ baseURL, viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
      await serve(ctx, s.who);
      const page = await ctx.newPage();
      await signIn(page, s.who);
      await page.goto(s.url);
      await s.ready(page);
      const side = await sideways(page);
      if (side !== 0) found.push(`${s.name}: ${side} px sideways`);
      for (const c of [...(await smallControls(page)), ...(await wideCanvases(page)), ...(await brokenWords(page))]) found.push(`${s.name}: ${c}`);
      // The shared page's list of steps shows its last item whole when scrolled to its end (m5b's Live note 2).
      const list = page.locator('#shared .step-list');
      if (await list.isVisible()) {
        await list.evaluate((e) => (e.scrollTop = e.scrollHeight));
        const [box, last] = await Promise.all([list.boundingBox(), list.locator('li').last().boundingBox()]);
        if (last!.y + last!.height > box!.y + box!.height + 0.5) found.push(`${s.name}: the last step is cut at the list's edge`);
      }
      await ctx.close();
    }
    expect(found).toEqual([]);
  });
});

test.describe("AC-72: every account action's words are the table's, and a failure leaves the list or the model as it was", () => {
  test('My models: loading, empty, error and "Try again"; Rename, Delete, Share and Stop sharing: "Working..." then each failure', async ({ page }) => {
    await serve(page);
    await signIn(page);
    await page.goto('/');
    // Empty, then loading (held) and error.
    await page.locator('#my-models-link').click();
    await expect(page.locator('#models-status')).toHaveText(STATES.models.empty);
    await model(USER.id, 'Castle');
    const castle = await model(USER.id, 'Shed');
    await share(USER.id, castle);
    await page.goto('/');
    let release = hold('GET models');
    await page.locator('#my-models-link').click();
    await expect(page.locator('#models-status')).toHaveText(STATES.models.loading);
    release();
    await expect(page.locator('.model-row')).toHaveCount(2);
    await page.goto('/');
    fail.add('GET models');
    await page.locator('#my-models-link').click();
    await expect(page.locator('#models-status')).toHaveText(STATES.models.error);
    fail.delete('GET models');
    await page.getByRole('button', { name: 'Try again', exact: true }).click();
    await expect(page.locator('.model-row')).toHaveCount(2);
    const before = await names(page);
    const say = (n: string) => row(page, n).locator('.row-status');
    // Rename.
    fail.add('PATCH models');
    await row(page, 'Castle').getByRole('button', { name: 'Rename Castle', exact: true }).click();
    await row(page, 'Castle').locator('.rename-field').fill('Keep');
    release = hold('PATCH models');
    await row(page, 'Castle').getByRole('button', { name: 'Save the name', exact: true }).click();
    await expect(say('Castle')).toHaveText(STATES.modelAction.loading);
    release();
    await expect(say('Castle')).toHaveText(STATES.modelAction.rename);
    expect(await names(page)).toEqual(before);
    // Delete.
    fail.add('DELETE models');
    await row(page, 'Castle').getByRole('button', { name: 'Delete Castle', exact: true }).click();
    await row(page, 'Castle').getByRole('button', { name: 'Yes, delete', exact: true }).click();
    await expect(say('Castle')).toHaveText(STATES.modelAction.delete);
    expect(await names(page)).toEqual(before);
    // Share and Stop sharing.
    fail.add('POST rpc/share_model');
    await row(page, 'Castle').getByRole('button', { name: 'Share Castle', exact: true }).click();
    await expect(say('Castle')).toHaveText(STATES.modelAction.share);
    fail.add('POST rpc/unshare_model');
    await row(page, 'Shed').getByRole('button', { name: 'Stop sharing Shed', exact: true }).click();
    await expect(say('Shed')).toHaveText(STATES.modelAction.unshare);
    expect(await names(page)).toEqual(before);
    expect((await rest.db.query(`select 1 from ${SCHEMA}.shares`)).rows).toHaveLength(1);
    expect((await rest.db.query(`select name from ${SCHEMA}.models order by name`)).rows.map((r) => (r as { name: string }).name)).toEqual(['Castle', 'Shed']);
  });

  test('Export and Delete all my data: loading and failure, nothing removed; sharing switched off', async ({ page }) => {
    await serve(page);
    await signIn(page);
    await model(USER.id, 'Castle');
    await page.goto('/#/models');
    await expect(page.locator('.model-row')).toHaveCount(1);
    let release = hold('GET models');
    fail.add('GET models');
    await page.getByRole('button', { name: 'Export my data', exact: true }).click();
    await expect(page.locator('.your-data [role="status"]')).toHaveText(STATES.exportData.loading);
    release();
    await expect(page.locator('.your-data [role="status"]')).toHaveText(STATES.exportData.error);
    fail.delete('GET models');
    fail.add('POST rpc/delete_my_data');
    release = hold('POST rpc/delete_my_data');
    await page.getByRole('button', { name: 'Delete all my data', exact: true }).click();
    await page.getByRole('button', { name: 'Yes, delete all my data', exact: true }).click();
    await expect(page.locator('.your-data [role="status"]')).toHaveText(STATES.deleteAll.loading);
    release();
    await expect(page.locator('.your-data [role="status"]')).toHaveText(STATES.deleteAll.error);
    expect(await names(page)).toEqual(['Castle']);
    expect((await rest.db.query(`select 1 from ${SCHEMA}.models`)).rows).toHaveLength(1);
    // Sharing switched off: the database's own refusal, words from the table.
    await rest.db.query(`insert into ${SCHEMA}.share_blocks (user_id) values ($1)`, [USER.id]);
    await row(page, 'Castle').getByRole('button', { name: 'Share Castle', exact: true }).click();
    await expect(row(page, 'Castle').locator('.row-status')).toHaveText(STATES.sharing.blocked);
  });

  test('Save and Save as new: "Saving..." then the failure, and the model unchanged', async ({ page }) => {
    await serve(page);
    await signIn(page);
    await model(USER.id, 'Castle', TOWER);
    await page.goto('/#/models');
    await row(page, 'Castle').getByRole('button', { name: 'Open Castle', exact: true }).click();
    await expect(page.locator('#results-status')).toHaveText(/^Castle: opened/);
    const text = await page.locator('#layer-text').inputValue();
    fail.add('PATCH models');
    const release = hold('PATCH models');
    await page.locator('#save').click();
    await expect(page.locator('#save-status')).toHaveText(STATES.save.loading);
    release();
    await expect(page.locator('#save-status')).toHaveText(STATES.save.error);
    fail.add('POST models');
    await page.locator('#save-as-new').click();
    await page.locator('#save-name').fill('Copy');
    await page.locator('#save-confirm').click();
    await expect(page.locator('#save-status')).toHaveText(STATES.save.error);
    expect(await page.locator('#layer-text').inputValue()).toBe(text);
    expect((await rest.db.query(`select name from ${SCHEMA}.models`)).rows).toHaveLength(1);
  });

  test("Admin: loading, error, a non-admin, and the admin's Stop sharing and Allow sharing again failing", async ({ browser, baseURL }) => {
    const id = await model(USER.id, 'Castle');
    await share(USER.id, id);
    await rest.addUser(BOB.id, BOB.email);
    await rest.db.query('insert into platform.admins (user_id) values ($1)', [BOB.id]);
    const ctx = await browser.newContext({ baseURL });
    await serve(ctx, BOB);
    const page = await ctx.newPage();
    await signIn(page, BOB);
    let release = hold('POST rpc/admin_users');
    await page.goto('/#/admin');
    await expect(page.locator('#admin-status')).toHaveText(STATES.admin.loading);
    release();
    await expect(page.locator('.admin-share')).toHaveCount(1);
    await page.goto('/');
    fail.add('POST rpc/admin_users');
    await page.goto('/#/admin');
    await expect(page.locator('#admin-status')).toHaveText(STATES.admin.error);
    fail.delete('POST rpc/admin_users');
    await page.locator('#admin').getByRole('button', { name: 'Try again', exact: true }).click();
    await expect(page.locator('.admin-share')).toHaveCount(1);
    fail.add('POST rpc/admin_block_share');
    release = hold('POST rpc/admin_block_share');
    await page.locator('.admin-share').getByRole('button', { name: /^Stop sharing: / }).click();
    await page.getByRole('button', { name: 'Yes, stop sharing', exact: true }).click();
    await expect(page.locator('#admin-action-status')).toHaveText(STATES.admin.actionLoading);
    release();
    await expect(page.locator('#admin-action-status')).toHaveText(STATES.admin.actionError);
    await expect(page.locator('.admin-share')).toHaveCount(1);
    // Ann blocked (as the database has it after a Stop sharing that went through), then Allow sharing again fails.
    await rest.db.query(`insert into ${SCHEMA}.share_blocks (user_id) values ($1)`, [USER.id]);
    await page.goto('/');
    await page.goto('/#/admin');
    fail.add('POST rpc/admin_unblock');
    await page.getByRole('button', { name: `Allow sharing again for ${USER.email}`, exact: true }).click();
    await expect(page.locator('#admin-action-status')).toHaveText(STATES.admin.actionError);
    expect((await rest.db.query(`select 1 from ${SCHEMA}.share_blocks`)).rows).toHaveLength(1);
    // "Nobody has signed in yet." when the list is empty.
    await page.route('https://auth.hintwise.org/rest/v1/rpc/admin_users', (r) => (r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: CORS }) : r.fulfill({ status: 200, headers: CORS, json: [] })));
    await page.goto('/');
    await page.goto('/#/admin');
    await expect(page.locator('#admin')).toContainText(STATES.admin.empty);
    await ctx.close();
    // A signed-in person who is not an admin.
    const other = await browser.newContext({ baseURL });
    await serve(other);
    const o = await other.newPage();
    await signIn(o);
    await o.goto('/#/admin');
    await expect(o.locator('#admin-status')).toHaveText(STATES.admin.notAdmin);
    await other.close();
  });

  test('the shared page: loading, not found, error and "Try again", unreadable', async ({ page }) => {
    await serve(page);
    const id = await model(USER.id, 'Castle');
    const code = await share(USER.id, id);
    const release = hold('POST rpc/shared_model');
    await page.goto(`/#/s/${code}`);
    await expect(page.locator('#shared')).toContainText(STATES.shared.loading);
    release();
    await expect(page.locator('#shared h2')).toHaveText('Castle');
    await page.goto('/#/s/0000000000000000');
    await expect(page.locator('#shared')).toContainText(STATES.shared.empty);
    fail.add('POST rpc/shared_model');
    await page.goto(`/#/s/${code}`);
    await expect(page.locator('#shared')).toContainText(STATES.shared.error);
    fail.delete('POST rpc/shared_model');
    await page.locator('#shared').getByRole('button', { name: 'Try again', exact: true }).click();
    await expect(page.locator('#shared h2')).toHaveText('Castle');
    await rest.db.query(`update ${SCHEMA}.models set voxels = 'layer 0\n1z\n' where id = $1`, [id]).catch(() => undefined);
    await page.route('https://auth.hintwise.org/rest/v1/rpc/shared_model', (r) => (r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: CORS }) : r.fulfill({ status: 200, headers: CORS, json: [{ name: 'Bad', voxels: 'not layer text', bricks: '', metrics: {}, settings: {}, created_at: '' }] })));
    await page.goto('/');
    await page.goto(`/#/s/${code}`);
    await expect(page.locator('#shared')).toContainText(STATES.shared.unreadable);
  });
});

test('R5b.1-2: printing a shared page opened over the workspace\'s open Steps tab prints only the shared model\'s steps', async ({ page }) => {
  await serve(page);
  const id = await model(USER.id, 'Tower', TOWER);
  const code = await share(USER.id, id);
  await page.goto('/#/sample/arch');
  await page.getByRole('tab', { name: 'Steps', exact: true }).click();
  await expect(page.locator('.step-count')).toBeVisible();
  // A link pasted into the address bar: a hash change, no reload.
  await page.evaluate((c) => (location.hash = `#/s/${c}`), code);
  await expect(page.locator('#shared h2')).toHaveText('Tower');
  await page.emulateMedia({ media: 'print' });
  expect(await page.locator('.workspace').evaluate((e) => getComputedStyle(e).display)).toBe('none');
  expect(await page.locator('.workspace .print-step').evaluateAll((l) => l.filter((e) => (e as HTMLElement).offsetParent !== null).length)).toBe(0);
  expect(await page.locator('#shared .print-step').evaluateAll((l) => l.filter((e) => (e as HTMLElement).offsetParent !== null).length)).toBeGreaterThan(0);
  // The nearest case: the workspace itself, shown with its Steps tab open, still prints its steps (AC-41).
  await page.emulateMedia({ media: 'screen' });
  await page.goto('/');
  await page.goto('/#/sample/arch');
  await page.getByRole('tab', { name: 'Steps', exact: true }).click();
  await page.emulateMedia({ media: 'print' });
  expect(await page.locator('.workspace .print-step').evaluateAll((l) => l.filter((e) => (e as HTMLElement).offsetParent !== null).length)).toBeGreaterThan(0);
});

test('M5a-O4: at 1280 x 800, after Save signed out, the email form has the focus and "Sign in to save this model." with its two buttons is in view too', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/#/sample/arch');
  await page.locator('#save').click();
  await expect(page.locator('#signin input[type="email"]')).toBeFocused();
  for (const sel of ['#save-status', '.save-signin .hw-signin-google, .save-signin button >> nth=0', '.save-signin button >> nth=1']) {
    const box = await page.locator(sel).first().boundingBox();
    expect(box, sel).not.toBeNull();
    expect(box!.y, sel).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height, sel).toBeLessThanOrEqual(800);
  }
  await expect(page.locator('#save-status')).toHaveText(STATES.save.signIn);
});

test('AC-68 (the shared page): no layout shift while its script and its model arrive after the first paint, with the footer', async ({ browser, baseURL }) => {
  test.skip(!MONOREPO, NOT_IN_MIRROR);
  const { footerHtml } = (await import(new URL('../../scripts/site-footer.mjs', import.meta.url).href)) as { footerHtml: (app: string) => string };
  const id = await model(USER.id, 'Castle', TOWER);
  const code = await share(USER.id, id);
  for (const width of [375, 1280]) {
    const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 600 ? 812 : 800 } });
    await serve(ctx);
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      const w = window as unknown as { __cls: number };
      w.__cls = 0;
      new PerformanceObserver((l) => {
        for (const e of l.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) w.__cls += e.value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.route(`${baseURL}/`, async (r) => {
      const res = await r.fetch();
      await r.fulfill({ response: res, body: (await res.text()).replace('</body>', `${footerHtml('brick-by-constraint')}</body>`) });
    });
    const waiting: Route[] = [];
    let open = false;
    await page.route('**/assets/*.js', (r) => (open ? r.continue() : void waiting.push(r)));
    await page.goto(`/#/s/${code}`, { waitUntil: 'commit' });
    await page.waitForFunction(() => performance.getEntriesByType('paint').some((e) => e.name === 'first-contentful-paint'));
    open = true;
    for (const r of waiting.splice(0)) await r.continue();
    await expect(page.locator('#shared h2')).toHaveText('Castle');
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
    expect(cls, `${width} px`).toBeLessThanOrEqual(0.1);
    await ctx.close();
  }
});

test('AC-83 (b), (c) with Save shown (the live build, signed out): after a pick, the status line, Save, the whole turning view\'s canvas and "Pause" are in the first screen, at 1280 x 800 and at 375 x 812', async ({ browser, baseURL }) => {
  for (const viewport of [{ width: 1280, height: 800 }, { width: 375, height: 812 }]) {
    const ctx = await browser.newContext({ baseURL, viewport, isMobile: viewport.width < 600, hasTouch: viewport.width < 600, reducedMotion: 'reduce' });
    await serve(ctx);
    const page = await ctx.newPage();
    await page.goto('/');
    await pickSample(page, 'Arch');
    await expect(page.locator('#results-status')).toHaveText('Arch: made 10 bricks. Holds together.');
    await expect(page.locator('#save')).toBeVisible();
    await expect(page.locator('.turn-pause')).toBeEnabled();
    if (viewport.width > 900) expect(await page.evaluate(() => window.scrollY)).toBe(0);
    for (const sel of ['#results-status', '#save', '.turn-canvas', '.turn-pause']) await expect.poll(() => inViewport(page, page.locator(sel)), { message: `${viewport.width}: ${sel}`, timeout: 5000 }).toBe(true);
    await ctx.close();
  }
});

test('AC-74: over the whole walkthrough, signed out and in, sharing and opening the link, the page asks only the hosts of SPEC section 6; AC-79: the four screenshots', async ({ browser, baseURL }) => {
  hosts.clear();
  fs.mkdirSync(DOCS, { recursive: true });
  // Reduced motion: the turning view starts paused at its start, so each picture is the same (D-113).
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 }, colorScheme: 'light', reducedMotion: 'reduce' });
  await serve(ctx);
  const page = await ctx.newPage();
  await page.goto('/');
  await pickSample(page, 'Mushroom');
  await expect(page.locator('#results-status')).toHaveText(/^Mushroom: made \d+ bricks\./);
  // AC-79 from M7 (CR-4, CR-5): each picture with a result has the turning view's canvas in the viewport, and the home
  // page ones the "Start from" pull-down closed. Paused, so the picture is the same each time.
  const turnShown = async (p: Page) => {
    const pause = p.locator('.turn-pause');
    await expect(pause).toBeEnabled();
    if ((await pause.textContent()) === 'Pause') await pause.click();
    // Seen from the south-east, a little above (three key presses of 15 degrees from the start), then the focus leaves
    // it; new bricks keep the angle (D-111), so the second picture is seen from the same place.
    if ((await p.locator('.turn-canvas').getAttribute('data-angle')) === '0') {
      await p.locator('.turn-canvas').evaluate((c: HTMLCanvasElement) => c.focus({ preventScroll: true }));
      for (let k = 0; k < 3; k += 1) await p.keyboard.press('ArrowLeft');
      await p.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    }
    await expect(p.locator('.turn-canvas')).toHaveAttribute('data-angle', '315');
    expect(await inViewport(p, p.locator('.turn-canvas')), 'the turning view in the viewport').toBe(true);
  };
  await expect(page.locator('#start-toggle')).toHaveAttribute('aria-expanded', 'false');
  await turnShown(page);
  await page.screenshot({ path: path.join(DOCS, 'home-result-1280.png') });
  await page.getByRole('button', { name: 'Improve the layout', exact: true }).click();
  await expect(page.locator('#results-status')).toHaveText(/Bricks \d+ to \d+\.|No better layout was found/);
  await page.getByRole('tab', { name: 'Steps', exact: true }).click();
  await page.locator('.step-nav').getByRole('button', { name: 'Next', exact: true }).click();
  await page.locator('.step-nav').getByRole('button', { name: 'Next', exact: true }).click();
  // The results from their top, with the Steps tab open: a taller window holds them, the turning view first.
  await page.setViewportSize({ width: 1280, height: 1800 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await turnShown(page);
  await page.locator('.results').screenshot({ path: path.join(DOCS, 'steps-1280.png') });
  await page.setViewportSize({ width: 1280, height: 800 });
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'LDraw file', exact: true }).click();
  await dl;
  // Signed in (the session stored, then a reload), Save, Share.
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), ['sb-auth-auth-token', (await import('./stubs')).sessionText(USER)]);
  await rest.addUser(USER.id, USER.email);
  await page.reload();
  await page.locator('#save').click();
  await page.locator('#save-name').fill('Mushroom');
  await page.locator('#save-confirm').click();
  await expect(page.locator('#save-status')).toHaveText('Saved');
  await page.locator('#my-models-link').click();
  await row(page, 'Mushroom').getByRole('button', { name: 'Share Mushroom', exact: true }).click();
  const link = await page.locator('.share-link').inputValue();
  // A visitor on a phone opens the link.
  const phone = await browser.newContext({ baseURL, viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, colorScheme: 'light' });
  await serve(phone);
  const p = await phone.newPage();
  await p.goto(new URL(link).hash ? `/${new URL(link).hash}` : link);
  await expect(p.locator('#shared h2')).toHaveText('Mushroom');
  // AC-83 (g): the shared page keeps the isometric view alone.
  await expect(p.locator('.turn-canvas')).toHaveCount(0);
  await p.getByRole('button', { name: 'I built this', exact: true }).click();
  await p.screenshot({ path: path.join(DOCS, 'shared-375.png') });
  const home = await phone.newPage();
  await home.goto('/');
  // A pick, as a visitor on a phone makes it: the page scrolls to the result, the turning view in the first screen.
  await home.emulateMedia({ reducedMotion: 'reduce' });
  await pickSample(home, 'Tower with a window');
  await expect(home.locator('#results-status')).toHaveText(/^Tower with a window: made/);
  await expect(home.locator('#start-toggle')).toHaveAttribute('aria-expanded', 'false');
  await turnShown(home);
  await home.screenshot({ path: path.join(DOCS, 'home-375.png') });
  await phone.close();
  await ctx.close();
  // SPEC section 6's hosts: the page's own, auth.hintwise.org, and Cloudflare's Turnstile when the sign-in asks for it.
  const allowed = new Set([new URL(baseURL!).host, 'auth.hintwise.org', 'challenges.cloudflare.com']);
  expect([...hosts].filter((h) => !allowed.has(h) && !h.endsWith('.challenges.cloudflare.com'))).toEqual([]);
  expect(hosts.has('auth.hintwise.org')).toBe(true);
  for (const f of ['home-result-1280.png', 'steps-1280.png', 'home-375.png', 'shared-375.png']) {
    const size = fs.statSync(path.join(DOCS, f)).size;
    expect(size, f).toBeGreaterThan(10_000);
    expect(size, f).toBeLessThanOrEqual(500 * 1024);
  }
});
