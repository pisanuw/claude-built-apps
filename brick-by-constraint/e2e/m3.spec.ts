import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * Milestone 3 on `vite preview`: the outlines, studs and flags readable on
 * every brick colour, read from the drawn pixels (AC-82 (e)); the flags and
 * "Show" (AC-36); "Add supports" (AC-37); the Steps tab (AC-40, AC-42); and
 * the print of the steps (AC-41).
 */

const sample = (page: Page, name: string) => page.locator('.samples').getByRole('button', { name, exact: true });
const status = (page: Page) => page.locator('#results-status');
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });

/** Keeps a draft in the browser before the page loads: a model and its bricks, as AC-29 brings them back. */
async function withDraft(page: Page, text: string, bricks: string): Promise<void> {
  await page.addInitScript(
    ([t, b]) => {
      try {
        localStorage.setItem('brick-by-constraint.draft', JSON.stringify({ v: 1, text: t, bricks: b, settings: {}, name: 'Row', source: 'drawn', sampleId: null, at: 1 }));
      } catch {
        // A test without storage has no draft.
      }
    },
    [text, bricks] as [string, string],
  );
}

type RGB = [number, number, number];
const pixels = (canvas: Locator, x: number, y: number, w = 1, h = 1): Promise<RGB[]> =>
  canvas.evaluate(
    (c: HTMLCanvasElement, [px, py, pw, ph]) => {
      const d = c.getContext('2d')!.getImageData(px, py, pw, ph).data;
      const out: [number, number, number][] = [];
      for (let i = 0; i < d.length; i += 4) out.push([d[i], d[i + 1], d[i + 2]]);
      return out;
    },
    [Math.round(x), Math.round(y), w, h] as [number, number, number, number],
  );
const hex = (s: string): RGB => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) as RGB;
const far = (a: RGB, b: RGB) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
const size = (canvas: Locator) => canvas.evaluate((c: HTMLCanvasElement) => ({ w: c.width, h: c.height }));

const ROWS = [
  { name: 'White', fill: '#f4f4f4', scheme: 'dark' as const, char: '2', colour: 2 },
  { name: 'Black', fill: '#1b2a34', scheme: 'light' as const, char: '1', colour: 1 },
];

for (const row of ROWS) {
  test(`AC-82 (e): a row of ${row.name} 1 x 2 bricks in ${row.scheme} mode: a pixel on the seam and one on a stud differ from the fill, in the layer view and in the isometric view`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: row.scheme });
    await withDraft(page, `layer 0\n${row.char.repeat(4)}\n`, `0,0,0,2,1,${row.colour};2,0,0,2,1,${row.colour}`);
    await page.goto('/');
    // Two bricks side by side in one layer are two pieces (section 4).
    await expect(status(page)).toHaveText('Made 2 bricks. Holds, with notes.');
    const fill = hex(row.fill);

    // The layer view: pad 4, `cell` pixels a cell, the seam at the second brick's left edge.
    const layer = page.locator('.layer-canvas');
    await expect(layer).toBeVisible();
    const { w } = await size(layer);
    const cell = (w - 8) / 4;
    const [inside] = await pixels(layer, 4 + 0.15 * cell, 4 + 0.85 * cell);
    expect(far(inside, fill)).toBeLessThanOrEqual(2);
    const [seam] = await pixels(layer, 4 + 2 * cell, 4 + 0.5 * cell);
    expect(far(seam, fill), `seam ${seam}`).toBeGreaterThan(60);
    // Along the stud's row, from its centre outward: the ring differs from the top face.
    const stud = await pixels(layer, 4 + 0.5 * cell, 4 + 0.5 * cell, Math.ceil(0.45 * cell), 1);
    expect(far(stud[0], fill)).toBeLessThanOrEqual(2);
    expect(Math.max(...stud.map((p) => far(p, fill))), 'stud').toBeGreaterThan(60);

    // The isometric view at turn 0: the projection of src/ui/iso.ts, its bounds and its cell size.
    await tab(page, '3D').click();
    const iso = page.locator('.iso-canvas');
    await expect(iso).toBeVisible();
    const cos30 = Math.sqrt(3) / 2;
    const project = (u: number, v: number, z: number) => [(u - v) * cos30, -((u + v) / 2 + z)];
    const [x0, x1, y0] = [-cos30, 4 * cos30, -3.5];
    const isoSize = await size(iso);
    let c = 4;
    for (let k = 4; k <= 28; k += 1) if (Math.ceil((x1 - x0) * k + 8) === isoSize.w) c = k;
    const at = (u: number, v: number, z: number) => {
      const [sx, sy] = project(u, v, z);
      return [4 + (sx - x0) * c, 4 + (sy - y0) * c];
    };
    // The middle of the top face of the last cell, inside its stud ring, is the fill.
    const [mx, my] = at(3.5, 0.5, 1);
    const [top] = await pixels(iso, mx, my);
    expect(far(top, fill)).toBeLessThanOrEqual(2);
    // The seam between the two bricks on the top faces, at (2, 0.5, 1): a 3 x 3 window around it.
    const [sx, sy] = at(2, 0.5, 1);
    const window = await pixels(iso, sx - 1, sy - 1, 3, 3);
    expect(Math.max(...window.map((p) => far(p, fill))), 'iso seam').toBeGreaterThan(60);
    // A stud: from the top face's centre to the right, the ring.
    const [cx, cy] = at(0.5, 0.5, 1);
    const ring = await pixels(iso, cx, cy, Math.ceil(0.45 * c), 1);
    expect(far(ring[0], fill)).toBeLessThanOrEqual(2);
    expect(Math.max(...ring.map((p) => far(p, fill))), 'iso stud').toBeGreaterThan(60);
  });
}

test('AC-82 (e): a hung White 1 x 2 brick in dark mode: its dashed outline differs from the fill, with gaps', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  // A pillar of grey, a grey 1x4 on top, and a white 1x2 under the 1x4's far end, over nothing.
  await page.locator('#layer-text').fill('layer 0\n3...\nlayer 1\n3.22\nlayer 2\n3333\n');
  await page.getByRole('button', { name: 'Make bricks', exact: true }).click();
  await expect(status(page)).toHaveText('Made 4 bricks. Holds, with notes.');
  await expect(page.locator('.flag-list li span')).toHaveText(['Hung: layer 2, x 3 to 4, y 1, 1x2', 'Weak join: layer 3, x 1 to 4, y 1, 1x4']);
  await page.locator('.layer-view').getByRole('button', { name: 'Layer up', exact: true }).click();
  await expect(page.locator('.layer-line')).toHaveText('Layer 2 of 3: 2 bricks');
  const layer = page.locator('.layer-canvas');
  const { w } = await size(layer);
  const cell = (w - 8) / 4;
  const fill = hex('#f4f4f4');
  // The outline's top line, 2 px wide at the brick's top edge: along it, dashes that differ from the fill and gaps that do not.
  const line = await pixels(layer, 4 + 2 * cell + 2, 5, Math.floor(2 * cell - 4), 1);
  const marked = line.filter((p) => far(p, fill) > 60).length;
  expect(marked, 'dashes').toBeGreaterThan(2);
  expect(line.length - marked, 'gaps').toBeGreaterThan(2);
  // A solid brick's outline has no gaps: the 1x1 grey brick of the same layer.
  const solid = await pixels(layer, 4 + 3, 5, Math.floor(cell - 6), 1);
  const grey = hex('#646464');
  expect(solid.every((p) => far(p, grey) > 30)).toBe(true);
});

test('AC-36: a floating brick has a red hatch; "Show" moves the layer view to it and focuses the canvas', async ({ page }) => {
  await page.goto('/');
  await sample(page, 'Floating bit').click();
  await expect(page.locator('.flag-list li span')).toHaveText(['Floating: layer 5, x 5 to 6, y 1 to 2, 2x2']);
  await expect(page.locator('.flag-legend li')).toHaveText(['Floating: a red hatch', 'Hung: a dashed outline', 'Weak join: a dot']);
  await tab(page, '3D').click();
  await page.locator('.flag-list').getByRole('button', { name: 'Show', exact: true }).click();
  await expect(tab(page, 'Layers')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.layer-line')).toHaveText('Layer 5 of 5: 1 brick');
  await expect(page.locator('.layer-canvas')).toBeFocused();
  // Red of the hatch's inner tone (#e00000) is drawn on the layer.
  const reds = await page.locator('.layer-canvas').evaluate((c: HTMLCanvasElement) => {
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 180 && d[i + 1] < 60 && d[i + 2] < 60) n += 1;
    return n;
  });
  expect(reds).toBeGreaterThan(10);
});

test('AC-37 and AC-42: a floating model has no steps until "Add supports"; then the steps; Undo brings the floating model back', async ({ page }) => {
  await page.goto('/');
  await sample(page, 'Floating bit').click();
  await tab(page, 'Steps').click();
  await expect(page.locator('#panel-steps .steps-error')).toHaveText('This model has floating pieces. Add supports first.');
  await expect(page.locator('.fall-warning')).toHaveText('This model has floating pieces and will fall.');
  await expect(page.locator('.fall-warning')).toBeVisible();
  await page.locator('#panel-steps').getByRole('button', { name: 'Add supports', exact: true }).click();
  await expect(status(page)).toHaveText('Added 4 cells under 1 piece. Holds, with notes.');
  await expect(page.locator('.step-count')).toHaveText('Step 1 of 5');
  await expect(page.locator('.fall-warning')).toBeHidden();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(status(page)).toHaveText('Floating bit: made 4 bricks. Will fall.');
  await expect(page.locator('#panel-steps .steps-error')).toBeVisible();
});

test('AC-40: the Steps tab: Previous, Next, the keys, the live region, and the drawings change with the step', async ({ page }) => {
  await page.goto('/');
  await sample(page, 'Mushroom').click();
  await tab(page, 'Steps').click();
  await expect(page.locator('.step-count')).toHaveText('Step 1 of 7');
  await expect(page.locator('.step-live')).toHaveText('Step 1 of 7: Layer 1. Add 1 x Brick 2 x 2 white.');
  const drawn = () => page.locator('.step-canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL());
  const first = await drawn();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.locator('.step-count')).toHaveText('Step 2 of 7');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  // Step 4 is the cap's first brick on layer 4: another drawing than step 1's stem.
  await expect(page.locator('.step-count')).toHaveText('Step 4 of 7');
  expect(await drawn()).not.toBe(first);
  await page.locator('.step-canvas').focus();
  await page.keyboard.press('End');
  await expect(page.locator('.step-live')).toHaveText('Step 7 of 7: Hanging bricks. Add 2 x Brick 1 x 3 red.');
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.step-count')).toHaveText('Step 6 of 7');
  await page.keyboard.press('Home');
  await expect(page.locator('.step-count')).toHaveText('Step 1 of 7');
  expect(await drawn()).toBe(first);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.step-count')).toHaveText('Step 2 of 7');
  await expect(page.locator('.step-iso-desc')).toHaveText('6 wide, 6 deep, 5 layers, 2 bricks');
});

test('AC-41: printed with the Steps tab open, every step follows the last with its drawing, parts and number, a page break before each new layer, and no controls', async ({ page }) => {
  await page.goto('/');
  const row = '1.1.1.1.1.1.1.1.1.1.1.1';
  const empty = '.'.repeat(23);
  await page.locator('#layer-text').fill(`layer 0\n${[row, empty, row, empty, row].join('\n')}\nlayer 1\n1${'.'.repeat(22)}\n${[empty, empty, empty, empty].join('\n')}\n`);
  await page.getByRole('button', { name: 'Make bricks', exact: true }).click();
  await expect(status(page)).toHaveText('Made 37 bricks. Holds, with notes.');
  await tab(page, 'Steps').click();
  await expect(page.locator('.step-count')).toHaveText('Step 1 of 4');
  await expect(page.locator('.print-steps')).toBeHidden();
  await page.emulateMedia({ media: 'print' });
  const steps = page.locator('.print-step');
  await expect(steps).toHaveCount(4);
  await expect(page.locator('.print-steps')).toBeVisible();
  await expect(steps.locator('h3')).toHaveText(['Step 1 of 4', 'Step 2 of 4', 'Step 3 of 4', 'Step 4 of 4']);
  await expect(steps.nth(0)).toContainText('Add: 12 x Brick 1 x 1 black');
  await expect(steps.nth(3)).toContainText('Layer 2');
  // Each step's drawing is made for print and shows.
  await expect(page.locator('.print-drawing[src^="data:image/png"]')).toHaveCount(4);
  for (let i = 0; i < 4; i += 1) {
    await expect(steps.nth(i).locator('img')).toBeVisible();
    expect(await steps.nth(i).locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  }
  const breaks = await steps.evaluateAll((els) => els.map((e) => getComputedStyle(e).breakBefore));
  expect(breaks).toEqual(['auto', 'auto', 'auto', 'page']);
  // The controls, the theme switch and the sign-in region are hidden; so are the editor and the screen's step view.
  await expect(page.locator('hw-theme-toggle')).toBeHidden();
  await expect(page.locator('#signin')).toBeHidden();
  await expect(page.locator('[role="tablist"]')).toBeHidden();
  await expect(page.locator('.steps-screen')).toBeHidden();
  await expect(page.locator('.side')).toBeHidden();
  // No lone "Downloads" heading on paper (R3.1-3).
  await expect(page.locator('.downloads-box h3')).toBeHidden();
  const shownButtons = await page.locator('main button').evaluateAll((bs) => bs.filter((b) => (b as HTMLElement).offsetParent !== null).length);
  expect(shownButtons).toBe(0);
  await page.emulateMedia({ media: 'screen' });
  await expect(page.locator('.print-steps')).toBeHidden();
  await expect(page.locator('.steps-screen')).toBeVisible();
  await expect(page.locator('.downloads-box h3')).toBeVisible();
});

test('R3.1-3: printed with a floating model, the warning stays on paper and the "Downloads" heading does not', async ({ page }) => {
  await page.goto('/');
  await sample(page, 'Floating bit').click();
  await tab(page, 'Steps').click();
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.fall-warning')).toBeVisible();
  await expect(page.locator('.downloads-box h3')).toBeHidden();
  await expect(page.locator('.downloads')).toBeHidden();
});

test('R3.1-4, R3.2-1: in Chromium, Enter pressed past the first or the last step leaves the focus on the step drawing, never steps back, and the arrows still work', async ({ page }) => {
  await page.goto('/');
  await sample(page, 'Mushroom').click();
  await tab(page, 'Steps').click();
  for (let i = 0; i < 3; i += 1) await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.locator('.step-count')).toHaveText('Step 4 of 7');
  await page.getByRole('button', { name: 'Previous', exact: true }).focus();
  for (let i = 0; i < 6; i += 1) await page.keyboard.press('Enter');
  await expect(page.locator('.step-count')).toHaveText('Step 1 of 7');
  await expect(page.locator('.step-canvas')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.step-count')).toHaveText('Step 2 of 7');
  await page.getByRole('button', { name: 'Next', exact: true }).focus();
  for (let i = 0; i < 9; i += 1) await page.keyboard.press('Enter');
  await expect(page.locator('.step-count')).toHaveText('Step 7 of 7');
  await expect(page.locator('.step-canvas')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.step-count')).toHaveText('Step 6 of 7');
  // The nearest case: a press that leaves the button enabled keeps the focus on it.
  await page.getByRole('button', { name: 'Previous', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.step-count')).toHaveText('Step 5 of 7');
  await expect(page.getByRole('button', { name: 'Previous', exact: true })).toBeFocused();
});

/**
 * R3.3-1 (AC-36): the weak join's dot in the 3D view at a phone's width. Two
 * models draw the same in every turn except the dot: in A a Red 1x4 sits on
 * one White stud (weak); in B a Light Bluish Gray stud is added under it, in a
 * pit closed on every side, so the 1x4 is on two studs and not weak, and the
 * Black slab is tiled the same (Manager's comparison, acceptance/m3.md). The
 * pixels that differ between A and B are the dot (and a little of the pit's
 * anti-aliasing, at most 4 pixels darker by under 64 in Manager's run).
 * `wall` puts a 1x4 on the weak one, so its top is covered and its dot is on
 * a side.
 */
const abModel = (w: number, d: number, weak: boolean, wall: boolean): string => {
  const row = (r: number, end: string, fill: string) => (r === 1 ? fill.repeat(w - 4) + end : fill.repeat(w));
  const layers = [
    Array.from({ length: d }, (_, r) => row(r, weak ? '...2' : '..32', '1')),
    Array.from({ length: d }, (_, r) => row(r, '5555', '.')),
    ...(wall ? [Array.from({ length: d }, (_, r) => row(r, '3333', '.'))] : []),
  ];
  return layers.map((rows, z) => `layer ${z}\n${rows.join('\n')}\n`).join('');
};

interface Drawn {
  readonly flags: string;
  readonly turns: { w: number; h: number; data: number[] }[];
}
async function drawIso(page: Page, text: string): Promise<Drawn> {
  await page.goto('/');
  await page.locator('#layer-text').fill(text);
  await page.getByRole('button', { name: 'Make bricks', exact: true }).click();
  await expect(status(page)).toContainText('Made');
  const flags = (await page.locator('.flag-list li span').allInnerTexts()).join('\n');
  await tab(page, '3D').click();
  const turns: Drawn['turns'] = [];
  for (let t = 0; t < 4; t += 1) {
    if (t > 0) await page.locator('.iso-view').getByRole('button', { name: 'Turn right', exact: true }).click();
    await expect(page.locator('.iso-canvas')).toHaveAttribute('aria-label', new RegExp(['south-west', 'south-east', 'north-east', 'north-west'][t]));
    turns.push(await page.locator('.iso-canvas').evaluate((c: HTMLCanvasElement) => ({ w: c.width, h: c.height, data: Array.from(c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data) })));
  }
  return { flags, turns };
}
/** The pixels that differ by more than `by` of 255 in some channel. */
const differing = (a: Drawn['turns'][number], b: Drawn['turns'][number], by: number): number => {
  expect([a.w, a.h]).toEqual([b.w, b.h]);
  let n = 0;
  for (let i = 0; i < a.data.length; i += 4) if (Math.max(...[0, 1, 2].map((k) => Math.abs(a.data[i + k] - b.data[i + k]))) > by) n += 1;
  return n;
};
/** The 3D view's cell from its canvas's width: ceil((w + d) cos 30° x cell + 8). */
const isoCell = (drawn: Drawn, w: number, d: number): number => Math.round((drawn.turns[0].w - 8) / ((w + d) * (Math.sqrt(3) / 2)));

// The least counts in every turn: pixels differing by more than 40 and by more than 100 of 255. Before the fix
// (d9c0b39) a top dot at cell 5 gave at most 5 and 1 in a turn, at cell 4 at most 3 and 0; with it at least 13
// and 6, and 10 and 3 (D-53). A side dot had its floor already (at least 9 and 6 before, 10 and 6 now); the top
// dot at 1280 px gave at least 13 and 8 before and 18 and 15 now.
for (const c of [
  { w: 48, d: 10, width: 375, cell: 5, wall: false, least: [8, 3], what: "a top dot on the review's 48 x 10 model" },
  { w: 48, d: 22, width: 375, cell: 4, wall: false, least: [8, 2], what: 'a top dot at the smallest cell' },
  { w: 48, d: 22, width: 375, cell: 4, wall: true, least: [8, 5], what: 'a side dot at the smallest cell' },
  { w: 48, d: 10, width: 1280, cell: 13, wall: false, least: [12, 8], what: 'the nearest case, a top dot on a desktop' },
]) {
  test(`R3.3-1 (AC-36): at ${c.width} px, ${c.what} (cell ${c.cell}) shows in all four turns of the 3D view`, async ({ browser }) => {
    const draw = async (weak: boolean): Promise<Drawn> => {
      const ctx = await browser.newContext({ viewport: { width: c.width, height: 812 }, ...(c.width < 600 ? { isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : {}) });
      try {
        return await drawIso(await ctx.newPage(), abModel(c.w, c.d, weak, c.wall));
      } finally {
        await ctx.close();
      }
    };
    const a = await draw(true);
    const b = await draw(false);
    expect(a.flags).toMatch(/Weak join: layer 2, x 45 to 48, y \d+, 1x4/);
    expect(b.flags).not.toMatch(/Weak join/);
    expect(isoCell(a, c.w, c.d)).toBe(c.cell);
    a.turns.forEach((t, k) => {
      expect(differing(t, b.turns[k], 40), `turn ${k}: pixels that differ by more than 40`).toBeGreaterThanOrEqual(c.least[0]);
      expect(differing(t, b.turns[k], 100), `turn ${k}: pixels that differ by more than 100`).toBeGreaterThanOrEqual(c.least[1]);
    });
  });
}
