import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';

/**
 * Milestone 4 in a real browser, against `vite preview` built without Supabase env: AC-24 to AC-27 (writing a
 * notebook, the list, the fewest lines, "Make a link" through the real clipboard), AC-28 (a friend opens the link in
 * another browser context and solves it), AC-29 and AC-30 (broken and hand-made links), AC-31 (every request and beacon
 * recorded, with the deploy's analytics script running), and AC-51 ("Copied" in view). Steps wait for conditions.
 */

const ADDRESS = 'https://nobody-said-that.hintwise.org';
const PENGUINS = ['Penguins are birds that swim.', 'Owls are birds that fly at night.', 'Swifts are birds that fly for months.', 'Penguins lay eggs.'];

const main = (page: Page) => page.locator('main#app');
const box = (page: Page) => main(page).getByLabel('Your notebook, one sentence a line');
const untold = (page: Page) => main(page).getByTestId('untold').locator('button.untold-item');
const line = (page: Page, n: number) => main(page).locator(`button.line[data-line="${n}"]`);
const retrain = (page: Page) => main(page).getByRole('button', { name: 'Retrain', exact: true });
const resultLine = (page: Page) => main(page).getByTestId('result-line');

async function noSidewaysScroll(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(scroll).toBeLessThanOrEqual(client);
}

async function wholly(page: Page, target: Locator, what: string) {
  const b = (await target.boundingBox())!;
  const vp = page.viewportSize()!;
  expect(b.y, `${what} top`).toBeGreaterThanOrEqual(0);
  expect(b.y + b.height, `${what} bottom`).toBeLessThanOrEqual(vp.height);
}

/** The local address of a link made for the real one. */
const local = (page: Page, link: string) => link.replace(ADDRESS, new URL(page.url()).origin);

/** A browser without a share sheet, so the clipboard is used (desktop Linux Chromium may have none anyway). */
const noShareSheet = () => {
  delete (Navigator.prototype as unknown as Record<string, unknown>).share;
};

async function makeLink(page: Page, text: string, sentence: string): Promise<string> {
  await box(page).fill(text);
  await untold(page).filter({ hasText: sentence }).click();
  await main(page).getByRole('button', { name: 'Make a link', exact: true }).click();
  await expect(main(page).getByTestId('share-status')).toHaveText('Copied');
  return page.evaluate(() => navigator.clipboard.readText());
}

for (const size of [
  { width: 375, height: 667 },
  { width: 1280, height: 800 },
]) {
  test.describe(`AC-24 to AC-27 at ${size.width} by ${size.height}`, () => {
    test.use({ viewport: size, permissions: ['clipboard-read', 'clipboard-write'] });

    test('from the top bar: the example, what nobody said, the fewest lines, a link copied; the draft survives a reload', async ({ page }) => {
      await page.addInitScript(noShareSheet);
      await page.goto('/');
      await page.locator('header.top-bar').getByRole('link', { name: 'Make your own', exact: true }).click();
      await expect(page).toHaveURL(/#\/make$/);
      await expect(main(page).getByRole('heading', { level: 1 })).toHaveText('Make your own');
      await expect(main(page).getByRole('heading', { level: 1 })).toBeFocused();
      await expect(main(page)).toContainText('Write true sentences that share some words.');
      await main(page).getByRole('button', { name: 'Show me an example', exact: true }).click();
      await expect(box(page)).toHaveValue(PENGUINS.join('\n'));
      await expect(untold(page)).toHaveText(['Penguins are birds that fly at night.', 'Swifts are birds that fly at night.']);
      await expect(main(page).getByText('Nobody said these. Some may still be true: send one that is false.', { exact: true })).toBeVisible();
      await untold(page).first().click();
      await expect(main(page).getByTestId('fewest')).toHaveText('Fewest lines to cross out: 1.');
      const make = main(page).getByRole('button', { name: 'Make a link', exact: true });
      await make.click();
      await expect(main(page).getByTestId('share-status')).toHaveText('Copied');
      await wholly(page, main(page).getByTestId('share-status'), '"Copied"');
      await expect(make).toBeFocused();
      const link = await page.evaluate(() => navigator.clipboard.readText());
      expect(link).toMatch(/^https:\/\/nobody-said-that\.hintwise\.org\/#\/p\/[A-Za-z0-9_-]+$/);
      expect(JSON.parse(Buffer.from(link.split('#/p/')[1], 'base64url').toString('utf8'))).toEqual({ v: 1, s: 'Penguins are', l: PENGUINS });
      await noSidewaysScroll(page);
      // A rule broken: named by its line in the box, and the list is gone.
      await box(page).fill(`${PENGUINS.join('\n')}\n\nOwls, mostly.`);
      await expect(main(page).getByTestId('problems').getByRole('listitem')).toHaveText([
        'Line 6: use only letters, digits, apostrophes, hyphens and spaces, with at most one period at the end.',
      ]);
      await expect(untold(page)).toHaveCount(0);
      // The draft survives a reload.
      await page.reload();
      await expect(box(page)).toHaveValue(`${PENGUINS.join('\n')}\n\nOwls, mostly.`);
      await expect(main(page).getByTestId('problems').getByRole('listitem')).toHaveCount(1);
      // The box is a field drawn with the theme's border (D-23).
      expect(await box(page).evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe('1px');
      await noSidewaysScroll(page);
    });
  });
}

test('AC-26: a sentence that takes more than 4 lines says "Too tangled to share" and offers no link', async ({ page }) => {
  await page.goto('/#/make');
  await box(page).fill(['Penguins are birds that swim.', ...['Owls', 'Swifts', 'Geese', 'Crows', 'Eagles', 'Robins'].map((w) => `${w} are birds that fly.`)].join('\n'));
  await untold(page).filter({ hasText: 'Penguins are birds that fly.' }).click();
  await expect(main(page).getByTestId('fewest')).toHaveText('Too tangled to share: it takes more than 4 lines.');
  await expect(main(page).getByRole('button', { name: 'Make a link', exact: true })).toBeHidden();
});

/** A friend: another browser, with nothing of the maker's (no storage, no clipboard). */
async function friend(browser: Browser, link: string, base: string, viewport = { width: 375, height: 667 }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  await page.goto(link.replace(ADDRESS, base));
  return { context, page };
}

test('AC-28: a friend opens the link in another browser and solves it', async ({ page, browser, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(noShareSheet);
  await page.goto('/#/make');
  const link = await makeLink(page, PENGUINS.join('\n'), 'Penguins are birds that fly at night.');
  const base = new URL(page.url()).origin;
  const { context: other, page: f } = await friend(browser, link, base);
  await expect(main(f).getByTestId('banner')).toHaveText('Someone wrote these lines and sent them to you. HintWise did not write or check them.');
  await expect(main(f).locator('.intro')).toHaveText('This tiny AI has read only the lines below. What it just said is in none of them.');
  await expect(main(f).getByTestId('sentence')).toHaveText('Penguins are birds that fly at night.');
  await expect(main(f).locator('button.line')).toHaveText(PENGUINS.map((l, i) => new RegExp(`^${i + 1}\\s*${l.replace('.', '\\.')}`)));
  // The words are buttons with their panel, as in a case (US-4).
  await main(f).getByTestId('sentence').getByRole('button', { name: 'Why "fly"?', exact: true }).click();
  await expect(main(f).locator('.panel').getByTestId('candidates').locator('li')).toHaveText(['fly 2 times (chosen)', 'swim 1 time']);
  await line(f, 3).click();
  await retrain(f).click();
  await expect(resultLine(f)).toHaveText('You crossed out 1. Best possible: 1. Tries: 1. Perfect.');
  await expect(main(f).getByRole('heading', { name: 'Every piece of it came from one of the lines' })).toBeVisible();
  await expect(main(f).getByText('What if it remembered more?', { exact: true })).toBeVisible();
  const actions = main(f).locator('.result-actions').getByRole('link');
  await expect(actions).toHaveText(['Make your own', 'Play case 1']);
  await expect(main(f).getByText('Why it was false:')).toHaveCount(0);
  await expect(main(f).getByRole('button', { name: 'Send to a friend' })).toHaveCount(0);
  await expect(main(f).getByRole('link', { name: 'Next case' })).toHaveCount(0);
  // Nothing of it is kept: no progress, no draft.
  expect(await f.evaluate(() => ({ local: Object.keys(localStorage).filter((k) => k !== 'hw-theme'), session: Object.keys(sessionStorage) }))).toEqual({ local: [], session: [] });
  await noSidewaysScroll(f);
  await actions.first().click();
  await expect(f).toHaveURL(/#\/make$/);
  await other.close();
});

test.describe('AC-29 and AC-30 broken and hand-made links', () => {
  const b64 = (data: unknown) => Buffer.from(JSON.stringify(data), 'utf8').toString('base64url');
  const good = { v: 1, s: 'Penguins are', l: PENGUINS };

  for (const [what, code] of [
    ['cut off', b64(good).slice(0, -9)],
    ['an s of one word', b64({ ...good, s: 'Penguins' })],
    ['an s of three words', b64({ ...good, s: 'Penguins are birds' })],
    ['an s that begins no line', b64({ ...good, s: 'Owls hunt' })],
    ['markup in a line', b64({ ...good, l: ['<img src=x onerror=window.pwned=1> are birds.', ...PENGUINS] })],
  ] as const) {
    test(`${what}: "This link is broken. Ask for a new one.", and nothing of it runs or shows`, async ({ page }) => {
      const dialogs: string[] = [];
      page.on('dialog', (d) => {
        dialogs.push(d.message());
        void d.dismiss();
      });
      await page.goto(`/#/p/${code}`);
      await expect(main(page).getByRole('heading', { level: 1 })).toHaveText('This link is broken. Ask for a new one.');
      await expect(main(page).getByRole('link')).toHaveText(['Play case 1', 'Make your own']);
      expect(await page.evaluate(() => (window as unknown as { pwned?: unknown }).pwned)).toBeUndefined();
      await expect(page.locator('img')).toHaveCount(0);
      expect(dialogs).toEqual([]);
      await main(page).getByRole('link', { name: 'Make your own' }).click();
      await expect(page).toHaveURL(/#\/make$/);
    });
  }
});

test('AC-31: writing, linking, opening and solving a notebook with a marker word sends neither the word nor the code', async ({ browser }) => {
  const MARKER = 'Quizzlewumps';
  const analytics = readFileSync(path.resolve('../platform/src/analytics/hw-events.js'), 'utf8');
  const sent: { url: string; body: string }[] = [];
  /** A browser that runs the deploy's analytics script, as a person's browser would (it is off for automation). */
  const person = async () => {
    const context = await browser.newContext({ viewport: { width: 375, height: 667 }, permissions: ['clipboard-read', 'clipboard-write'] });
    await context.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
      delete (Navigator.prototype as unknown as Record<string, unknown>).share;
    });
    await context.route('**/*', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.hostname === 'auth.hintwise.org') return route.fulfill({ status: 204, body: '' });
      if (url.pathname === '/hw-events.js') return route.fulfill({ status: 200, contentType: 'text/javascript', body: analytics });
      if (req.resourceType() === 'document') {
        const res = await route.fetch();
        const html = (await res.text()).replace('</head>', '<script defer src="/hw-events.js" data-app="nobody-said-that"></script></head>');
        return route.fulfill({ response: res, body: html });
      }
      return route.continue();
    });
    context.on('request', (r) => sent.push({ url: r.url(), body: r.postData() ?? '' }));
    return context;
  };
  const maker = await person();
  const page = await maker.newPage();
  const beacon = (p: Page) => p.waitForRequest((r) => r.url().startsWith('https://auth.hintwise.org/'), { timeout: 15_000 });
  const firstBeacon = beacon(page);
  await page.goto('/');
  await page.locator('header.top-bar').getByRole('link', { name: 'Make your own', exact: true }).click();
  const notebook = [`${MARKER} are birds that swim.`, 'Owls are birds that fly at night.', 'Swifts are birds that fly for months.', `${MARKER} lay eggs.`];
  const link = await makeLink(page, notebook.join('\n'), `${MARKER} are birds that fly at night.`);
  const code = link.split('#/p/')[1];
  // The analytics script sends its page view a few seconds after the page opens.
  await firstBeacon;
  const friendAddress = local(page, link);
  await page.close({ runBeforeUnload: true });
  const other = await person();
  const f = await other.newPage();
  const friendBeacon = beacon(f);
  await f.goto(friendAddress);
  await expect(main(f).getByTestId('sentence')).toHaveText(`${MARKER} are birds that fly at night.`);
  await line(f, 2).click();
  await retrain(f).click();
  await expect(resultLine(f)).toHaveText(/^You crossed out 1\./);
  await friendBeacon;
  await f.close({ runBeforeUnload: true });
  await maker.close();
  await other.close();
  // The analytics script did send: the check below reads real beacons.
  expect(sent.filter((s) => s.url.startsWith('https://auth.hintwise.org/')).length).toBeGreaterThan(0);
  // What leaves the browser: the request line (a fragment is never part of it) and the body.
  const wire = sent.map((s) => `${s.url.split('#')[0]} ${s.body}`);
  expect(wire.filter((w) => w.includes(MARKER) || w.includes(code) || w.includes(code.slice(0, 40)))).toEqual([]);
  // The friend's page itself was asked for: its address, cut at the fragment, holds nothing of the notebook.
  expect(sent.filter((s) => s.url.includes('#/p/')).map((s) => s.url.split('#')[0])).not.toContainEqual(expect.stringContaining(code));
});

for (const vp of [
  { width: 375, height: 667 },
  { width: 1366, height: 657 },
]) {
  test.describe(`AC-51 at ${vp.width} by ${vp.height}`, () => {
    test.use({ viewport: vp, hasTouch: vp.width < 960, permissions: ['clipboard-read', 'clipboard-write'] });

    for (const [id, lines] of [
      ['01', [2]],
      ['24', [1, 2, 3, 5]],
    ] as const) {
      test(`case ${id}: "Send to a friend" where it is, then "Copied" wholly in view, focus on the button`, async ({ page }) => {
        await page.addInitScript(noShareSheet);
        await page.goto(`/#/case/${id}`);
        await expect(main(page).getByTestId('sentence')).toBeVisible();
        for (const n of lines) await line(page, n).click();
        await retrain(page).click();
        await expect(resultLine(page)).toBeVisible();
        const send = main(page).getByRole('button', { name: 'Send to a friend', exact: true });
        // Where it is: already in view, so the press scrolls nothing before it lands.
        await wholly(page, send, '"Send to a friend"');
        const before = await page.evaluate(() => window.scrollY);
        if (vp.width < 960) await send.tap();
        else await send.click();
        expect(await page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(before);
        const status = main(page).getByTestId('share-status');
        await expect(status).toHaveText('Copied');
        await wholly(page, status, '"Copied"');
        await expect(send).toBeFocused();
        expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(new RegExp(`case ${Number(id)}: crossed out ${lines.length} `));
      });
    }
  });
}
