import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { SAMPLE_BOTS } from '../src/ui/samples.ts';
import { axe, serious, sideways, smallControls } from './a11y';

/**
 * AC-102 (d), the Playwright step, on the preview build: type into the editor, choose a sample, cancel and find the
 * text still there; choose again, accept, find the sample's source; reload and find it still in the editor (it is the
 * draft now); press Run and see a finished match. And the list itself: reachable by keyboard, with no serious axe
 * finding and no control under 44 px, on a desktop and on a phone.
 */
const sample = SAMPLE_BOTS[1];
const TYPED = 'function onTick(view, api) {\n  // typed by the visitor\n}\n';

test('AC-102 (d): a sample opens from the Samples list, asks over typed text, survives a reload and runs to a finished match', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  const editor = page.locator('#bot-source');
  await editor.fill(TYPED);
  await page.locator('#samples summary').click();
  const choose = page.locator('#samples').getByRole('button', { name: sample.name, exact: true });
  await expect(choose).toBeVisible();

  const asked: string[] = [];
  page.once('dialog', (d) => {
    asked.push(d.message());
    void d.dismiss();
  });
  await choose.click();
  await expect.poll(() => asked.length).toBe(1);
  expect(asked[0]).toContain(sample.name);
  await expect(editor).toHaveValue(TYPED);

  page.once('dialog', (d) => {
    asked.push(d.message());
    void d.accept();
  });
  await choose.click();
  await expect(editor).toHaveValue(sample.source);
  expect(asked.length).toBe(2);
  // Manager's minor (i) of the re-check at 0c0ff7c: the sample opens at its start, header in view, with the focus.
  await expect(editor).toBeFocused();
  expect(await editor.evaluate((e: HTMLTextAreaElement) => [e.selectionStart, e.scrollTop])).toEqual([0, 0]);

  await page.reload();
  await expect(editor).toHaveValue(sample.source);

  await page.locator('#opponent').selectOption('rusher');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.locator('canvas.viewer-canvas')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#result')).toContainText(/wins|draw/);
  await expect(page.locator('#result')).not.toContainText(/forfeit|time budget/);
});

test('AC-102 (d): the Samples list is reached by keyboard and opens a sample over the starter without asking', async ({ page }) => {
  await page.goto('/');
  const summary = page.locator('#samples summary');
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#samples')).toHaveAttribute('open', '');
  await page.keyboard.press('Tab');
  await expect(page.locator('#samples button').first()).toBeFocused();
  let asked = 0;
  page.on('dialog', (d) => {
    asked++;
    void d.dismiss();
  });
  await page.keyboard.press('Enter');
  await expect(page.locator('#bot-source')).toHaveValue(SAMPLE_BOTS[0].source);
  expect(asked).toBe(0);
});

for (const [label, size] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 375, height: 740 }]] as const) {
  test(`AC-102 (d): the open Samples list on a ${label}: no serious axe finding, no small control, no sideways scroll`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/');
    await page.locator('#samples summary').click();
    await expect(page.locator('#samples button')).toHaveCount(SAMPLE_BOTS.length);
    expect(serious(await axe(page))).toEqual([]);
    expect((await smallControls(page)).filter((s) => /summary|sample/i.test(s) || SAMPLE_BOTS.some((b) => s.includes(b.name)))).toEqual([]);
    expect(await sideways(page)).toBe(0);
  });
}

// 320 px too: there the status line wraps to two lines, as it did at 375 px on CI's fonts.
// Under the site's own policy (dist/_headers), since the kept height is set through the element's style object.
for (const width of [375, 320]) test(`R7.F4-1 and R7.F4-2: at ${width} by 740 a sample opens with the editor on screen, and the first key does not move it`, async ({ page, context, baseURL }) => {
  const csp = /Content-Security-Policy: (.+)/.exec(readFileSync('dist/_headers', 'utf8'))![1].trim();
  await context.route(`${baseURL}/**`, async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, headers: { ...r.headers(), 'content-security-policy': csp } });
  });
  await page.addInitScript(() => {
    const w = window as unknown as { __csp: string[] };
    w.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => w.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  await page.setViewportSize({ width, height: 740 });
  await page.goto('/');
  const editor = page.locator('#bot-source');
  await editor.fill(TYPED);
  await page.locator('#samples summary').click();
  // As a visitor reading the open list: the page scrolled so that the editor's top is at the screen's bottom edge, the
  // list above it (the Reviewer's case, where focus() alone left the editor off screen).
  await editor.evaluate((e) => window.scrollBy(0, e.getBoundingClientRect().top - window.innerHeight));
  expect(await editor.evaluate((e) => Math.round(e.getBoundingClientRect().top))).toBe(await page.evaluate(() => window.innerHeight));
  page.once('dialog', (d) => void d.accept());
  await page.locator('#samples').getByRole('button', { name: SAMPLE_BOTS[3].name, exact: true }).click();
  await expect(editor).toHaveValue(SAMPLE_BOTS[3].source);
  await expect(editor).toBeFocused();
  const top = () => editor.evaluate((e) => e.getBoundingClientRect().top);
  const innerHeight = await page.evaluate(() => window.innerHeight);
  const before = await top();
  expect(before).toBeGreaterThanOrEqual(0);
  expect(before).toBeLessThanOrEqual(innerHeight - 200);
  await expect(page.locator('#samples-status')).toHaveText(`Opened the sample "${SAMPLE_BOTS[3].name}" in the editor.`);
  await page.keyboard.type('x');
  await expect(page.locator('#samples-status')).toHaveText('');
  // Within a pixel: the kept height is the line's offsetHeight, a whole number of pixels.
  expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp)).toEqual([]);
});
