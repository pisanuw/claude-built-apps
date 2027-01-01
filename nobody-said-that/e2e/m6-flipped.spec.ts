/**
 * The state D-77's flip ships (AC-55 (b), AC-56; R6.1-4), on `dist-flipped`: the stand-in build with
 * `DELETE_ACCOUNT_WORKS = true` (e2e/flipped.vite.config.ts), served in place of the page's files, with the same
 * stand-in for auth.hintwise.org and the Data API (project "stand-in"). These steps run whatever the shipped value is,
 * so the flip changes one line and its criteria have been run in a browser before it. Also R5.1-6's farewell, which
 * needs the working control. Waits on conditions only.
 */
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { encodeNotebook } from '../src/core/link';
import { axe, serious, sideways } from './a11y';
import { CORS, person, serve, signInByStorage, world, type World } from './stand-in';

const FLIPPED = path.resolve('dist-flipped');
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.map': 'application/json' };

let w: World;
test.beforeEach(async ({ context, baseURL }) => {
  w = await world();
  await serve(context, w);
  await serveFlipped(context, new URL(baseURL!).origin);
});

/** The page's own files from the flipped build. */
async function serveFlipped(context: BrowserContext, origin: string): Promise<void> {
  await context.route(`${origin}/**`, (route) => {
    const url = new URL(route.request().url());
    const file = path.join(FLIPPED, url.pathname === '/' ? 'index.html' : url.pathname);
    if (!file.startsWith(FLIPPED) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: 'not found' });
    return route.fulfill({ status: 200, contentType: TYPES[path.extname(file)] ?? 'application/octet-stream', body: fs.readFileSync(file) });
  });
}

const main = (page: Page) => page.locator('main#app');
const slot = (page: Page) => page.locator('#signin');
const hash = (page: Page, h: string) => page.evaluate((x) => (location.hash = x), h);
const deleteRequests = () => w.seen.filter((s) => s.path === '/functions/v1/delete-account');

test('AC-55 (b): after the flip, #/data and the panel hold the template\'s "Delete my account" control, and no notice; nothing is sent before a confirmed press', async ({ page }) => {
  const a = await w.add(person('Ola'));
  await page.goto('/#/data');
  await signInByStorage(page, a);
  await expect(main(page).getByTestId('account-solved')).toHaveText('Solved in your account: 0');
  for (const [i, place] of [main(page), slot(page)].entries()) {
    if (i === 1) await slot(page).locator('.hw-signin-person').click();
    const control = place.locator('details.hw-account-delete');
    await expect(control).toHaveCount(1);
    await expect(control.locator('summary')).toHaveText('Delete my account');
    await expect(place.getByTestId('delete-notice')).toHaveCount(0);
  }
  expect(await page.locator('body').innerText()).not.toContain('does not work in this app yet');
  expect(deleteRequests()).toEqual([]);
});

const ROUTES = ['#/', '#/case/01', '#/cases', '#/make', `#/p/${encodeNotebook('Penguins are', ['Owls are birds that fly at night.', 'Swifts are birds that fly for months.', 'Penguins are birds that swim.'])}`, '#/data', '#/admin', '#/how', '#/nowhere'];

for (const vp of [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 1280, height: 800 },
]) {
  test(`AC-56 (b) at ${vp.width}: on every route the person's panel with "Delete my account" open is inside the screen; its box takes DELETE and its button becomes available; nothing scrolls sideways`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(vp);
    const inside = async (what: string, box: { x: number; width: number } | null) => {
      expect(box, what).not.toBeNull();
      expect(box!.x, `${what} left`).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width, `${what} right`).toBeLessThanOrEqual(vp.width);
    };
    const a = await w.add(person('Pia'));
    await page.goto('/#/');
    await signInByStorage(page, a);
    for (const route of ROUTES) {
      await hash(page, route);
      await slot(page).locator('.hw-signin-person').click();
      const panel = slot(page).locator('.hw-signin-panel');
      await expect(panel).toBeVisible();
      const control = panel.locator('details.hw-account-delete');
      // The panel keeps its control between openings, open or closed as it was left.
      if (!(await control.evaluate((d) => (d as HTMLDetailsElement).open))) await control.locator('summary').click();
      await expect(control).toHaveAttribute('open', '');
      const box = control.getByRole('textbox');
      const go = control.getByRole('button', { name: 'Delete my account', exact: true });
      await expect(go).toBeDisabled();
      await inside(`${route} person panel`, await panel.boundingBox());
      await inside(`${route} control`, await control.boundingBox());
      await inside(`${route} box`, await box.boundingBox());
      await inside(`${route} button`, await go.boundingBox());
      // RD.1-3: the box and the button also stay inside the panel's own edge, not only the screen's.
      const edge = await panel.evaluate((el) => el.getBoundingClientRect().right);
      for (const [what, el] of [['box', box], ['button', go]] as const) {
        expect(await el.evaluate((e) => e.getBoundingClientRect().right), `${route} ${what}, the panel's edge`).toBeLessThanOrEqual(edge);
      }
      await box.fill('DELETE');
      await expect(go).toBeEnabled();
      expect(await sideways(page), route).toBe(0);
      if (route === '#/data') expect(serious(await axe(page)), route).toEqual([]);
      await box.fill('');
      await page.keyboard.press('Escape');
    }
    expect(deleteRequests()).toEqual([]);
  });
}

test('R5.1-6 after the flip: "Delete my account" on #/data sends one request; the signed-out page says the message at once, and a later visit does not', async ({ page }) => {
  const a = await w.add(person('Uma'));
  w.override = (route, p) => {
    if (p !== '/functions/v1/delete-account') return false;
    void route.fulfill({ headers: CORS, json: { status: 'deleted', message: 'Your account is deleted.' } });
    return true;
  };
  await page.goto('/#/data');
  await signInByStorage(page, a);
  await expect(main(page).getByTestId('account-solved')).toHaveText('Solved in your account: 0');
  const control = main(page).locator('details.hw-account-delete');
  await control.locator('summary').click();
  await control.getByRole('textbox').fill('DELETE');
  await control.getByRole('button', { name: 'Delete my account', exact: true }).click();
  await expect(slot(page).getByRole('button', { name: 'Sign in with Google', exact: true })).toBeVisible();
  await expect(main(page).getByTestId('device-solved')).toHaveText('Solved on this device: 0');
  await expect(main(page).getByTestId('data-status')).toHaveText('Your account is deleted.');
  expect(deleteRequests()).toHaveLength(1);
  await expect(page.getByTestId('delete-notice')).toHaveCount(0);
  await hash(page, '#/cases');
  await hash(page, '#/data');
  await expect(main(page).getByTestId('device-solved')).toBeVisible();
  await expect(main(page).getByTestId('data-status')).toHaveText('');
});
