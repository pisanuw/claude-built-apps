# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: taps.spec.ts >> mouse at 1280 x 720 >> right after a move, with a move button focused, a tap on a strand opens the picker
- Location: e2e/taps.spec.ts:69:5

# Error details

```
Error: strand 0 after tr.2

expect(locator).toBeVisible() failed

Locator:  locator('.sheet')
Expected: visible
Received: hidden
Timeout:  5000ms

Call log:
  - strand 0 after tr.2 locator('.sheet') with timeout 5000ms
  - waiting for locator('.sheet')
    14 × locator resolved to <div hidden="" class="sheet" role="dialog" aria-labelledby="picker-title">…</div>
       - unexpected value "hidden"

```

```yaml
- banner:
  - heading "Tangle to Untie" [level=1]
  - button "Switch to dark mode"
- main:
  - paragraph: This loop is not really knotted. Get it to 0 crossings.
  - paragraph: Tap a lit region, or tap a strand to twist it.
  - paragraph: crossings
  - 'img "The loop: 12 crossings, 2 lit moves."': 1 2
  - region "Moves you can make now":
    - heading "Moves you can make now" [level=2]
    - list:
      - listitem:
        - button "Untwist loop 1"
      - listitem:
        - button "Slide across region 2"
  - button "Undo"
  - button "Copy link"
  - button "Start again"
  - status: "Twisted: 12 crossings. A new move lit up."
  - region "Crossings, move by move":
    - heading "Crossings, move by move" [level=2]
    - paragraph: "Crossings after each move, from the start (1 move): 11, 12. Highest: 12."
```

# Test source

```ts
  1  | /**
  2  |  * M1-D1 (acceptance/m1.md): real taps on the board right after a move. The 18-move way is played by board taps only
  3  |  * (a lit region's spot, a strand's spot, then a picture), with the mouse at 375 x 667 and 1280 x 720 and with touch
  4  |  * at 375 x 667; and right after each of the first moves, while a move button has focus, a tap on a strand opens the
  5  |  * picker. Before the fix, a focus change rebuilt the board between the press and the release, and the tap was lost.
  6  |  */
  7  | import { expect, test, type Page } from '@playwright/test';
  8  | 
  9  | const WAY = 'tr.2-sq-sk-pk-sk-so-u13-tm.1-sm-si-pi-sd-pd-s9-p9-ud-p5-u0';
  10 | type Tap = (page: Page, x: number, y: number) => Promise<void>;
  11 | const mouse: Tap = (page, x, y) => page.mouse.click(x, y);
  12 | const touch: Tap = (page, x, y) => page.touchscreen.tap(x, y);
  13 | 
  14 | /** A board point (in the SVG's own px) on the page. */
  15 | async function onPage(page: Page, selector: string, attr: 'spot' | 'circle'): Promise<[number, number]> {
  16 |   return page.locator(selector).evaluate((el, attr) => {
  17 |     const svg = (el as SVGElement).ownerSVGElement as SVGSVGElement;
  18 |     const r = svg.getBoundingClientRect();
  19 |     const s = svg.viewBox.baseVal.width;
  20 |     const [x, y] =
  21 |       attr === 'spot'
  22 |         ? ((el as SVGElement).getAttribute('data-spot') as string).split(',').map(Number)
  23 |         : [(el as SVGCircleElement).cx.baseVal.value, (el as SVGCircleElement).cy.baseVal.value];
  24 |     return [r.left + (x * r.width) / s, r.top + (y * r.height) / s] as [number, number];
  25 |   }, attr);
  26 | }
  27 | 
  28 | async function tapOnBoard(page: Page, tap: Tap, selector: string, attr: 'spot' | 'circle') {
  29 |   const loc = page.locator(selector);
  30 |   await loc.scrollIntoViewIfNeeded();
  31 |   const [x, y] = await onPage(page, selector, attr);
  32 |   await tap(page, x, y);
  33 | }
  34 | 
  35 | async function playByTaps(page: Page, tap: Tap) {
  36 |   let moves = 0;
  37 |   for (const token of WAY.split('-')) {
  38 |     if (token[0] === 't') {
  39 |       const dart = parseInt(token.slice(1, token.indexOf('.')), 36);
  40 |       await tapOnBoard(page, tap, `[data-strand-spot="${dart}"]`, 'circle');
  41 |       await expect(page.locator('.sheet')).toBeVisible();
  42 |       await page.locator(`.choice[data-token="${token}"]`).click();
  43 |     } else {
  44 |       await tapOnBoard(page, tap, `.tint[data-token="${token}"]`, 'spot');
  45 |     }
  46 |     moves++;
  47 |     // each tap is taken at once: the line grows by one
  48 |     await expect(page.locator('.chart-point')).toHaveCount(moves + 1);
  49 |   }
  50 |   await expect(page.locator('.win')).toBeVisible();
  51 |   await expect(page.locator('.win-facts')).toHaveText('18 moves, peak 12 crossings, 0 hints used.');
  52 | }
  53 | 
  54 | for (const [name, width, height, how] of [
  55 |   ['mouse at 375 x 667', 375, 667, 'mouse'],
  56 |   ['mouse at 1280 x 720', 1280, 720, 'mouse'],
  57 |   ['touch at 375 x 667', 375, 667, 'touch'],
  58 |   ['touch at 1280 x 720', 1280, 720, 'touch'],
  59 | ] as const) {
  60 |   test.describe(name, () => {
  61 |     test.use({ viewport: { width, height }, hasTouch: how === 'touch' });
  62 |     const tap = how === 'touch' ? touch : mouse;
  63 | 
  64 |     test('the 18-move way is played by board taps alone, each taken at the first try', async ({ page }) => {
  65 |       await page.goto('/');
  66 |       await playByTaps(page, tap);
  67 |     });
  68 | 
  69 |     test('right after a move, with a move button focused, a tap on a strand opens the picker', async ({ page }) => {
  70 |       await page.goto('/');
  71 |       const line = WAY.split('-').slice(0, 5);
  72 |       for (let i = 0; i < line.length; i++) {
  73 |         const token = line[i];
  74 |         if (token[0] === 't') {
  75 |           await tapOnBoard(page, tap, `[data-strand-spot="${parseInt(token.slice(1, token.indexOf('.')), 36)}"]`, 'circle');
  76 |           await page.locator(`.choice[data-token="${token}"]`).click();
  77 |         } else {
  78 |           await tapOnBoard(page, tap, `.tint[data-token="${token}"]`, 'spot');
  79 |         }
  80 |         await expect(page.locator('.chart-point')).toHaveCount(i + 2);
  81 |         if (!(await page.locator('.move').count())) continue;
  82 |         await expect(page.locator('.move').first()).toBeFocused();
  83 |         // every strand in view, each straight after the move (Escape puts the focus back on the first button)
  84 |         const darts = await page.locator('[data-strand-spot]').evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-strand-spot'))));
  85 |         for (const dart of darts) {
  86 |           await page.locator('.move').first().focus();
  87 |           await tapOnBoard(page, tap, `[data-strand-spot="${dart}"]`, 'circle');
> 88 |           await expect(page.locator('.sheet'), `strand ${dart} after ${line.slice(0, i + 1).join('-')}`).toBeVisible();
     |                                                                                                          ^ Error: strand 0 after tr.2
  89 |           await page.keyboard.press('Escape');
  90 |           await expect(page.locator('.sheet')).toBeHidden();
  91 |         }
  92 |       }
  93 |     });
  94 |   });
  95 | }
  96 | 
```