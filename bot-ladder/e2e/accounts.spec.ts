import { expect, test, type BrowserContext, type Page, type Route } from '@playwright/test';
import { PgRest } from '../test/pglite-rest';
import { auth, BOB, CORS, SESSION_KEY, sessionText, signIn, USER } from './stubs';

/**
 * AC-34's Playwright step, with two people, on the build with the production values: the Data API at
 * auth.hintwise.org/rest/v1 is answered by test/pglite-rest.ts, a real Postgres (PGlite) holding migration 0001,
 * each request as the person whose token it carries, so the grants, row level security and `bot_source` decide.
 * Ann saves a bot; while "Share source" is off Bob cannot read it, once it is on he can, and once it is off again he
 * cannot; a signed-out visitor is asked to sign in. Sign-in itself is a stored session (e2e/stubs.ts).
 */
let rest: PgRest;

test.beforeAll(async () => {
  rest = await PgRest.start();
});

async function serve(context: BrowserContext): Promise<void> {
  await context.route('https://challenges.cloudflare.com/**', (r) => r.fulfill({ status: 200, body: '', contentType: 'text/javascript' }));
  await context.route('https://auth.hintwise.org/**', async (route: Route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (!u.pathname.startsWith('/rest/v1/')) return auth(route);
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const r = await rest.handle({ method: req.method(), url: req.url(), headers: await req.allHeaders(), body: req.postData() });
    return route.fulfill({ status: r.status, headers: { ...CORS, ...r.headers }, body: r.body });
  });
}

async function personPage(context: BrowserContext, who: typeof USER | null): Promise<Page> {
  await serve(context);
  const page = await context.newPage();
  if (who) await signIn(page, who);
  return page;
}

const SOURCE = `// Ann's scout, shared on purpose\n${'export default function onTick(view, api) {}\n'}`;

test('Share source: off, Bob cannot read the version; on, he can; off again, he cannot; signed out, the page asks for a sign-in', async ({ browser, baseURL }) => {
  const ann = await browser.newContext({ baseURL });
  const bob = await browser.newContext({ baseURL });
  const visitor = await browser.newContext({ baseURL });
  try {
    // Ann saves a bot (the first save asks for her display name, AC-30).
    const a = await personPage(ann, USER);
    await a.goto('/');
    await expect(a.locator('#my-bots-link')).toBeVisible();
    await a.locator('#bot-source').fill(SOURCE);
    await a.locator('#bot-name').fill('Scout');
    await a.locator('#save').click();
    await a.locator('#display-name').fill('Ann');
    await a.locator('#save-display-name').click();
    await expect(a.locator('#save-area')).toContainText('Saved Scout, version 1.');

    // "My bots": Share source is off by default; the link names the latest version.
    await a.locator('#my-bots-link').click();
    const item = a.locator('.bot-item', { hasText: 'Scout' });
    const share = item.getByLabel('Share source');
    await expect(share).not.toBeChecked();
    const link = await item.locator('.share-link').getAttribute('href');
    expect(link).toMatch(/^#\/version\/[0-9a-f-]{36}$/);

    // Off: Bob, signed in, cannot read it.
    const b = await personPage(bob, BOB);
    await b.goto(`/${link}`);
    await expect(b.locator('#version-source')).toContainText('Not found');
    await expect(b.locator('#version-source pre')).toHaveCount(0);

    // On: he reads it, and can open it in his editor as a new bot of his own.
    await share.check();
    await expect(item.locator('.share-link')).toBeVisible();
    await b.reload();
    await expect(b.locator('#version-source pre')).toHaveText(SOURCE);
    await b.locator('#open-shared').click();
    await expect(b.locator('#bot-source')).toHaveValue(SOURCE);

    // Off again: he cannot.
    await share.uncheck();
    await expect(item.locator('.share-link')).toBeHidden();
    await b.goto(`/${link}`);
    await b.reload();
    await expect(b.locator('#version-source')).toContainText('Not found');
    await expect(b.locator('#version-source pre')).toHaveCount(0);

    // Signed out: no source, a request to sign in.
    const v = await personPage(visitor, null);
    await v.goto(`/${link}`);
    await expect(v.locator('#version-source')).toHaveText("Sign in to read a shared bot's source.");
  } finally {
    await Promise.all([ann.close(), bob.close(), visitor.close()]);
  }
});

test('AC-38: signed out, "Email code" under Save opens the email form, by mouse and by keyboard, and does not close an open one', async ({ browser, baseURL }) => {
  const visitor = await browser.newContext({ baseURL });
  try {
    const v = await personPage(visitor, null);
    await v.goto('/');
    await v.locator('#bot-source').fill(SOURCE);
    await v.locator('#save').click();
    await expect(v.locator('#save-area')).toContainText('Sign in to save your bot.');
    // The Google button is the template's, with its mark.
    await expect(v.locator('#save-google svg')).toHaveCount(1);
    const field = v.getByRole('textbox', { name: 'Email for a sign-in code' });
    await v.locator('#save-email').click();
    await expect(field).toBeVisible();
    await expect(field).toBeFocused();
    // Already open: pressing it again keeps it open.
    await v.locator('#save-email').click();
    await expect(field).toBeVisible();
    // By keyboard, from a closed form.
    await v.keyboard.press('Escape');
    await expect(field).toBeHidden();
    await v.locator('#save-email').focus();
    await v.keyboard.press('Enter');
    await expect(field).toBeVisible();
    await expect(v.locator('#bot-source')).toHaveValue(SOURCE);
  } finally {
    await visitor.close();
  }
});

test('R2.1-1: Ann opens her bot from "My bots" and signs out; Bob signs in on that browser and finds nothing of hers', async ({ browser, baseURL }) => {
  const PRIVATE = '// ANN-PRIVATE-E2E\nfunction onTick(view, api) {}\n';
  await rest.addUser(USER.id);
  await rest.db.query(`insert into app_bot_ladder.players (user_id, handle) values ($1, 'Ann') on conflict do nothing`, [USER.id]);
  const context = await browser.newContext({ baseURL });
  try {
    const p = await personPage(context, null);
    await p.goto('/');
    await p.evaluate(([k, s]) => localStorage.setItem(k, s), [SESSION_KEY, sessionText(USER)] as const);
    await p.reload();
    await expect(p.locator('#my-bots-link')).toBeVisible();
    // Her bot, saved in this page, then the starter put back, and the bot opened from "My bots" (the case of R2.1-1).
    await p.locator('#bot-source').fill(PRIVATE);
    await p.locator('#bot-name').fill('Ann private');
    await p.locator('#save').click();
    await expect(p.locator('#save-area')).toContainText('Saved Ann private');
    p.once('dialog', (d) => void d.accept());
    await p.locator('#reset-starter').click();
    await p.locator('#my-bots-link').click();
    await p.locator('.bot-item', { hasText: 'Ann private' }).locator('.open-version').click();
    await expect(p.locator('#bot-source')).toHaveValue(PRIVATE);
    // Sign out through the account panel (the real sign-in library).
    await p.getByRole('button', { name: 'Sign out' }).click();
    await expect(p.getByRole('button', { name: 'Email code' }).first()).toBeVisible();
    await expect(p.locator('#bot-source')).not.toHaveValue(PRIVATE);
    expect(await p.evaluate(() => localStorage.getItem('bot-ladder.draft') ?? '')).not.toContain('ANN-PRIVATE-E2E');
    // Bob signs in on the same browser.
    await p.evaluate(([k, s]) => localStorage.setItem(k, s), [SESSION_KEY, sessionText(BOB)] as const);
    await p.reload();
    await expect(p.locator('#my-bots-link')).toBeVisible();
    await expect(p.locator('#bot-source')).not.toHaveValue(PRIVATE);
    await expect(p.locator('#editing-note')).not.toContainText('Ann private');
    const stored = await p.evaluate(() => Object.keys(localStorage).map((k) => localStorage.getItem(k)).join('\n'));
    expect(stored).not.toContain('ANN-PRIVATE-E2E');
  } finally {
    await context.close();
  }
});

test('R2.1-1 (round 2): a match Ann started is stopped when she signs out, and nothing of it is shown afterwards', async ({ browser, baseURL }) => {
  await rest.addUser(USER.id);
  const context = await browser.newContext({ baseURL });
  try {
    const p = await personPage(context, null);
    let held = 0;
    let release: () => void = () => {};
    const gate = new Promise<void>((done) => (release = done));
    // The interpreter's download is held, so the match is still running when she signs out.
    await context.route('**/*.wasm', async (r) => {
      held++;
      await gate;
      await r.continue();
    });
    await p.goto('/');
    await p.evaluate(([k, s]) => localStorage.setItem(k, s), [SESSION_KEY, sessionText(USER)] as const);
    await p.reload();
    await expect(p.locator('#my-bots-link')).toBeVisible();
    await p.locator('#bot-source').fill('function onTick(view, api) { if (view.tick < 2) api.log("ANN-LOG-SECRET " + view.tick); }');
    await p.getByRole('button', { name: 'Run', exact: true }).click();
    await expect.poll(() => held).toBeGreaterThan(0);
    await p.getByRole('button', { name: 'Sign out' }).click();
    await expect(p.locator('#my-bots-link')).toBeHidden();
    release();
    // Long enough for the match to have finished, had it gone on (it takes under a second here).
    await p.waitForTimeout(3000);
    await expect(p.locator('.viewer-status-text')).toHaveText('Run a match to see it here');
    await expect(p.locator('#bot-console')).not.toContainText('ANN-LOG-SECRET');
    await expect(p.locator('#result')).toBeHidden();
    await expect(p.locator('#replay-save')).toBeHidden();
    await expect(p.getByRole('button', { name: 'Run', exact: true })).toBeEnabled();
  } finally {
    await context.close();
  }
});
