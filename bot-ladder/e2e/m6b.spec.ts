import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { axe, serious, sideways, smallControls } from './a11y';

/**
 * Milestone 6, part m6b, on the preview build (no sign-in, no network):
 * - AC-16: the page and its worker under the policy of dist/_headers, as Netlify serves it, with the deploy's footer
 *   added as the deploy adds it: a match runs, the footer is styled, the theme switch works, no policy violation;
 * - AC-96: the tick-3 bot's two dropped commands in the console, and none for a bot with no bad command;
 * - AC-75: leaving the editor by keyboard (Escape, then Tab) with its hint, the viewer's controls and live region in
 *   an accessibility snapshot, and axe in both themes on the pages that need no sign-in;
 * - AC-76: at 375 px, the editor and the viewer (and /docs) do not scroll sideways and their controls are 44 px.
 */
const editor = (page: Page) => page.locator('#bot-source');
const runBtn = (page: Page) => page.getByRole('button', { name: 'Run', exact: true });
const result = (page: Page) => page.locator('#result');

const TICK3 = `function onTick(view, api) {
  if (view.tick === 3) {
    api.train(view.buildings[0].id, "brute");
    api.move(999999, 1, 1);
  }
}`;

async function runWith(page: Page, source: string, opponent = 'idle') {
  await editor(page).fill(source);
  await page.locator('#opponent').selectOption(opponent);
  await runBtn(page).click();
  await expect(result(page)).toContainText(/wins|draw/, { timeout: 30_000 });
}

/** The policy Netlify serves on every path (scripts/csp.ts wrote it at the end of the build). */
function policy(): string {
  const m = /Content-Security-Policy: (.+)/.exec(readFileSync('dist/_headers', 'utf8'));
  if (!m) throw new Error('dist/_headers holds no policy');
  return m[1].trim();
}

test('AC-16: under the policy, with the footer the deploy adds, a match runs, the footer is styled, the theme switch works, and nothing is refused', async ({ page, context, baseURL }) => {
  const csp = policy();
  expect(csp).toContain("'wasm-unsafe-eval'");
  expect(csp).not.toMatch(/(^|\s)'unsafe-eval'/);
  expect(csp).not.toContain("'unsafe-inline'");
  expect(csp).toContain("worker-src 'self'");
  const { injectFooter, FOOTER_STYLE_CSP } = (await import(new URL('../../scripts/site-footer.mjs', import.meta.url).href)) as { injectFooter: (h: string, app: string) => string; FOOTER_STYLE_CSP: string };
  expect(csp).toContain(FOOTER_STYLE_CSP);
  const served: string[] = [];
  await context.route(`${baseURL}/**`, async (route) => {
    const r = await route.fetch();
    const url = new URL(route.request().url());
    const html = (r.headers()['content-type'] ?? '').includes('text/html');
    served.push(url.pathname);
    const body = html ? injectFooter(await r.text(), 'bot-ladder') : await r.body();
    await route.fulfill({ response: r, body, headers: { ...r.headers(), 'content-security-policy': csp } });
  });
  const refused: string[] = [];
  page.on('console', (m) => {
    if (/content security policy|content-security-policy|refused to/i.test(m.text())) refused.push(m.text());
  });
  page.on('pageerror', (e) => refused.push(`pageerror: ${e.message}`));
  await page.addInitScript(() => {
    const w = window as unknown as { __csp: string[] };
    w.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => w.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await runWith(page, await editor(page).inputValue(), 'rusher');
  await expect(page.locator('canvas.viewer-canvas')).toBeVisible();
  // The worker's script came through the route too, so it ran under the same policy.
  expect(served.some((p) => /match\.worker[^/]*\.js$/.test(p))).toBe(true);
  expect(served.some((p) => p.endsWith('.wasm'))).toBe(true);
  // The footer's style applied: centred text in its shadow root.
  const align = await page.locator('site-footer aside').evaluate((a) => getComputedStyle(a).textAlign);
  expect(align).toBe('center');
  // The theme switch.
  const before = await page.evaluate(() => document.documentElement.dataset.theme);
  await page.locator('header hw-theme-toggle').locator('button').click();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).not.toBe(before);
  // The sign-in panel's styles are a <style> block by hash; on the preview there is no sign-in, so the docs page,
  // whose table and lists use the page's own stylesheet, is the last page looked at.
  await page.goto('/#/docs');
  await expect(page.locator('#docs-heading')).toBeVisible();
  const events = await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp);
  expect([...refused, ...events]).toEqual([]);
});

test('R6b.1-7: a page of another origin that frames the app under the policy shows nothing of it; without the policy it would', async ({ page, context, baseURL }) => {
  const csp = policy();
  expect(csp).toContain("frame-ancestors 'none'");
  const OTHER = 'https://framer.example';
  await context.route(`${OTHER}/**`, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: `<!doctype html><title>Other</title><iframe id="f" src="${baseURL}/" width="800" height="600"></iframe>` }));
  let withPolicy = true;
  await context.route(`${baseURL}/**`, async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, headers: withPolicy ? { ...r.headers(), 'content-security-policy': csp } : r.headers() });
  });
  const appIn = async () => {
    const f = page.frames().find((x) => x !== page.mainFrame());
    if (!f) return 0;
    return f.locator('#bot-source').count().catch(() => 0);
  };
  // The control first: with no policy the frame shows the app, so the probe can see it.
  withPolicy = false;
  await page.goto(`${OTHER}/`);
  await expect.poll(appIn, { timeout: 15_000 }).toBe(1);
  // Under the policy the frame stays blank: the browser refuses to put the app in it.
  withPolicy = true;
  await page.goto(`${OTHER}/?again`);
  await page.waitForTimeout(1500);
  expect(await appIn()).toBe(0);
  const f = page.frames().find((x) => x !== page.mainFrame());
  expect(f?.url() ?? '').not.toBe(`${baseURL}/`);
  // The app itself, opened directly, still works under the same policy.
  await page.goto('/');
  await expect(editor(page)).toBeVisible();
});

test('AC-96: the tick-3 bot against Idle reads both dropped commands in the console; a bot with no bad command reads none', async ({ page }) => {
  await page.goto('/');
  await runWith(page, TICK3);
  const drops = page.locator('#bot-console li.console-drop');
  await expect(drops).toHaveText(['Tick 3: train brute was dropped: a base trains only workers', 'Tick 3: move to 1, 1 was dropped: there is no unit or building 999999']);
  await runWith(page, 'function onTick(view, api) { if (view.tick === 0) api.log("hello"); }');
  await expect(page.locator('#bot-console li.console-log')).toHaveText(['Tick 0: hello']);
  await expect(drops).toHaveCount(0);
});

test('AC-75: Tab types in the editor; Escape, then Tab, moves the focus out, and a visible hint says so', async ({ page }) => {
  await page.goto('/');
  const hint = page.locator('#editor-hint');
  await expect(hint).toBeVisible();
  await expect(hint).toHaveText('Tab types two spaces. To leave the editor by keyboard, press Escape, then Tab.');
  await editor(page).fill('');
  await editor(page).focus();
  await page.keyboard.press('Tab');
  await page.keyboard.type('x');
  await expect(editor(page)).toHaveValue('  x');
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab');
  await expect(editor(page)).not.toBeFocused();
  await expect(page.locator('#opponent')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(editor(page)).toBeFocused();
  // Shift+Tab always leaves.
  await page.keyboard.press('Shift+Tab');
  await expect(editor(page)).not.toBeFocused();
  // Undo takes the typed spaces back (the browser's own edit).
  await editor(page).focus();
  await page.keyboard.press('Tab');
  await expect(editor(page)).toHaveValue('  x  ');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(editor(page)).toHaveValue('  x');
});

test('AC-75: by keyboard alone, edit, Run and watch; the snapshot shows the viewer\'s controls by name and the live region', async ({ page }) => {
  await page.goto('/');
  await editor(page).focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('function onTick(view, api) {}');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(runBtn(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(result(page)).toContainText(/wins|draw/, { timeout: 30_000 });
  const canvas = page.locator('canvas.viewer-canvas');
  await canvas.focus();
  await page.keyboard.press('End');
  await expect(page.locator('.viewer-tick')).toHaveText(/^Tick (\d+) of \1$/);
  const snap = await page.locator('.viewer-pane').ariaSnapshot();
  for (const name of [/img "The replay of the match/, /button "Play"/, /button "Speed 1x, press for 4x"/, /slider/, /status: "?Tick \d+ of \d+: A has/]) expect(snap).toMatch(name);
  expect(snap).toMatch(/button "Back 1 tick"/);
  expect(snap).toMatch(/button "Forward 1 tick"/);
});

for (const theme of ['light', 'dark'] as const) {
  test(`AC-75: axe finds no serious issue in the ${theme} theme on the home page (before and after a run), /docs, /privacy and /agent`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ colorScheme: theme });
    await page.goto('/');
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
    const found: Record<string, unknown> = {};
    const look = async (name: string) => {
      const s = serious(await axe(page));
      if (s.length) found[name] = s;
    };
    await look('home');
    await runWith(page, TICK3);
    await look('home after a run');
    for (const h of ['#/docs', '#/privacy', '#/agent']) {
      await page.goto(`/${h}`);
      await expect(page.locator('#other-page h2').first()).toBeVisible();
      await look(h);
    }
    expect(found).toEqual({});
  });
}

test('AC-76: at 375 px the editor, the viewer after a run, and /docs do not scroll sideways, and every control is at least 44 by 44 px', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/');
  const at: Record<string, unknown> = {};
  const look = async (name: string) => {
    const s = await sideways(page);
    const small = await smallControls(page);
    if (s > 0 || small.length) at[name] = { sideways: s, small };
  };
  await look('home');
  await runWith(page, TICK3);
  await look('home after a run');
  await page.goto('/#/docs');
  await expect(page.locator('#docs-heading')).toBeVisible();
  await look('/docs');
  expect(at).toEqual({});
});

test('AC-74: the interpreter\'s WebAssembly loads only when a match is run, not at first paint', async ({ page }) => {
  const wasm: string[] = [];
  page.on('request', (r) => {
    if (/\.wasm(\?|$)/.test(r.url())) wasm.push(r.url());
  });
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.goto('/#/ladder');
  await page.waitForLoadState('networkidle');
  expect(wasm).toEqual([]);
  await page.goto('/');
  await runBtn(page).click();
  await expect(result(page)).toContainText(/wins|draw/, { timeout: 30_000 });
  expect(wasm.length).toBeGreaterThan(0);
});
