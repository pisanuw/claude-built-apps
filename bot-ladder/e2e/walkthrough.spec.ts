import { expect, test, type Page } from '@playwright/test';

/**
 * The walkthrough on the preview build (no sign-in, no network): AC-9, AC-11
 * to AC-13, AC-17's theme step, AC-20 and AC-29.
 */

const editor = (page: Page) => page.locator('#bot-source');
const runBtn = (page: Page) => page.getByRole('button', { name: 'Run', exact: true });
const status = (page: Page) => page.locator('.viewer-status-text');
const result = (page: Page) => page.locator('#result');
const theme = (page: Page) => page.evaluate(() => document.documentElement.dataset.theme);
const toggle = (page: Page) => page.locator('header hw-theme-toggle').locator('button');

async function runWith(page: Page, source: string, opponent = 'idle') {
  await editor(page).fill(source);
  await page.locator('#opponent').selectOption(opponent);
  await runBtn(page).click();
}

/** The most common colour on the canvas: the grid's background. */
async function gridColour(page: Page): Promise<string> {
  return page.locator('canvas.viewer-canvas').evaluate((c: HTMLCanvasElement) => {
    const d = (c.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, c.width, c.height).data;
    const counts = new Map<string, number>();
    for (let i = 0; i < d.length; i += 4) {
      const k = `#${[d[i], d[i + 1], d[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1])[0][0];
  });
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
});

test('AC-9: signed out, the starter bot against the Rusher shows a finished match within 15 seconds', async ({ page }) => {
  await expect(editor(page)).toHaveValue(/function onTick\(view, api\)/);
  await expect(page.locator('#opponent')).toHaveValue('rusher');
  await expect(page.locator('#map option')).toHaveText([/^Open field \(\d+ by \d+\)$/, /^Corridor \(\d+ by \d+\)$/, /^Ore rush \(\d+ by \d+\)$/]);
  await expect(status(page)).toHaveText('Run a match to see it here');
  const t0 = Date.now();
  await runBtn(page).click();
  await expect(page.locator('canvas.viewer-canvas')).toBeVisible({ timeout: 15_000 });
  expect(Date.now() - t0).toBeLessThan(15_000);
  await expect(result(page)).toContainText(/wins|draw/);
  await expect(page.locator('.viewer-tick')).toHaveText(/^Tick 0 of \d+$/);
});

test('AC-99 (e): the starter with a regular expression split of the view text plays the Rusher on Open field and does not forfeit', async ({ page }) => {
  const starter = await editor(page).inputValue();
  const source = starter.replace(/function onTick\(view, api\) \{\n/, (m) => `${m}  var parts = JSON.stringify(view).split(/,/); if (parts.length < 0) api.log(parts[0]);\n`);
  expect(source).not.toBe(starter);
  await page.locator('#map').selectOption('open-field');
  await runWith(page, source, 'rusher');
  await expect(page.locator('canvas.viewer-canvas')).toBeVisible({ timeout: 20_000 });
  await expect(result(page)).toContainText(/wins|draw/);
  await expect(result(page)).not.toContainText(/forfeit|time budget/);
});

test('AC-100 (f): the starter with replaceAll of a text on the view text plays the Rusher on Open field and does not forfeit', async ({ page }) => {
  const starter = await editor(page).inputValue();
  const source = starter.replace(/function onTick\(view, api\) \{\n/, (m) => `${m}  var q1 = JSON.stringify(view).replaceAll('"', "'"); if (q1.length < 0) api.log(q1);\n`);
  expect(source).not.toBe(starter);
  await page.locator('#map').selectOption('open-field');
  await runWith(page, source, 'rusher');
  await expect(page.locator('canvas.viewer-canvas')).toBeVisible({ timeout: 20_000 });
  await expect(result(page)).toContainText(/wins|draw/);
  await expect(result(page)).not.toContainText(/forfeit|time budget/);
});

test('AC-17: the controls, and a theme switch in the middle of a replay redraws in the new palette', async ({ page }) => {
  await runBtn(page).click();
  await expect(page.locator('canvas.viewer-canvas')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Forward 1 tick' }).click();
  await page.getByRole('button', { name: 'Forward 1 tick' }).click();
  await expect(page.locator('.viewer-tick')).toHaveText(/^Tick 2 of/);
  await page.getByRole('button', { name: 'Back 1 tick' }).click();
  await expect(page.locator('.viewer-tick')).toHaveText(/^Tick 1 of/);
  await page.getByRole('button', { name: 'Speed 1x, press for 4x' }).click();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.viewer-tick')).not.toHaveText(/^Tick 1 of/);
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('slider', { name: 'Tick' }).fill('300');
  await expect(page.locator('.viewer-tick')).toHaveText(/^Tick 300 of/);
  expect(await theme(page)).toBe('light');
  expect(await gridColour(page)).toBe('#f8fafc');
  await toggle(page).click();
  expect(await theme(page)).toBe('dark');
  await expect.poll(() => gridColour(page)).toBe('#0f172a');
  await expect(page.locator('.viewer-tick')).toHaveText(/^Tick 300 of/);
});

test('AC-20 and AC-11: the page stays responsive while a match runs, Cancel stops it, and a looping bot forfeits', async ({ page }) => {
  // A bot that uses most of its budget every tick, against Idle: the longest kind of practice match.
  await runWith(page, 'function onTick() { for (var i = 0; i < 4000; i++) {} }');
  await expect(status(page)).toHaveText('Running the match...');
  await expect(runBtn(page)).toBeDisabled();
  await toggle(page).click();
  expect(await theme(page)).toBe('dark');
  await expect(status(page)).toHaveText('Running the match...');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(status(page)).toHaveText('Match cancelled. Run a match to see it here');
  await expect(runBtn(page)).toBeEnabled();

  // R1.1-4: a built-in walking a huge array-like is stopped by the fuel too.
  await runWith(page, 'function onTick() { Array.prototype.includes.call({ length: 9007199254740991 }, 1); }');
  await expect(result(page)).toContainText('Your bot used its whole time budget on 100 ticks and forfeits', { timeout: 20_000 });

  await runWith(page, 'function onTick(view, api) { for (;;) {} }');
  await toggle(page).click();
  expect(await theme(page)).toBe('light');
  await expect(result(page)).toContainText('Bot used its whole time budget on 100 ticks', { timeout: 20_000 });
  await expect(result(page)).toContainText('Your bot used its whole time budget on 100 ticks and forfeits');
});

test('AC-12: a bot that allocates without end runs out of memory and forfeits; the page stays responsive', async ({ page }) => {
  await runWith(page, 'var keep = []; function onTick() { try { keep.push(new ArrayBuffer(1 << 20)); } catch (e) {} }');
  await toggle(page).click();
  await expect(result(page)).toContainText('Your bot ran out of memory (16 MB)', { timeout: 20_000 });
  await expect(result(page)).toContainText('forfeits');
});

test('deep recursion is an error the bot console shows, not a crash of the page or the worker', async ({ page }) => {
  // Plain recursion, and recursion through a getter (more of the browser's own stack for each level: rules.json maxStackBytes).
  const src = 'var o = {}; Object.defineProperty(o, "x", { get: function () { return o.x; } });\nfunction f(n) { return f(n + 1) + 1; }\nfunction onTick(view) { if (view.tick < 2) f(0); else if (view.tick < 4) o.x; }';
  // AC-92 (M7, CR-29): under heavy load the browser's own stack for the worker can run out before maxStackBytes stops
  // the recursion (D-197). The bot then forfeits in these words, with the console's line for that tick, and is never
  // said to be out of memory. But AC-92's M2 part still holds: at least one of three runs must end the ordinary way
  // (four errors, the match goes on), so a browser whose stack never fits maxStackBytes fails here (R7.1-1, D-211).
  let ordinary = false;
  for (let run = 0; run < 3 && !ordinary; run++) {
    if (run > 0) await page.reload();
    await runWith(page, src);
    await expect(result(page)).toContainText(/wins|draw/, { timeout: 20_000 });
    // In every run: never out of memory.
    await expect(result(page)).not.toContainText('out of memory');
    const forfeit = /Your bot recursed deeper than this browser allows on tick (\d+) and forfeits\./.exec((await result(page).textContent()) ?? '');
    if (forfeit) {
      test.info().annotations.push({ type: 'AC-92', description: `run ${run + 1}: the browser's own stack ran out on tick ${forfeit[1]} (CR-29's words)` });
      console.log(`AC-92: run ${run + 1} of the recursion step: the browser's own stack ran out on tick ${forfeit[1]}`);
      await expect(page.locator('#bot-console li.console-error').last()).toHaveText(`Tick ${forfeit[1]}: InternalError: stack overflow (the bot recursed deeper than this browser allows)`);
    } else {
      await expect(result(page)).toContainText('Your bot threw an error on 4 ticks');
      await expect(page.locator('#bot-console li')).toHaveText([/^Tick 0: InternalError: stack overflow/, /^Tick 1: /, /^Tick 2: InternalError: stack overflow/, /^Tick 3: /]);
      ordinary = true;
    }
  }
  // AC-92's M2 part: maxStackBytes fits this browser's stack, at least when the machine is not overloaded.
  expect(ordinary, 'AC-92: in three runs the recursion never ended as an ordinary error').toBe(true);
});

test('AC-13: a syntax error shows under the editor with its line and no match starts; a throw at tick T goes to the bot console', async ({ page }) => {
  await runWith(page, 'function onTick(view, api) {\n  var x = ;\n}');
  await expect(page.locator('#editor-error')).toHaveText(/^Line 2: SyntaxError/);
  await expect(status(page)).toHaveText('Your bot could not start, so no match was played. The reason is under the editor.');
  await expect(page.getByRole('button', { name: 'Run again' })).toBeVisible();
  await expect(page.locator('canvas.viewer-canvas')).toBeHidden();

  // R1.1-5: a module-style source, and a source with no onTick, are refused the same way.
  await runWith(page, '// my bot\nexport function onTick(view, api) {}');
  await expect(page.locator('#editor-error')).toHaveText(/^Line 2: SyntaxError/);
  await runWith(page, 'function onTik(view, api) {}');
  await expect(page.locator('#editor-error')).toHaveText(/^Your bot has no onTick function/);
  await expect(page.locator('canvas.viewer-canvas')).toBeHidden();

  await runWith(page, 'function onTick(view) {\n  if (view.tick === 5) throw new Error("not today");\n}');
  await expect(page.locator('#bot-console li')).toHaveText(['Tick 5: Error: not today (line 2)'], { timeout: 15_000 });
  await expect(page.locator('#editor-error')).toBeHidden();
  await expect(result(page)).toContainText('Your bot threw an error on 1 tick');
});

test('AC-20: when the sandbox cannot start, the viewer says so in plain words and offers Run again', async ({ page }) => {
  await page.route('**/*.wasm', (r) => r.fulfill({ status: 404, body: '' }));
  await runBtn(page).click();
  await expect(status(page)).toHaveText(/^The sandbox could not run the match: The interpreter could not be loaded \(HTTP 404\)\.$/, { timeout: 15_000 });
  await page.unroute('**/*.wasm');
  await page.getByRole('button', { name: 'Run again' }).click();
  await expect(page.locator('canvas.viewer-canvas')).toBeVisible({ timeout: 15_000 });
});

test('Manager\'s minor (f) of m6b: a .wasm download that fails on the network has plain words, not the browser\'s, and Run again works', async ({ page }) => {
  await page.route('**/*.wasm', (r) => r.abort('internetdisconnected'));
  await runBtn(page).click();
  await expect(status(page)).toHaveText('The match could not start: the program that runs bots could not be downloaded. Check your connection and press Run again.', { timeout: 15_000 });
  await expect(status(page)).not.toContainText('Failed to fetch');
  await page.unroute('**/*.wasm');
  await page.getByRole('button', { name: 'Run again' }).click();
  await expect(page.locator('canvas.viewer-canvas')).toBeVisible({ timeout: 15_000 });
});

// The .wasm (R1.2-1), and one of the two script chunks the first module loads after it (R1.3-2), each held while
// the page's clock moves 16 s on, past the watchdog's 15 s, as a slow connection would; the starter bot against the
// Rusher. The page's timers are Playwright's clock, so no step waits on the real clock (R1.3-8 (1)).
for (const [what, held_] of [
  ['the .wasm', '**/*.wasm'],
  ['a script chunk of the interpreter', '**/ffi-*.js'],
] as const) test(`AC-20 (R1.2-1, R1.3-2): a slow download of ${what} is not blamed on the bot; the match plays once it arrives`, async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  let held = 0;
  let release: () => void = () => {};
  const gate = new Promise<void>((done) => (release = done));
  await page.route(held_, async (r) => {
    held++;
    await gate;
    await r.continue();
  });
  await runBtn(page).click();
  await expect(status(page)).toHaveText('Running the match...');
  await expect.poll(() => held).toBe(1);
  // Past the watchdog's 15 s, still waiting for the download, with Cancel and no words about the bot.
  await page.clock.fastForward(16_000);
  await expect(status(page)).toHaveText('Running the match...');
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible();
  release();
  await expect(page.locator('canvas.viewer-canvas')).toBeVisible({ timeout: 40_000 });
  expect(held).toBe(1);
  await expect(result(page)).toContainText(/wins|draw/);
  await expect(page.getByText('your bot ran for 15 seconds', { exact: false })).toHaveCount(0);
  await page.unroute(held_);
});

test('AC-29: the first visit follows the device setting, the switch flips at once and the choice is remembered', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  expect(await theme(page)).toBe('dark');
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(await bg()).toBe('rgb(11, 17, 32)');
  await toggle(page).click();
  expect(await theme(page)).toBe('light');
  expect(await bg()).toBe('rgb(248, 250, 252)');
  expect(await page.evaluate(() => localStorage.getItem('hw-theme'))).toBe('light');
  await page.reload();
  expect(await theme(page)).toBe('light');
  // The switch is at the right of the header (after the Home and My bots links), before the sign-in slot.
  const order = await page.locator('header.top-bar > *').evaluateAll((els) => els.map((e) => e.tagName.toLowerCase()));
  expect(order).toEqual(['h1', 'nav', 'hw-theme-toggle', 'div']);
  await expect(page.locator('#signin')).toHaveText('Sign-in is off in this preview.');
});

// AC-98 (CR-11 (a), D-50): R1.F1-1's bot at 150 levels runs far past its fuel on its first tick and forfeits at once.
const NESTED = `function mk(f) { return { [Symbol.iterator]: function () { return { next: function () { return { value: 1, done: false }; }, return: function () { f(); for (;;) {} } }; } }; }
function level(n) { if (n === 0) return function () { for (;;) {} }; var inner = level(n - 1); return function () { try { for (var x of mk(inner)) throw 0; } catch (e) {} }; }
var deep = level(150);
function onTick(v, api) { deep(); api.move(1, 1, 1); }`;

test('AC-98: a call far past its fuel reads "ran far past its time budget on tick N", never the 100-tick words', async ({ page }) => {
  await runWith(page, NESTED, 'idle');
  await expect(page.locator('canvas.viewer-canvas')).toBeVisible({ timeout: 30_000 });
  await expect(result(page)).toContainText(/^Your bot ran far past its time budget on tick (\d+) and forfeits\./);
  const text = (await result(page).textContent()) ?? '';
  const n = /on tick (\d+) and forfeits/.exec(text)![1];
  expect(text).toContain(`Your bot ran far past its time budget on tick ${n}. That tick's commands were not used.`);
  expect(text).not.toContain('used its whole time budget on 100 ticks');
  expect(text).not.toContain('at 100 it forfeits');
});
