import { expect, test, type Page } from '@playwright/test';

/**
 * Milestone 2's editor comforts on the preview build (no sign-in, no network): the bot console follows the tick
 * shown (AC-14), the draft survives a reload and "Reset to starter" asks first (AC-15), the vision overlay shades
 * what a player cannot see (AC-18), and Save says that saving needs sign-in, which this build has not (AC-38's
 * "every M1 feature still works signed out" is the walkthrough's).
 */
const editor = (page: Page) => page.locator('#bot-source');
const tick = (page: Page) => page.locator('.viewer-tick');
const fwd = (page: Page) => page.getByRole('button', { name: 'Step one tick forward' });

async function run(page: Page, source: string, opponent = 'idle'): Promise<void> {
  await editor(page).fill(source);
  await page.locator('#opponent').selectOption(opponent);
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.locator('canvas.viewer-canvas')).toBeVisible({ timeout: 15_000 });
}

const canvasPixels = (page: Page) => page.locator('canvas.viewer-canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL());

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
});

test('AC-14: the console marks the lines of the tick shown, and "Only the tick shown" lists just those', async ({ page }) => {
  await run(page, 'function onTick(view, api) { if (view.tick < 3) api.log("hello " + view.tick); }');
  const lines = page.locator('#bot-console li');
  await expect(lines).toHaveText(['Tick 0: hello 0', 'Tick 1: hello 1', 'Tick 2: hello 2']);
  await expect(page.locator('#bot-console li.console-now')).toHaveText(['Tick 0: hello 0']);
  await fwd(page).click();
  await expect(tick(page)).toHaveText(/^Tick 1 of/);
  await expect(page.locator('#bot-console li.console-now')).toHaveText(['Tick 1: hello 1']);
  await expect(page.locator('#bot-console li[aria-current="true"]')).toHaveText(['Tick 1: hello 1']);
  await page.getByLabel('Only the tick shown').check();
  await expect(lines).toHaveText(['Tick 1: hello 1']);
  await fwd(page).click();
  await fwd(page).click();
  await expect(tick(page)).toHaveText(/^Tick 3 of/);
  await expect(lines).toHaveCount(0);
  await expect(page.locator('.console-quiet')).toHaveText('Nothing on this tick.');
});

test('AC-14: over 200 lines, the console says "Log cut off"', async ({ page }) => {
  await run(page, 'function onTick(view, api) { for (let i = 0; i < 5; i++) api.log("x".repeat(300)); }');
  const lines = page.locator('#bot-console li.console-log');
  await expect(lines).toHaveCount(200);
  await expect(lines.first()).toHaveText(`Tick 0: ${'x'.repeat(200)}`);
  await expect(page.locator('#bot-console li.console-note')).toHaveText('Log cut off');
});

test('AC-15: the draft survives a reload; "Reset to starter" asks first and restores the starter', async ({ page }) => {
  const starter = await editor(page).inputValue();
  const draft = `// my draft\n${starter}`;
  await editor(page).fill(draft);
  await page.reload();
  await expect(editor(page)).toHaveValue(draft);
  page.once('dialog', (d) => {
    expect(d.message()).toBe('Put the starter bot back in the editor? Your text there is replaced; saved versions stay.');
    void d.dismiss();
  });
  await page.getByRole('button', { name: 'Reset to starter' }).click();
  await expect(editor(page)).toHaveValue(draft);
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Reset to starter' }).click();
  await expect(editor(page)).toHaveValue(starter);
  await page.reload();
  await expect(editor(page)).toHaveValue(starter);
});

test('AC-15: with browser storage blocked, the page still works with the starter bot', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get: () => { throw new Error('blocked'); } });
  });
  await page.reload();
  await expect(editor(page)).toHaveValue(/function onTick\(view, api\)/);
  await editor(page).fill('function onTick(view, api) {}');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.locator('#result')).toContainText(/wins|draw/, { timeout: 15_000 });
});

test('AC-18: the vision overlay offers none, player A and player B, and shades the canvas for a player', async ({ page }) => {
  await run(page, 'function onTick(view, api) {}', 'rusher');
  const vision = page.getByLabel('Vision overlay');
  await expect(vision.locator('option')).toHaveText(['none', 'player A', 'player B']);
  await expect(vision).toHaveValue('none');
  const plain = await canvasPixels(page);
  await vision.selectOption('a');
  await expect(page.locator('canvas.viewer-canvas')).toHaveAttribute('data-vision', 'a');
  const a = await canvasPixels(page);
  expect(a).not.toBe(plain);
  await vision.selectOption('b');
  const b = await canvasPixels(page);
  expect(b).not.toBe(plain);
  expect(b).not.toBe(a);
  await vision.selectOption('none');
  expect(await canvasPixels(page)).toBe(plain);
});

test('Save on the preview build says that saving needs sign-in, which is off here', async ({ page }) => {
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#save-area')).toHaveText('Saving needs sign-in, which is off in this preview.');
  await expect(page.locator('#my-bots-link')).toBeHidden();
});
