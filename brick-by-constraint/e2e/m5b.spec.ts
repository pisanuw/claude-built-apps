import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type BrowserContext, type Page, type Route } from '@playwright/test';
import { PgRest, SCHEMA } from '../test/pglite-rest';
import { authRoundTrip, BOB, CORS, signIn, USER } from './stubs';
import { MONOREPO, NOT_IN_MIRROR } from './monorepo';

/**
 * Milestone 5b on the build with the production values, the Data API answered by test/pglite-rest.ts (migration
 * 0001 in PGlite, each request as its token's person or as anon): Share and the shared page for a visitor who is not
 * signed in, "Stop sharing" (AC-59, AC-60, with AC-41's print); a name with markup shown as text (AC-61); every
 * request and beacon recorded with the deploy's analytics tag added, so the share code is seen only in the body of
 * the `shared_model` call (AC-63); and admin with a fake admin and a non-admin (AC-65).
 */
const HERE = path.dirname(fileURLToPath(import.meta.url));
const XSS = '<img src=x onerror=alert(1)>';
let rest: PgRest;

test.beforeAll(async () => {
  rest = await PgRest.start();
});

test.beforeEach(async () => {
  await rest.db.exec(`delete from ${SCHEMA}.models; delete from ${SCHEMA}.visits; delete from ${SCHEMA}.share_blocks; delete from platform.admins; delete from platform.profiles;`);
});

async function serve(target: Page | BrowserContext): Promise<void> {
  await target.route('https://challenges.cloudflare.com/**', (r) => r.fulfill({ status: 200, body: '', contentType: 'text/javascript' }));
  await target.route('https://auth.hintwise.org/**', async (route: Route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (u.pathname.startsWith('/rest/v1/')) {
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      const r = await rest.handle({ method: req.method(), url: req.url(), headers: await req.allHeaders(), body: req.postData() });
      return route.fulfill({ status: r.status, headers: { ...CORS, ...r.headers }, body: r.body });
    }
    if (await authRoundTrip(route)) return;
    return route.fulfill({ status: 200, json: null, headers: CORS });
  });
}

const TOWER = 'layer 0\n111\n111\nlayer 1\n1.1\n111\nlayer 2\n111\n111\n';

/** A model of `who`'s, shared; its code. */
async function sharedModel(who: string, name: string, voxels = TOWER): Promise<string> {
  await rest.addUser(who, who === USER.id ? USER.email : BOB.email);
  const r = await rest.db.query<{ id: string }>(`insert into ${SCHEMA}.models (user_id, name, source_kind, voxels) values ($1, $2, 'drawn', $3) returning id`, [who, name, voxels]);
  const code = (await rest.db.query<{ c: string }>(`select encode(extensions.gen_random_bytes(8), 'hex') as c`)).rows[0].c;
  await rest.db.query(`insert into ${SCHEMA}.shares (code, model_id, user_id) values ($1, $2, $3)`, [code, r.rows[0].id, who]);
  return code;
}

test('AC-59 and AC-60: Ann shares from "My models"; a visitor who is not signed in opens the link, builds, copies; Stop sharing ends it (AC-41 in print)', async ({ browser, baseURL }) => {
  const ann = await browser.newContext({ baseURL });
  const visitor = await browser.newContext({ baseURL });
  try {
    await serve(ann);
    await serve(visitor);
    await rest.addUser(USER.id, USER.email);
    await rest.db.query(`insert into ${SCHEMA}.models (user_id, name, source_kind, voxels) values ($1, 'Ann tower', 'drawn', $2)`, [USER.id, TOWER]);
    const a = await ann.newPage();
    await signIn(a);
    await a.goto('/#/models');
    const item = a.locator('.model-row', { hasText: 'Ann tower' });
    await item.getByRole('button', { name: 'Share Ann tower', exact: true }).click();
    await expect(item.locator('.share-sentence')).toHaveText('Anyone with this link can see this model and its build steps.');
    const link = await item.locator('.share-link').inputValue();
    expect(link).toMatch(/\/#\/s\/[0-9a-f]{16}$/);

    const v = await visitor.newPage();
    await v.goto(link);
    await expect(v.locator('#shared-heading')).toHaveText('Ann tower');
    await expect(v.locator('#shared .summary-card .verdict')).toHaveText(/Holds/);
    await expect(v.locator('#shared .step-count')).toHaveText(/^Step 1 of \d+$/);
    await expect(v.locator('#shared table.parts tfoot td')).not.toHaveText('');
    await expect(v.locator('#shared')).not.toContainText(USER.email);
    await v.getByRole('button', { name: 'I built this', exact: true }).click();
    await expect(v.getByRole('button', { name: 'Thank you. Counted.', exact: true })).toBeDisabled();
    // In print, every step one after another, the controls hidden.
    await v.emulateMedia({ media: 'print' });
    await expect(v.locator('#shared .print-step').first()).toBeVisible();
    await expect(v.locator('#shared .steps-screen')).toBeHidden();
    await v.emulateMedia({ media: 'screen' });
    await v.getByRole('button', { name: 'Open a copy', exact: true }).click();
    await expect(v.locator('#layer-text')).toHaveValue(TOWER);
    await expect(v.locator('#results-status')).toHaveText(/^Ann tower: opened \d+ bricks?\./);

    await item.getByRole('button', { name: 'Stop sharing Ann tower', exact: true }).click();
    await expect(item.getByRole('button', { name: 'Share Ann tower', exact: true })).toBeVisible();
    await v.goto(link);
    await v.reload();
    await expect(v.locator('#shared-status')).toHaveText('This link does not match a shared model. It may have been removed.');
  } finally {
    await ann.close();
    await visitor.close();
  }
});

test('AC-61: a model named with markup shows as text on the shared page and in the title, and no script runs', async ({ page }) => {
  await serve(page);
  const dialogs: string[] = [];
  page.on('dialog', (d) => {
    dialogs.push(d.message());
    void d.dismiss();
  });
  const code = await sharedModel(USER.id, XSS);
  await page.goto(`/#/s/${code}`);
  await expect(page.locator('#shared-heading')).toHaveText(XSS);
  expect(await page.title()).toBe(`${XSS} · Brick by Constraint`);
  await expect(page.locator('#shared img[src="x"]')).toHaveCount(0);
  expect(dialogs).toEqual([]);
});

test('AC-63: with the deploy\'s analytics tag, the share code is sent only in the body of the shared_model call: no URL, no beacon, no other request', async ({ browser, baseURL }) => {
  test.skip(!MONOREPO, NOT_IN_MIRROR);
  const { injectAnalytics } = (await import(new URL('../../scripts/site-analytics.mjs', import.meta.url).href)) as { injectAnalytics: (html: string, app: string) => string };
  const script = fs.readFileSync(path.join(HERE, '..', '..', 'platform', 'src', 'analytics', 'hw-events.js'), 'utf8');
  const code = await sharedModel(USER.id, 'Ann tower');
  const seen: { url: string; body: string }[] = [];
  const beacons: string[] = [];
  const open = async (signedIn: boolean): Promise<Page> => {
    const context = await browser.newContext({ baseURL });
    await serve(context);
    // The deploy's analytics, as on the live site: the tag added to the page, the script served, automation not seen.
    await context.route((u) => u.pathname === '/' && u.host === new URL(baseURL!).host, async (route) => {
      const r = await route.fetch();
      await route.fulfill({ response: r, body: injectAnalytics(await r.text(), 'brick-by-constraint') });
    });
    await context.route('**/hw-events.js', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: script }));
    await context.route('https://auth.hintwise.org/functions/v1/app-events', async (r) => {
      beacons.push(r.request().postData() ?? '');
      await r.fulfill({ status: 204, headers: CORS });
    });
    await context.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }));
    const page = await context.newPage();
    page.on('request', (r) => seen.push({ url: r.url(), body: r.postData() ?? '' }));
    if (signedIn) await signIn(page);
    return page;
  };
  // A visitor on the shared page and its steps, who presses "I built this".
  const v = await open(false);
  await v.goto(`/#/s/${code}`);
  await expect(v.locator('#shared-heading')).toHaveText('Ann tower');
  await v.locator('#shared').getByRole('button', { name: 'Next', exact: true }).click();
  await v.getByRole('button', { name: 'I built this', exact: true }).click();
  await v.goto('/#/about');
  // Ann on "My models", whose list holds the code.
  const a = await open(true);
  await a.goto('/#/models');
  await expect(a.locator('.share-link')).toHaveValue(new RegExp(`${code}$`));
  await a.goto('/#/about');
  await expect.poll(() => beacons.length).toBeGreaterThan(0);
  await v.context().close();
  await a.context().close();
  expect(seen.filter((r) => r.url.includes(code))).toEqual([]);
  expect(beacons.filter((b) => b.includes(code))).toEqual([]);
  const withCode = seen.filter((r) => r.body.includes(code));
  expect(withCode.length).toBeGreaterThan(0);
  for (const r of withCode) expect(new URL(r.url).pathname).toBe('/rest/v1/rpc/shared_model');
  expect(seen.some((r) => r.url.endsWith('/functions/v1/app-events'))).toBe(true);
  expect(beacons.join('\n')).toContain('built');
});

test('AC-65: a fake admin sees names with markup as text and stops a share after the confirmation; a non-admin reads "This page is for HintWise admins."', async ({ browser, baseURL }) => {
  const code = await sharedModel(USER.id, XSS);
  await rest.db.query(`insert into platform.profiles (id, email, display_name) values ($1, $2, $3)`, [USER.id, USER.email, XSS]);
  await rest.addUser(BOB.id, BOB.email);
  await rest.db.query('insert into platform.admins (user_id) values ($1)', [BOB.id]);
  const dialogs: string[] = [];
  const admin = await browser.newContext({ baseURL });
  const other = await browser.newContext({ baseURL });
  try {
    await serve(admin);
    await serve(other);
    const b = await admin.newPage();
    b.on('dialog', (d) => {
      dialogs.push(d.message());
      void d.dismiss();
    });
    await signIn(b, BOB);
    await b.goto('/');
    await expect(b.locator('#admin-link')).toBeVisible();
    await b.locator('#admin-link').click();
    const ann = b.locator('.admin-person', { hasText: USER.email });
    await expect(ann.locator('td').nth(1)).toHaveText(XSS);
    const share = b.locator('.admin-share', { hasText: XSS });
    await expect(share.locator('.admin-share-name')).toHaveText(XSS);
    await share.getByRole('button', { name: `Stop sharing: ${XSS}`, exact: true }).click();
    await expect(share.locator('.confirm p').first()).toHaveText('This stops every link this person has shared, and stops them sharing until you allow it again.');
    await share.getByRole('button', { name: 'Yes, stop sharing', exact: true }).click();
    await expect(b.locator('.admin-shares')).toHaveText('No shared models.');
    await expect(ann.locator('td').nth(6)).toHaveText('Yes');
    expect((await rest.db.query(`select 1 from ${SCHEMA}.shares where code = $1`, [code])).rows).toHaveLength(0);
    await ann.getByRole('button', { name: `Allow sharing again for ${USER.email}`, exact: true }).click();
    await expect(ann.locator('td').nth(6)).toHaveText('No');
    await expect(b.locator('#admin img')).toHaveCount(0);
    expect(dialogs).toEqual([]);

    const o = await other.newPage();
    await signIn(o);
    await o.goto('/#/admin');
    await expect(o.locator('#admin-status')).toHaveText('This page is for HintWise admins.');
    await expect(o.locator('#admin-link')).toBeHidden();
  } finally {
    await admin.close();
    await other.close();
  }
});
