/**
 * Milestone 6 on the build with the Supabase values (e2e/live.ts answers auth.hintwise.org): AC-36 (axe on the admin
 * page, the signed-in workshop and the "Email code" panel at its email step and at its code step, both themes, 375 and
 * 1280 px), AC-37 (the same at 375 px: nothing sideways, every control at least 44 by 44 px), AC-35 (every request
 * outside the page's own origin failing: the game works, and only the account's parts, admin and sign-in say an
 * error) and R5.2-1 (#/admin opened directly while the account's module loads, or when it cannot be loaded).
 */
import { expect, test, type Page } from '@playwright/test';
import { PgRest } from '../test/pglite-rest';
import { axe, serious, sideways, smallControls } from './a11y';
import { ADMIN, ANN, serveAuth, signInAs } from './live';

let rest: PgRest;
test.beforeEach(async () => {
  rest = await PgRest.start();
});
test.afterEach(async () => {
  await rest.db.close();
});

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const signin = (page: Page) => page.locator('#signin');

/** The platform's sign-in-link function: a code is "sent", and any code typed is wrong (4 tries left). */
async function serveSignInLink(page: Page): Promise<void> {
  await page.route('https://auth.hintwise.org/functions/v1/sign-in-link', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const body = JSON.parse(route.request().postData() ?? '{}') as { action?: string };
    return route.fulfill({ status: 200, headers: CORS, json: body.action === 'verify' ? { status: 'wrong', left: 4 } : { status: 'sent', withCode: true } });
  });
}

/** The live screens AC-36 and AC-37 name, each made ready on `page` (a fresh page per screen). */
const SCREENS: { name: string; who: typeof ANN | null; open: (page: Page) => Promise<void> }[] = [
  {
    name: 'admin, the list',
    who: ADMIN,
    open: async (page) => {
      await page.goto('/#/admin');
      await expect(page.locator('.admin-table')).toBeVisible();
    },
  },
  {
    name: 'workshop signed in, a saved row',
    who: ANN,
    open: async (page) => {
      await page.goto('/');
      await expect(page.locator('.saved-where')).toHaveText('Kept in your account.');
      await btn(page, 'Save').click();
      await expect(page.locator('.saved-row')).toHaveCount(1);
    },
  },
  {
    name: '"Delete my account" open in the person\'s panel, DELETE typed',
    who: ANN,
    open: async (page) => {
      await page.goto('/');
      await signin(page).locator('.hw-signin-person').click();
      await signin(page).locator('summary', { hasText: 'Delete my account' }).click();
      const field = page.getByRole('textbox', { name: /Type DELETE to confirm/ });
      await expect(field).toBeVisible();
      await field.fill('DELETE');
      await expect(signin(page).locator('.hw-account-delete form').getByRole('button', { name: 'Delete my account', exact: true })).toBeEnabled();
    },
  },
  {
    name: '"Delete my account" open, the button still disabled',
    who: ANN,
    open: async (page) => {
      await page.goto('/');
      await signin(page).locator('.hw-signin-person').click();
      await signin(page).locator('summary', { hasText: 'Delete my account' }).click();
      await expect(signin(page).locator('.hw-account-delete form').getByRole('button', { name: 'Delete my account', exact: true })).toBeDisabled();
    },
  },
  {
    name: '"Email code" panel, email step',
    who: null,
    open: async (page) => {
      await page.goto('/');
      await signin(page).getByRole('button', { name: 'Email code', exact: true }).click();
      await expect(page.getByRole('textbox', { name: 'Email for a sign-in code' })).toBeVisible();
    },
  },
  {
    name: '"Email code" panel, code step after a wrong code',
    who: null,
    open: async (page) => {
      await page.goto('/');
      await signin(page).getByRole('button', { name: 'Email code', exact: true }).click();
      const email = page.getByRole('textbox', { name: 'Email for a sign-in code' });
      await email.fill('ann@example.com');
      await email.press('Enter');
      const code = page.getByRole('textbox', { name: 'Sign-in code' });
      await expect(code).toBeVisible();
      // A first try can be lost while the step is still being drawn (brick-by-constraint D-105): try again, twice at most.
      let passes = 0;
      await expect(async () => {
        passes += 1;
        await code.fill('123456');
        await signin(page).getByRole('button', { name: 'Sign in', exact: true }).click();
        await expect(page.locator('.hw-signin-error')).toHaveText(/wrong/, { timeout: 3000 });
      }).toPass({ timeout: 10_000 });
      expect(passes).toBeLessThanOrEqual(2);
    },
  },
];

async function people(): Promise<void> {
  await rest.addUser(ADMIN.id, ADMIN.email);
  await rest.db.query('insert into platform.admins (user_id) values ($1)', [ADMIN.id]);
  await rest.addUser(ANN.id, ANN.email);
}

for (const theme of ['light', 'dark'] as const) {
  for (const width of [375, 1280]) {
    test(`AC-36 axe finds no serious or critical issue on the admin page, the signed-in workshop and the "Email code" panel's two steps, ${theme} theme, ${width} px`, async ({ browser, baseURL }) => {
      await people();
      const found: string[] = [];
      for (const s of SCREENS) {
        const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 640 ? 667 : 800 }, colorScheme: theme });
        const page = await ctx.newPage();
        await serveAuth(page, rest);
        await serveSignInLink(page);
        if (s.who) await signInAs(page, s.who);
        await s.open(page);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        for (const v of serious(await axe(page))) found.push(`${s.name}: ${v.id} ${v.nodes.join(' | ')}`);
        await ctx.close();
      }
      expect(found).toEqual([]);
    });
  }
}

test('AC-37 at 375 and 320 px the sign-in bar, the panel at its email and code steps, the person\'s panel with "Delete my account" open, the signed-in workshop and the admin page: nothing sideways, every control at least 44 by 44 px; the icons stay round', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  await people();
  const found: string[] = [];
  for (const [s, width] of SCREENS.flatMap((x) => [375, 320].map((w) => [x, w] as const))) {
    const ctx = await browser.newContext({ baseURL, viewport: { width, height: 667 } });
    const page = await ctx.newPage();
    await serveAuth(page, rest);
    await serveSignInLink(page);
    if (s.who) await signInAs(page, s.who);
    await s.open(page);
    const side = await sideways(page);
    if (side > 0) found.push(`${s.name} at ${width}: scrolls ${side} px sideways`);
    for (const c of await smallControls(page)) found.push(`${s.name} at ${width}: ${c}`);
    if (!s.who && s.name.includes('email step')) {
      for (const name of ['Sign in with Google', 'Email code']) {
        const box = (await signin(page).getByRole('button', { name, exact: true }).boundingBox())!;
        expect([box.width, box.height], name).toEqual([44, 44]);
      }
    }
    await ctx.close();
  }
  expect(found).toEqual([]);
});

test('the sign-in buttons keep Google\'s look at 44 px: same height for both, 14 px type on 20 px lines, the G 20 px (AC-10 with AC-37)', async ({ page }) => {
  await serveAuth(page, rest);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const look = (name: string) =>
    signin(page)
      .getByRole('button', { name, exact: true })
      .evaluate((el) => {
        const s = getComputedStyle(el);
        return { h: el.getBoundingClientRect().height, size: s.fontSize, line: s.lineHeight, pad: [s.paddingLeft, s.paddingRight] };
      });
  const g = await look('Sign in with Google');
  expect(g).toEqual({ h: 44, size: '14px', line: '20px', pad: ['12px', '12px'] });
  expect((await look('Email code')).h).toBe(44);
  expect(await signin(page).locator('.hw-g-light svg').evaluate((s) => [s.getBoundingClientRect().width, s.getBoundingClientRect().height])).toEqual([20, 20]);
  // The bar is one row at 375 px with the sign-in in it, as it was before it arrived (acceptance/m5.md, walk F).
  await page.setViewportSize({ width: 375, height: 667 });
  const bar = (await page.locator('header.top-bar').boundingBox())!;
  expect(bar.height).toBe(52);
});

test('AC-35 with every request outside the page\'s own origin failing: the game works in full; the account\'s list, Save, admin and the sign-in panel say an error; no page error', async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  const own = new URL(baseURL!).origin;
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', (route) => (new URL(route.request().url()).origin === own ? route.fallback() : route.abort('internetdisconnected')));
  await signInAs(page, ADMIN);
  await page.goto('/');
  // Signed in from the stored session, with the account unreachable.
  // supabase-js tries a failed read again a few times (about 7 s) before it gives up; meanwhile the list says it is loading.
  await expect(page.locator('.saved-loading')).toHaveText('Loading your saved arrangements...');
  await expect(page.locator('.saved-error')).toContainText('Could not load your saved arrangements. Try again.', { timeout: 20_000 });
  await btn(page, 'Reversed').click();
  await expect(page.locator('#count')).toHaveText('75 comparisons');
  await page.locator('.card[data-place="0"]').click();
  await page.locator('.card[data-place="19"]').click();
  await expect(page.locator('#count')).not.toHaveText('75 comparisons');
  await btn(page, 'Save').click();
  await expect(page.locator('#saved-status')).toHaveText('That did not save. Try again.');
  await page.goto('/#/adversary');
  await btn(page, 'Skip to the end').click();
  await expect(page.locator('#adv-count')).toHaveText('118 comparisons');
  await btn(page, 'Use these cards').click();
  await expect(page.locator('#count')).toHaveText('118 comparisons');
  await page.goto('/#/scale');
  await page.getByRole('slider', { name: 'Size' }).focus();
  await page.keyboard.press('End');
  await expect(page.locator('#ratio')).toHaveText('The adversary costs 28.0 times as much as sorted order.');
  await page.goto('/#/about');
  await page.locator('#spoiler summary').click();
  await btn(page, 'Show an arrangement that does it').click();
  await expect(page.locator('#count')).toHaveText('127 comparisons');
  await page.goto('/#/admin');
  await expect(page.locator('#admin-status')).toHaveText('Could not load the list.');
  await expect(btn(page, 'Try again')).toBeVisible();
  // Signed out, the sign-in panel says it cannot reach the service.
  await page.evaluate(() => localStorage.removeItem('sb-auth-auth-token'));
  await page.goto('/#/');
  await page.reload();
  await signin(page).getByRole('button', { name: 'Email code', exact: true }).click();
  const email = page.getByRole('textbox', { name: 'Email for a sign-in code' });
  await email.fill('ann@example.com');
  await email.press('Enter');
  await expect(signin(page).locator('.hw-signin-error, [role="status"], [role="alert"]').filter({ hasText: /reach|connection|try again/i }).first()).toBeVisible();
  for (const route of ['/#/', '/#/adversary', '/#/scale', '/#/about']) {
    await page.goto(route);
    expect(await page.locator('main').innerText(), route).not.toMatch(/Error\b|\bat \w+ \(|undefined|NaN/);
  }
  expect(errors).toEqual([]);
});

test('R5.2-1 an admin opening #/admin directly sees "Loading people..." while the account\'s module loads, never "Not found"; a module that cannot load says the list could not be loaded', async ({ page }) => {
  await people();
  await serveAuth(page, rest);
  await signInAs(page, ADMIN);
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/assets/account-boot-*.js', async (route) => {
    await held;
    await route.fallback();
  });
  const headings: string[] = [];
  await page.exposeFunction('wcwHeading', (h: string) => headings.push(h));
  await page.addInitScript(() => {
    new MutationObserver(() => {
      const h = document.querySelector('main h2')?.textContent;
      if (h) (window as unknown as { wcwHeading: (h: string) => void }).wcwHeading(h);
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });
  await page.goto('/#/admin');
  await expect(page.locator('#admin-status')).toHaveText('Loading people...');
  release();
  await expect(page.locator('.admin-table')).toBeVisible();
  expect(headings).not.toContain('Not found');
  // The module cannot be loaded at all.
  const other = await page.context().newPage();
  await other.route('**/assets/account-boot-*.js', (route) => route.abort('failed'));
  await other.goto('/#/admin');
  await expect(other.locator('#admin-status')).toHaveText('Could not load the list.');
  await expect(other.getByRole('button', { name: 'Try again', exact: true })).toBeVisible();
  await other.close();
});
