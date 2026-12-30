/**
 * Milestone 6 signed in, on the stand-in build (playwright.config.ts, project "stand-in"; D-60): the real sign-in
 * library and client, auth.hintwise.org answered by e2e/stand-in.ts and the Data API by a real Postgres holding
 * migration 0001. AC-42 (the Google button's values in each theme), AC-43 (every request to the sign-in and data
 * service and to Turnstile failing, and the sign-in module not loading), AC-55 (the state this build ships), AC-56 (the
 * panels at 320, 375 and 1280), AC-57 (guest records not saved after "Yes"), AC-58 ("Try again" and the focus, the
 * module's reload included), AC-40's signed-in states, and S3-5 (the layout shift with a stored session).
 */
import { expect, test, type Page, type Route } from '@playwright/test';
import { encodeNotebook } from '../src/core/link';
import { readFileSync } from 'node:fs';
import { axe, serious, setTheme, sideways } from './a11y';
import { FOOTER_FOUND, shiftsOf } from './shift';
import { DELETE_ACCOUNT_WORKS } from '../src/release';
import { CORS, person, SESSION_KEY, serve, sessionText, signInByCode, signInByStorage, world, type World } from './stand-in';

const KEY = 'nobody-said-that.progress';
/** The template's G, as src/lib/auth.ts's googleLogoSvg() writes it (that module imports the file as text, which Node cannot). */
const G = readFileSync('src/lib/google-g-light.svg', 'utf8').replace(/^<svg width="40" height="40" viewBox="0 0 40 40"/, '<svg width="20" height="20" viewBox="10 10 20 20" focusable="false" aria-hidden="true"');
let w: World;
test.beforeEach(async ({ context }) => {
  w = await world();
  await serve(context, w);
});

const main = (page: Page) => page.locator('main#app');
const slot = (page: Page) => page.locator('#signin');
const note = (page: Page) => page.locator('#account-note');
const count = (page: Page) => main(page).getByTestId('solved-count');
const line = (page: Page, n: number) => main(page).locator(`button.line[data-line="${n}"]`);
const hash = (page: Page, h: string) => page.evaluate((x) => (location.hash = x), h);
const active = (page: Page) => page.evaluate(() => {
  const e = document.activeElement as HTMLElement | null;
  return { tag: e?.tagName ?? null, text: (e?.textContent ?? '').trim(), testid: e?.getAttribute('data-testid') ?? null, ariaDisabled: e?.getAttribute('aria-disabled') ?? null, disabled: e?.hasAttribute('disabled') ?? false };
});
async function solve01(page: Page) {
  await line(page, 2).click();
  await main(page).getByRole('button', { name: 'Retrain', exact: true }).click();
  await expect(main(page).getByTestId('result-line')).toBeVisible();
}
/** Holds `record_solve` at the stand-in until released, then answers as `answer()` says (null: the stand-in's own answer). */
function heldRecord(answer: () => { status: number; body: unknown } | null) {
  const waiting: (() => void)[] = [];
  let holding = false;
  return {
    hold: () => void (holding = true),
    release: () => {
      holding = false;
      for (const go of waiting.splice(0)) go();
    },
    waiting: () => waiting.length,
    override: async (route: Route, path: string) => {
      if (path !== '/rest/v1/rpc/record_solve') return false;
      if (holding) await new Promise<void>((go) => waiting.push(go));
      const a = answer();
      if (!a) return false;
      await route.fulfill({ status: a.status, headers: CORS, json: a.body });
      return true;
    },
  };
}
const DOWN = { status: 503, body: { code: 'PGRST000', message: 'down' } };

test('AC-55: the build ships the notice: on #/data and in the panel, "Delete my account" with the sentence, no box or button, and no delete request', async ({ page }) => {
  // After D-77's flip the build ships state (b), whose steps are in e2e/m6-flipped.spec.ts (they run on both).
  test.skip(DELETE_ACCOUNT_WORKS, 'the shipped state is the control: e2e/m6-flipped.spec.ts');
  const a = await w.add(person('Ivy'));
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/#/data');
  await signInByStorage(page, a);
  await expect(main(page).getByTestId('account-solved')).toHaveText('Solved in your account: 0');
  const sentence = 'Deleting your account does not work in this app yet. You can delete it from another HintWise app, which also removes what this app keeps, or email support@hintwise.org.';
  for (const [i, place] of [main(page), slot(page)].entries()) {
    if (i === 1) await slot(page).locator('.hw-signin-person').click();
    const notice = place.getByTestId('delete-notice');
    await expect(notice).toBeVisible();
    await expect(notice.locator('.delete-notice-title')).toHaveText('Delete my account');
    await expect(notice).toContainText(sentence);
    await expect(notice.locator('input, button, form')).toHaveCount(0);
    await expect(place.locator('.hw-account-delete')).toHaveCount(0);
  }
  expect(await page.locator('body').innerText()).not.toContain('Check your connection');
  expect(w.seen.filter((s) => s.path.includes('delete-account'))).toEqual([]);
});

const ROUTES = ['#/', '#/case/01', '#/cases', '#/make', `#/p/${encodeNotebook('Penguins are', ['Owls are birds that fly at night.', 'Swifts are birds that fly for months.', 'Penguins are birds that swim.'])}`, '#/data', '#/admin', '#/how', '#/nowhere'];

for (const vp of [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 1280, height: 800 },
]) {
  test(`AC-56 at ${vp.width}: on every route the email-code panel and the person's panel are inside the screen, with their box, buttons and notice usable, and nothing scrolls sideways`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(vp);
    const inside = async (what: string, box: { x: number; width: number } | null) => {
      expect(box, what).not.toBeNull();
      expect(box!.x, `${what} left`).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width, `${what} right`).toBeLessThanOrEqual(vp.width);
    };
    await page.goto('/#/');
    for (const route of ROUTES) {
      await hash(page, route);
      await slot(page).getByRole('button', { name: 'Email code', exact: true }).click();
      const panel = slot(page).locator('.hw-signin-panel');
      await expect(panel).toBeVisible();
      await inside(`${route} email panel`, await panel.boundingBox());
      const email = panel.getByRole('textbox', { name: 'Email for a sign-in code', exact: true });
      const send = panel.getByRole('button', { name: 'Email me a sign-in code', exact: true });
      await inside(`${route} email box`, await email.boundingBox());
      await inside(`${route} send button`, await send.boundingBox());
      await email.fill('ivy@example.com');
      await expect(email).toHaveValue('ivy@example.com');
      await expect(send).toBeEnabled();
      expect(await sideways(page), route).toBe(0);
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
    }
    const a = await w.add(person('Ivy'));
    await signInByStorage(page, a);
    for (const route of ROUTES) {
      await hash(page, route);
      await slot(page).locator('.hw-signin-person').click();
      const panel = slot(page).locator('.hw-signin-panel');
      await expect(panel).toBeVisible();
      await inside(`${route} person panel`, await panel.boundingBox());
      // While AC-55's notice stands, it is the delete control: wholly inside, its mail link usable. After D-77's flip,
      // the control itself (its box and button are checked open in e2e/m6-flipped.spec.ts).
      if (DELETE_ACCOUNT_WORKS) await inside(`${route} control`, await panel.locator('details.hw-account-delete').boundingBox());
      else {
        const notice = panel.getByTestId('delete-notice');
        await inside(`${route} notice`, await notice.boundingBox());
        await expect(notice.getByRole('link', { name: 'support@hintwise.org' })).toHaveAttribute('href', 'mailto:support@hintwise.org');
      }
      await inside(`${route} sign out`, await slot(page).getByRole('button', { name: 'Sign out', exact: true }).boundingBox());
      expect(await sideways(page), route).toBe(0);
      await page.keyboard.press('Escape');
    }
  });
}

test('AC-57: a merge that fails says how many cases are not in the account yet, again after a reload; "Try again" then saves them and the list shows them', async ({ page }) => {
  const a = await w.add(person('Jon'));
  let fail = true;
  w.override = heldRecord(() => (fail ? DOWN : null)).override;
  await page.goto('/#/cases');
  await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ solves: { '01': { lines: 1, tries: 2 }, '07': { lines: 2, tries: 1 } } })), KEY);
  await signInByCode(page, w, a);
  await note(page).getByRole('button', { name: 'Yes', exact: true }).click();
  const message = '2 cases from this browser are not in your account yet. If you press Sign out before they are saved, they are deleted.';
  await expect(note(page)).toContainText(message);
  await expect(count(page)).toHaveText('Solved 0 of 24');
  await page.reload();
  await expect(note(page)).toContainText(message);
  await expect(note(page).getByRole('button', { name: 'Try again', exact: true })).toBeVisible();
  fail = false;
  await note(page).getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(note(page)).toBeEmpty();
  await expect(count(page)).toHaveText('Solved 2 of 24');
  expect(await w.solves(a)).toEqual([
    { case_id: '01', lines: 1, tries: 2 },
    { case_id: '07', lines: 2, tries: 1 },
  ]);
  await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), KEY)).toBeNull();
});

test('AC-58: "Try again" pressed with Enter keeps the focus, unavailable with aria-disabled while it saves; after a failure it is pressed again; on success the focus is on the result line', async ({ page }) => {
  const a = await w.add(person('Kay'));
  let answer: typeof DOWN | null = DOWN;
  const held = heldRecord(() => answer);
  w.override = held.override;
  await page.goto('/#/case/01');
  await signInByStorage(page, a);
  await solve01(page);
  const status = main(page).getByTestId('save-status');
  await expect(status).toContainText('Not saved to your account.');
  const again = status.getByRole('button', { name: 'Try again', exact: true });
  await again.focus();
  held.hold();
  await page.keyboard.press('Enter');
  await expect.poll(() => held.waiting()).toBe(1);
  expect(await active(page)).toMatchObject({ tag: 'BUTTON', text: 'Try again', ariaDisabled: 'true', disabled: false });
  // A further press does nothing while it saves.
  await page.keyboard.press('Enter');
  expect(w.calls('record_solve')).toBe(2);
  held.release();
  await expect(again).not.toHaveAttribute('aria-disabled', 'true');
  expect(await active(page)).toMatchObject({ tag: 'BUTTON', text: 'Try again', ariaDisabled: null });
  await expect(status).toContainText('Not saved to your account.');
  answer = null;
  await page.keyboard.press('Enter');
  await expect(status).toBeEmpty();
  expect(await active(page)).toMatchObject({ testid: 'result-line' });
  expect(await w.solves(a)).toEqual([{ case_id: '01', lines: 1, tries: 1 }]);
});

test('AC-58: when "Try again" loads the sign-in module again, the focus stays on it while it loads, after it fails, and moves to the result line once saved', async ({ page }) => {
  const a = await w.add(person('Lou'));
  await page.goto('/#/case/01');
  await page.locator('#signin .hw-signin-google').waitFor({ state: 'attached' });
  await page.evaluate(([k, s]) => localStorage.setItem(k, s), [SESSION_KEY, sessionText(a)] as const);
  let lost = true;
  /** Requests for the sign-in chunk: the load, the solve's own retry, then each "Try again". */
  let loads = 0;
  await page.route(/\/assets\/signin-[^/]*\.js$/, (r) => (loads++, lost ? r.abort('failed') : r.continue()));
  await page.reload();
  await expect(slot(page).getByTestId('signin-failed')).toContainText('Sign-in did not load.');
  await solve01(page);
  const status = main(page).getByTestId('save-status');
  await expect(status).toContainText('Not saved to your account.');
  const again = status.getByRole('button', { name: 'Try again', exact: true });
  await again.focus();
  await page.keyboard.press('Enter');
  // While the module is asked for again, the button keeps the focus, unavailable; when that load fails, it is available.
  expect(await active(page)).toMatchObject({ tag: 'BUTTON', text: 'Try again', disabled: false });
  await expect.poll(() => loads).toBeGreaterThanOrEqual(3);
  await expect(again).not.toHaveAttribute('aria-disabled', 'true');
  await expect(status).toContainText('If this keeps happening, reload the page.');
  expect(await active(page)).toMatchObject({ tag: 'BUTTON', text: 'Try again', ariaDisabled: null, disabled: false });
  lost = false;
  await page.keyboard.press('Enter');
  await expect(status).toBeEmpty();
  expect(await active(page)).toMatchObject({ testid: 'result-line' });
  await expect(slot(page).locator('.hw-signin-person')).toBeVisible();
  expect(await w.solves(a)).toEqual([{ case_id: '01', lines: 1, tries: 1 }]);
});

test('AC-43: with every request to the sign-in and data service and to Turnstile failing, case 01 still plays to "solved", signed out and with a stored session', async ({ page }) => {
  const a = await w.add(person('Max'));
  await page.route('https://auth.hintwise.org/**', (r) => r.abort('failed'));
  await page.route('https://challenges.cloudflare.com/**', (r) => r.abort('failed'));
  await page.goto('/#/case/01');
  await solve01(page);
  await expect(main(page).getByTestId('result-line')).toHaveText('You crossed out 1. Best possible: 1. Tries: 1. Perfect.');
  await page.evaluate(([k, s]) => localStorage.setItem(k, s), [SESSION_KEY, sessionText(a)] as const);
  await page.reload();
  await solve01(page);
  await expect(main(page).getByTestId('result-line')).toHaveText('You crossed out 1. Best possible: 1. Tries: 1. Perfect.');
  // The home page too, whatever the account answers.
  await page.goto('/#/');
  await expect(main(page).getByTestId('sentence')).toBeVisible({ timeout: 20_000 });
});

test('AC-43: when the sign-in module does not load, the top bar says "Sign-in did not load." with "Try again", which loads it; pressed with Enter, the focus then moves to the first sign-in button', async ({ page }) => {
  let lost = true;
  await page.route(/\/assets\/signin-[^/]*\.js$/, (r) => (lost ? r.abort('failed') : r.continue()));
  await page.goto('/#/case/01');
  const failed = slot(page).getByTestId('signin-failed');
  await expect(failed).toHaveText('Sign-in did not load. Try again');
  await solve01(page);
  lost = false;
  const again = failed.getByRole('button', { name: 'Try again', exact: true });
  await again.focus();
  await page.keyboard.press('Enter');
  const google = slot(page).getByRole('button', { name: 'Sign in with Google', exact: true });
  await expect(google).toBeVisible();
  await expect(failed).toHaveCount(0);
  // D-80, R6.1-2 (a): the template draws its buttons once the library answers; the focus follows them, not the page's start.
  await expect(google).toBeFocused();
});

for (const width of [375, 1280]) {
  test(`AC-42 at ${width}: the Google button keeps its text, its unmodified G and Google's Light values on a light page and Dark values on a dark one; the two buttons are separate, at the right of the bar`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/#/');
    const google = slot(page).locator('.hw-signin-google');
    const email = slot(page).getByRole('button', { name: 'Email code', exact: true });
    await expect(google).toBeVisible();
    for (const [theme, fill, stroke, text] of [
      ['light', 'rgb(255, 255, 255)', 'rgb(116, 119, 117)', 'rgb(31, 31, 31)'],
      ['dark', 'rgb(19, 19, 20)', 'rgb(142, 145, 143)', 'rgb(227, 227, 227)'],
    ] as const) {
      await setTheme(page, theme);
      const look = await google.evaluate((b) => {
        const s = getComputedStyle(b);
        const square = b.querySelector('svg > path') as SVGPathElement;
        return { bg: s.backgroundColor, border: s.borderTopColor, color: s.color, square: getComputedStyle(square).fill, label: b.querySelector('.hw-signin-label')?.textContent, name: b.getAttribute('aria-label') ?? b.textContent };
      });
      expect(look).toMatchObject({ bg: fill, border: stroke, color: text, square: fill, label: 'Sign in with Google' });
      // The G as the template ships it, but for the square behind it, which takes the button's fill.
      expect(await google.locator('.hw-signin-google-logo').evaluate((e, g) => {
        const t = document.createElement('span');
        t.innerHTML = g;
        return e.innerHTML === t.innerHTML;
      }, G)).toBe(true);
      const g = (await google.boundingBox())!;
      const e = (await email.boundingBox())!;
      const toggle = (await page.locator('hw-theme-toggle').boundingBox())!;
      expect(e.x).toBeGreaterThan(g.x + g.width);
      expect(g.x).toBeGreaterThanOrEqual(toggle.x + toggle.width);
      expect(e.x + e.width).toBeLessThanOrEqual(width);
    }
  });
}

test('AC-40 signed in, at 375 and 1280 in both themes: no serious or critical violation and no sideways scroll in the question, the unsaved message, #/data and its confirmation, the person\'s panel, #/admin with people, and AC-33\'s error states', async ({ page }) => {
  test.setTimeout(180_000);
  const a = await w.add(person('Nia'));
  const b = await w.add(person('Oli'));
  await w.admin(a);
  await w.rest.su(`insert into app_nobody_said_that.solves (user_id, case_id, lines, tries) values ($1, '05', 1, 2)`, [b.id]);
  let failRecord = false;
  let failReads = false;
  w.override = async (route, path) => {
    if (path === '/rest/v1/rpc/record_solve' && failRecord) return void (await route.fulfill({ status: 503, headers: CORS, json: DOWN.body })), true;
    if (path === '/rest/v1/solves' && route.request().method() === 'GET' && failReads) return void (await route.fulfill({ status: 400, headers: CORS, json: { code: 'XX', message: 'down' } })), true;
    return false;
  };
  const found: string[] = [];
  const scan = async (name: string) => {
    for (const v of serious(await axe(page))) found.push(`${name}: ${v.id} (${v.impact}) ${v.nodes.join(' | ')}`);
    const side = await sideways(page);
    if (side > 0) found.push(`${name}: scrolls sideways by ${side}px`);
  };
  for (const width of [375, 1280]) {
    for (const theme of ['light', 'dark'] as const) {
      const tag = `${width} ${theme}`;
      await page.setViewportSize({ width, height: width < 640 ? 667 : 800 });
      await page.goto('/#/cases');
      await page.evaluate(() => localStorage.clear());
      await setTheme(page, theme);
      await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ solves: { '02': { lines: 1, tries: 1 } } })), KEY);
      await signInByStorage(page, a);
      await expect(note(page).getByRole('button', { name: 'Yes', exact: true })).toBeVisible();
      await scan(`${tag} the question`);
      failRecord = true;
      await note(page).getByRole('button', { name: 'Yes', exact: true }).click();
      await expect(note(page)).toContainText('1 case from this browser is not in your account yet.');
      await scan(`${tag} the unsaved message`);
      await hash(page, '#/case/01');
      await solve01(page);
      await expect(main(page).getByTestId('save-status')).toContainText('Not saved to your account.');
      await scan(`${tag} Not saved`);
      failRecord = false;
      await note(page).getByRole('button', { name: 'Try again', exact: true }).click();
      await expect(note(page)).toBeEmpty();
      await hash(page, '#/data');
      await expect(main(page).getByTestId('account-solved')).toBeVisible();
      await scan(`${tag} #/data signed in`);
      await main(page).getByRole('button', { name: 'Delete my progress', exact: true }).click();
      await expect(main(page).getByTestId('confirm')).toBeVisible();
      await scan(`${tag} #/data's confirmation`);
      await main(page).getByRole('button', { name: 'Cancel', exact: true }).click();
      await slot(page).locator('.hw-signin-person').click();
      await expect(slot(page).locator('.hw-signin-panel')).toBeVisible();
      await scan(`${tag} the person's panel`);
      await page.keyboard.press('Escape');
      await hash(page, '#/admin');
      await expect(main(page).getByTestId('people')).toBeVisible();
      await scan(`${tag} #/admin with people`);
      failReads = true;
      await hash(page, '#/');
      await page.reload();
      await expect(main(page).getByTestId('case-note')).toContainText('Could not load your progress.');
      await scan(`${tag} the home page's error`);
      await hash(page, '#/cases');
      await expect(main(page).getByTestId('account-state')).toContainText('Could not load your progress.');
      await scan(`${tag} the list's error`);
      failReads = false;
      await main(page).getByRole('button', { name: 'Try again', exact: true }).click();
      await expect(count(page)).toBeVisible();
      await slot(page).locator('.hw-signin-signout').click();
      await expect(slot(page).getByRole('button', { name: 'Sign in with Google', exact: true })).toBeVisible();
    }
  }
  expect(found).toEqual([]);
});

test('S3-5, AC-41: with a stored session, the home page\'s layout shift is at most 0.1 with the scripts held until the first paint and the footer injected', async ({ page }) => {
  test.skip(!FOOTER_FOUND, 'the deploy\'s footer script is in the monorepo only');
  const a = await w.add(person('Pia'));
  await w.rest.su(`insert into app_nobody_said_that.solves (user_id, case_id, lines, tries) values ($1, '01', 1, 1)`, [a.id]);
  await page.setViewportSize({ width: 412, height: 823 });
  await page.goto('/#/cases');
  await page.locator('#signin .hw-signin-google').waitFor({ state: 'attached' });
  await page.evaluate(([k, s]) => localStorage.setItem(k, s), [SESSION_KEY, sessionText(a)] as const);
  const { total, entries } = await shiftsOf(page, '/#/', async (p) => {
    await expect(main(p).locator('.case-label')).toHaveText('Case 2');
    await expect(slot(p).locator('.hw-signin-person')).toBeVisible();
  });
  test.info().annotations.push({ type: 'cls', description: JSON.stringify({ total, entries }) });
  expect(total, JSON.stringify(entries)).toBeLessThanOrEqual(0.1);
});

test('R5.3-3: a Google sign-in that is refused comes back to the case the person was on, signed out, with no error in the address', async ({ page }) => {
  w.override = async (route, path) => {
    if (path !== '/auth/v1/authorize') return false;
    const to = new URL(route.request().url()).searchParams.get('redirect_to');
    const error = 'error=access_denied&error_code=bad_oauth_callback&error_description=The+user+denied+access';
    await route.fulfill({ status: 302, headers: { location: `${to}?${error}#${error}` } });
    return true;
  };
  await page.goto('/#/case/07');
  await expect(main(page).locator('.case-label')).toHaveText('Case 7');
  await slot(page).getByRole('button', { name: 'Sign in with Google', exact: true }).click();
  await page.waitForURL(/#\/case\/07$/);
  await expect(main(page).locator('.case-label')).toHaveText('Case 7');
  await expect(slot(page).getByRole('button', { name: 'Sign in with Google', exact: true })).toBeVisible();
  expect(page.url()).not.toMatch(/error/);
  expect(await page.evaluate(() => sessionStorage.getItem('nobody-said-that.return-to'))).toBeNull();
});

for (const solved of [true, false]) {
  test(`R6.2-1: on the home page, the person known and the read of their records failed, "Try again" ${solved ? 'with case 01 solved there takes the error line away once the read works, and keeps the result' : 'with nothing solved draws the first unsolved case (the nearest case)'}`, async ({ page }) => {
    const a = await w.add(person('Pia'));
    await w.rest.su("insert into app_nobody_said_that.solves (user_id, case_id, lines, tries) values ($1, '05', 1, 1)", [a.id]);
    let down = true;
    const reads = () => w.seen.filter((s) => s.path === '/rest/v1/solves' && s.method === 'GET').length;
    w.override = async (route, path) => {
      if (path !== '/rest/v1/solves' || route.request().method() !== 'GET' || !down) return false;
      await route.fulfill({ status: 400, headers: CORS, json: { code: 'XX000', message: 'down' } });
      return true;
    };
    await page.goto('/#/');
    await signInByStorage(page, a);
    const errorLine = main(page).getByTestId('case-note');
    await expect(errorLine).toHaveText('Could not load your progress. Try again', { timeout: 15_000 });
    if (solved) {
      await solve01(page);
      await expect.poll(() => w.calls('record_solve')).toBe(1);
    }
    down = false;
    const before = reads();
    const again = errorLine.getByRole('button', { name: 'Try again', exact: true });
    await again.focus();
    await page.keyboard.press('Enter');
    await expect.poll(reads).toBeGreaterThan(before);
    await expect(errorLine).toHaveCount(0);
    if (solved) {
      await expect(main(page).locator('.case-label')).toHaveText('Case 1');
      await expect(main(page).getByTestId('result-line')).toHaveText('You crossed out 1. Best possible: 1. Tries: 1. Perfect.');
      expect(await active(page)).toMatchObject({ tag: 'H1' });
      expect(await w.solves(a)).toEqual([
        { case_id: '01', lines: 1, tries: 1 },
        { case_id: '05', lines: 1, tries: 1 },
      ]);
      // The page has the account's records: the list shows both.
      await hash(page, '#/cases');
      await expect(count(page)).toHaveText('Solved 2 of 24');
    } else {
      await expect(main(page).locator('.case-label')).toHaveText('Case 1');
      await expect(main(page).getByTestId('result-line')).not.toContainText('You crossed out');
    }
  });
}

test('R6.2-2: after the bar\'s "Try again", a click on the page\'s text, then a return to the tab and another tab\'s auth event, leave the focus and the scroll where they were', async ({ page }) => {
  const a = await w.add(person('Ned'));
  await page.setViewportSize({ width: 375, height: 667 });
  let lost = true;
  await page.route(/\/assets\/signin-[^/]*\.js$/, (r) => (lost ? r.abort('failed') : r.continue()));
  await page.goto('/#/how');
  await page.evaluate(([k, s]) => localStorage.setItem(k, s), [SESSION_KEY, sessionText(a)] as const);
  await page.reload();
  const failed = slot(page).getByTestId('signin-failed');
  await expect(failed).toContainText('Sign-in did not load.');
  lost = false;
  await failed.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(slot(page).locator('.hw-signin-person')).toBeVisible();
  await expect.poll(async () => (await active(page)).tag).toBe('BUTTON');
  const p = main(page).locator('p').nth(3);
  await p.scrollIntoViewIfNeeded();
  await p.click();
  await page.mouse.wheel(0, 2000);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(300);
  const y = await page.evaluate(() => scrollY);
  expect(await active(page)).toMatchObject({ tag: 'BODY' });
  // A return to the tab: the library sends SIGNED_IN again, and the template draws the bar again.
  await page.evaluate(() => {
    const w = window as unknown as { draws: number };
    w.draws = 0;
    new MutationObserver(() => void w.draws++).observe(document.getElementById('signin')!, { childList: true, subtree: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  // Another tab's event too, which the library hands on as an auth event: the template draws the bar again.
  await page.evaluate(async ([k, s]) => {
    const listen = new BroadcastChannel(k);
    const heard = new Promise<void>((r) => listen.addEventListener('message', () => r()));
    const send = new BroadcastChannel(k);
    send.postMessage({ event: 'SIGNED_IN', session: JSON.parse(s) });
    await heard;
    listen.close();
    send.close();
  }, [SESSION_KEY, sessionText(a)] as const);
  // The template's draw has come (without it this step would prove nothing), and the watch, had it still run, has acted.
  await expect.poll(() => page.evaluate(() => (window as unknown as { draws: number }).draws)).toBeGreaterThan(0);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  expect(await active(page)).toMatchObject({ tag: 'BODY' });
  expect(await page.evaluate(() => scrollY)).toBe(y);
});

for (const then of ['fails again', 'works'] as const) {
  test(`AC-57 after a "Delete my progress" that failed: "Try again" held keeps the message with its count and the focus on "Try again"; the send ${then}`, async ({ page }) => {
    const a = await w.add(person('Kim'));
    let fail = true;
    const held = heldRecord(() => (fail ? DOWN : null));
    w.override = async (route, path) => {
      if (path === '/rest/v1/solves' && route.request().method() === 'DELETE') {
        await route.fulfill({ status: DOWN.status, headers: CORS, json: DOWN.body });
        return true;
      }
      return held.override(route, path);
    };
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/#/data');
    await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ solves: { '01': { lines: 1, tries: 2 }, '07': { lines: 2, tries: 1 } } })), KEY);
    await signInByCode(page, w, a);
    await note(page).getByRole('button', { name: 'Yes', exact: true }).click();
    const message = '2 cases from this browser are not in your account yet.';
    await expect(note(page)).toContainText(message);
    await main(page).getByRole('button', { name: 'Delete my progress', exact: true }).click();
    await main(page).getByRole('button', { name: 'Yes, delete my progress', exact: true }).click();
    await expect(main(page).getByTestId('data-status')).toHaveText('Could not delete your progress. Try again.');
    await expect(note(page)).toContainText(message);
    const again = note(page).getByRole('button', { name: 'Try again', exact: true });
    await again.focus();
    held.hold();
    fail = then === 'fails again';
    const calls = w.calls('record_solve');
    await page.keyboard.press('Enter');
    await expect.poll(() => held.waiting()).toBe(1);
    expect(w.calls('record_solve')).toBe(calls + 1);
    await expect(note(page)).toContainText(message);
    expect(await active(page)).toMatchObject({ tag: 'BUTTON', text: 'Try again', ariaDisabled: 'true' });
    held.release();
    if (then === 'fails again') {
      await expect(again).not.toHaveAttribute('aria-disabled', 'true');
      await expect(note(page)).toContainText(message);
      expect(await active(page)).toMatchObject({ tag: 'BUTTON', text: 'Try again', ariaDisabled: null });
      expect(await w.solves(a)).toEqual([]);
    } else {
      await expect(note(page)).toBeEmpty();
      await expect(main(page).getByTestId('account-solved')).toHaveText('Solved in your account: 2');
      expect((await w.solves(a)).map((r) => r.case_id)).toEqual(['01', '07']);
    }
  });
}

test('R6.2-3: a save answered while "Delete my progress" ran is shown when the deletion fails', async ({ page }) => {
  const a = await w.add(person('Uma'));
  let fail = true;
  const held = heldRecord(() => (fail ? DOWN : null));
  w.override = async (route, path) => {
    if (path === '/rest/v1/solves' && route.request().method() === 'DELETE') {
      await route.fulfill({ status: DOWN.status, headers: CORS, json: DOWN.body });
      return true;
    }
    return held.override(route, path);
  };
  await page.goto('/#/data');
  await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ solves: { '01': { lines: 1, tries: 2 }, '07': { lines: 2, tries: 1 } } })), KEY);
  await signInByCode(page, w, a);
  await note(page).getByRole('button', { name: 'Yes', exact: true }).click();
  await expect(note(page)).toContainText('2 cases from this browser are not in your account yet.');
  fail = false;
  held.hold();
  await note(page).getByRole('button', { name: 'Try again', exact: true }).click();
  await expect.poll(() => held.waiting()).toBe(1);
  await main(page).getByRole('button', { name: 'Delete my progress', exact: true }).click();
  await main(page).getByRole('button', { name: 'Yes, delete my progress', exact: true }).click();
  held.release();
  await expect(main(page).getByTestId('data-status')).toHaveText('Could not delete your progress. Try again.');
  expect((await w.solves(a)).map((r) => r.case_id)).toEqual(['01']);
  await expect(main(page).getByTestId('account-solved')).toHaveText('Solved in your account: 1');
  await expect(note(page)).toContainText('1 case from this browser is not in your account yet.');
  await hash(page, '#/cases');
  await expect(count(page)).toHaveText('Solved 1 of 24');
});

test('AC-57, "Yes" pressed with Enter and the send failing at once: the focus that was on "Yes" is on "Try again" when the message comes (observation 1)', async ({ page }) => {
  const a = await w.add(person('Oli'));
  w.override = heldRecord(() => DOWN).override;
  await page.goto('/#/cases');
  await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ solves: { '01': { lines: 1, tries: 2 }, '07': { lines: 2, tries: 1 } } })), KEY);
  await signInByCode(page, w, a);
  await note(page).getByRole('button', { name: 'Yes', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(note(page)).toContainText('2 cases from this browser are not in your account yet.');
  await expect.poll(async () => (await active(page)).text).toBe('Try again');
  expect(await active(page)).toMatchObject({ tag: 'BUTTON', testid: 'unsaved-retry', ariaDisabled: null });
});
