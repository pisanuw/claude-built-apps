import { expect, test, type BrowserContext, type Page, type Route } from '@playwright/test';
import { PgRest } from '../test/pglite-rest';
import { auth, BOB, CORS, signIn, USER } from './stubs';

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
