import fs from 'node:fs';
import zlib from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import { voxBytes } from '../test/vox-writer';
import { inViewport, pickSample, sampleButton } from './start-from';

/**
 * Milestone 2 on `vite preview`: a sample is one click and the result comes
 * into view at 1280 x 800 and at 375 x 812 (AC-81), files and a picture
 * decoded by the browser (AC-26), the editor by touch (AC-27), Undo and Redo
 * (AC-28), the draft across a reload and with storage blocked (AC-29), the
 * isometric view (AC-30), and the page's labels kept out of the sign-in
 * panel (R1.1-3).
 */

const make = (page: Page) => page.getByRole('button', { name: 'Make bricks', exact: true });
const sample = sampleButton;
const status = (page: Page) => page.locator('#results-status');

/** A real PNG (8-bit RGBA, no filter), for the browser's own decoder. */
function png(w: number, h: number, pixel: (x: number, y: number) => [number, number, number, number]): Buffer {
  const crcOf = (b: Buffer) => zlib.crc32(b);
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crcOf(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const raw = Buffer.alloc(h * (1 + 4 * w));
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) raw.set(pixel(x, y), y * (1 + 4 * w) + 1 + 4 * x);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** The status line's box is inside the viewport. */
async function inView(page: Page): Promise<boolean> {
  const box = await status(page).boundingBox();
  const vp = page.viewportSize()!;
  return !!box && box.y >= 0 && box.y + box.height <= vp.height && box.x >= 0 && box.x + box.width <= vp.width;
}

for (const size of [
  { width: 1280, height: 800 },
  { width: 375, height: 812 },
]) {
  test.describe(`AC-81 at ${size.width} x ${size.height}`, () => {
    test.use({ viewport: size });

    test('a click on a sample makes its bricks, selects it, and the status line with the count is in view within 5 seconds', async ({ page }) => {
      await page.goto('/');
      const start = Date.now();
      await pickSample(page, 'Arch');
      await expect(status(page)).toHaveText('Arch: made 10 bricks. Holds together.', { timeout: 5000 });
      await expect.poll(() => inView(page), { timeout: 5000 }).toBe(true);
      expect(Date.now() - start).toBeLessThan(5000);
      // CR-4, from M7: the turning view's canvas and its "Pause" button are in view too (AC-83); CR-5: the closed
      // "Start from" names the sample (AC-84).
      await expect.poll(() => inViewport(page, page.locator('.turn-canvas')), { timeout: 5000 }).toBe(true);
      expect(await inViewport(page, page.locator('.turn-pause'))).toBe(true);
      await expect(page.locator('#start-toggle')).toHaveText('Start from: Arch');
      await expect(page.locator('#start-toggle')).toHaveAttribute('aria-expanded', 'false');
      await expect(sample(page, 'Arch')).toHaveAttribute('aria-pressed', 'true');
      for (const other of ['Pyramid', 'Mushroom', 'Tower with a window', 'Floating bit', 'Letter F']) await expect(sample(page, other)).toHaveAttribute('aria-pressed', 'false');
      // The selected mark is not colour alone: a heavier outline than the others.
      const border = (name: string) => sample(page, name).evaluate((b) => parseFloat(getComputedStyle(b).borderTopWidth));
      expect(await border('Arch')).toBeGreaterThan(await border('Pyramid'));
      await expect(page.locator('.layer-view canvas')).toBeVisible();
      await expect(page.locator('table.parts tfoot td')).toHaveText('10');
      // Another sample replaces the bricks with its own.
      await pickSample(page, 'Pyramid');
      await expect(status(page)).toHaveText('Pyramid: made 10 bricks. Holds together.');
      await expect(sample(page, 'Arch')).toHaveAttribute('aria-pressed', 'false');
      await expect.poll(() => inView(page), { timeout: 5000 }).toBe(true);
    });

    test('after "Make bricks" on a typed model, the same line is in view within 5 seconds; under reduced motion the scroll is at once', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/');
      await page.locator('#layer-text').fill(`layer 0\n${Array.from({ length: 6 }, () => '5555').join('\n')}\n`);
      const start = Date.now();
      await make(page).click();
      await expect(status(page)).toHaveText(/^Made \d+ bricks?\. (Holds together|Holds, with notes|Will fall)\.$/, { timeout: 5000 });
      // Reduced motion: no smooth scroll to wait for, so the line is in view as soon as it is written.
      expect(await inView(page)).toBe(true);
      expect(Date.now() - start).toBeLessThan(5000);
      await expect(page.locator('.samples [aria-pressed="true"]')).toHaveCount(0);
    });
  });
}

test('AC-28: painting a cell after "Make bricks" takes the bricks, the parts and the downloads away; a pick over a model with bricks is one Undo, and Redo brings the sample back', async ({ page }) => {
  await page.goto('/');
  await page.locator('#layer-text').fill('layer 0\n55\n55\n');
  await make(page).click();
  await expect(status(page)).toHaveText('Made 1 brick. Holds together.');
  await page.getByRole('tab', { name: 'Parts', exact: true }).click();
  await expect(page.locator('table.parts')).toBeVisible();
  const grid = page.locator('#draw-grid');
  await grid.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  await expect(page.locator('table.parts')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'LDraw file', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Parts list (CSV)', exact: true })).toHaveCount(0);
  await expect(status(page)).toHaveText('No bricks yet. Press Make bricks.');
  // Undo brings the bricks back, then the pick over them is one step.
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(status(page)).toHaveText('Made 1 brick. Holds together.');
  await pickSample(page, 'Letter F');
  await expect(status(page)).toHaveText(/^Letter F: made \d+ bricks\. (Holds together|Holds, with notes|Will fall)\.$/);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('#layer-text')).toHaveValue('layer 0\n55\n55\n');
  await expect(status(page)).toHaveText('Made 1 brick. Holds together.');
  await expect(page.locator('table.parts tfoot td')).toHaveText('1');
  // Ctrl+Shift+Z outside the text box is Redo.
  await page.locator('h1').click();
  await page.keyboard.press('Control+Shift+Z');
  await expect(status(page)).toHaveText(/^Letter F: made \d+ bricks\. (Holds together|Holds, with notes|Will fall)\.$/);
  await expect(sample(page, 'Letter F')).toHaveAttribute('aria-pressed', 'true');
  // Inside the text box Ctrl+Z is the box's own undo.
  await page.locator('#layer-text').press('End');
  await page.locator('#layer-text').pressSequentially('#');
  await page.locator('#layer-text').press('Control+Z');
  await expect(page.locator('#layer-text')).toHaveValue(fs.readFileSync('src/samples/letter-f.txt', 'utf8'));
});

test('AC-26: a .vox file, a PNG decoded by the browser with its settings, a refused file, and a .vox dropped on the page', async ({ page }) => {
  await page.goto('/');
  const voxels: [number, number, number, number][] = [];
  for (let x = 0; x < 60; x += 1) voxels.push([x, 0, 0, 1], [x, 1, 0, 1]);
  await page.locator('#open-vox').setInputFiles({ name: 'long wall.vox', mimeType: 'application/octet-stream', buffer: Buffer.from(voxBytes({ models: [{ size: [60, 2, 1], voxels }] })) });
  await expect(page.locator('#model-status')).toHaveText('30 wide, 1 deep, 1 layer, 30 cells');
  await expect(page.locator('.notes li')).toHaveText(['This model is 60 wide. It was scaled down by 2 to fit.']);
  await expect(page.locator('#layer-text')).toHaveValue(/^layer 0\n2{30}\n$/);
  await expect(status(page)).toHaveText('No bricks yet. Press Make bricks.');
  await make(page).click();
  await expect(status(page)).toHaveText(/^Made \d+ bricks\. (Holds together|Holds, with notes|Will fall)\.$/);

  // A picture: a white square on black, 40 x 20 pixels, decoded by the browser.
  const pic = png(40, 20, (x, y) => (x >= 10 && x < 20 && y < 10 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
  await page.locator('#open-picture').setInputFiles({ name: 'square.png', mimeType: 'image/png', buffer: pic });
  await expect(page.locator('#model-status')).toHaveText('40 wide, 20 deep, 8 layers, 800 cells');
  await expect(page.locator('.picture-controls')).toBeVisible();
  await expect(page.getByLabel('Height levels', { exact: true })).toHaveValue('8');
  await expect(page.getByLabel('Invert (Dark is tall)', { exact: true })).not.toBeChecked();
  await expect(status(page)).toHaveText('No bricks yet. Press Make bricks.');
  // The white square is at the picture's top, which is the north: the first rows of layer 0.
  const text = await page.locator('#layer-text').inputValue();
  expect(text.split('\n')[1]).toBe('.'.repeat(10) + '2'.repeat(10) + '.'.repeat(20));
  expect(text.split('\n')[20]).toBe('.'.repeat(40));
  await make(page).click();
  await page.getByRole('tab', { name: 'Parts', exact: true }).click();
  await expect(page.locator('table.parts')).toBeVisible();
  await page.getByLabel('Height levels', { exact: true }).fill('2');
  await page.getByLabel('Height levels', { exact: true }).press('Tab');
  await expect(page.locator('#model-status')).toHaveText('40 wide, 20 deep, 2 layers, 200 cells');
  await expect(page.locator('table.parts')).toHaveCount(0);
  await page.getByLabel('Invert (Dark is tall)', { exact: true }).check();
  await expect(page.locator('#model-status')).toHaveText('40 wide, 20 deep, 2 layers, 1,400 cells');
  await page.getByLabel('Colour', { exact: true }).first().selectOption({ label: 'Blue' });
  await expect(page.locator('#layer-text')).toHaveValue(/^layer 0\ne/);

  // A refused file: the sentence, and the model unchanged.
  const before = await page.locator('#layer-text').inputValue();
  await page.locator('#open-picture').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not a picture') });
  await expect(page.locator('#model-status')).toHaveText('This file is not a .vox file, a PNG or a JPEG. Your current model is unchanged.');
  await expect(page.locator('#layer-text')).toHaveValue(before);
  const huge = Buffer.from(png(1, 1, () => [0, 0, 0, 255]));
  huge.writeUInt32BE(5000, 16);
  huge.writeUInt32BE(5000, 20);
  await page.locator('#open-picture').setInputFiles({ name: 'huge.png', mimeType: 'image/png', buffer: huge });
  await expect(page.locator('#model-status')).toHaveText('This picture is 5,000 pixels on its longer side. The most is 4,096. Your current model is unchanged.');
  await expect(page.locator('#layer-text')).toHaveValue(before);

  // A .vox file dropped on the page.
  const bytes = [...voxBytes({ models: [{ size: [2, 1, 1], voxels: [[0, 0, 0, 1], [1, 0, 0, 1]] }] })];
  const dt = await page.evaluateHandle((b) => {
    const d = new DataTransfer();
    d.items.add(new File([new Uint8Array(b)], 'dropped.vox'));
    return d;
  }, bytes);
  await page.dispatchEvent('main', 'drop', { dataTransfer: dt });
  await expect(page.locator('#model-status')).toHaveText('2 wide, 1 deep, 1 layer, 2 cells');
  await make(page).click();
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'LDraw file', exact: true }).click()]);
  expect(d.suggestedFilename()).toBe('dropped.ldr');
});

test.describe('AC-27 by touch at 375 px', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

  test('a tap paints a cell, and the box shows the same model', async ({ page }) => {
    await page.goto('/');
    const grid = page.locator('#draw-grid');
    await grid.scrollIntoViewIfNeeded();
    const box = (await grid.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(375);
    // The north-west cell is the top-left one.
    await grid.tap({ position: { x: box.width / 16, y: box.height / 16 } });
    await expect(page.locator('#model-status')).toHaveText('8 wide, 8 deep, 4 layers, 1 cell');
    await expect(page.locator('#layer-text')).toHaveValue(/^layer 0\n5\.{7}\n/);
    await expect(page.locator('#editor-live')).toHaveText('Layer 1, x 1, y 8: red');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});

test('AC-29: the draft comes back after a reload; "Start over" asks, then empties it; with storage blocked the page works and says so', async ({ page, context }) => {
  await page.goto('/');
  await pickSample(page, 'Mushroom');
  await expect(status(page)).toHaveText('Mushroom: made 14 bricks. Holds, with notes.');
  await page.reload();
  await expect(page.locator('#layer-text')).toHaveValue(fs.readFileSync('src/samples/mushroom.txt', 'utf8'));
  await expect(status(page)).toHaveText('Mushroom: made 14 bricks. Holds, with notes.');
  await expect(page.locator('table.parts tfoot td')).toHaveText('14');
  await page.getByRole('button', { name: 'Start over', exact: true }).click();
  await expect(page.getByText('Start over? This empties your model')).toBeVisible();
  await page.getByRole('button', { name: 'Yes, start over', exact: true }).click();
  await expect(page.locator('#layer-text')).toHaveValue('');
  await page.reload();
  await expect(page.locator('#layer-text')).toHaveValue('');
  await expect(status(page)).toHaveText('No bricks yet. Press Make bricks.');

  const blocked = await context.newPage();
  await blocked.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
  });
  await blocked.goto('/');
  await expect(blocked.locator('#draft-status')).toHaveText('Your work is not kept in this browser.');
  await pickSample(blocked, 'Arch');
  await expect(status(blocked)).toHaveText('Arch: made 10 bricks. Holds together.');
});

test('AC-30: the isometric view turns by its buttons and keys, limits the layers, has a name and a description, and redraws with the theme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await pickSample(page, 'Letter F');
  // From M3 the 3D view is in its tab (D-38).
  await page.getByRole('tab', { name: '3D', exact: true }).click();
  const iso = page.locator('.iso-canvas');
  await expect(iso).toBeVisible();
  await expect(iso).toHaveAttribute('aria-label', 'The model in 3D, seen from the south-west');
  await expect(page.locator('.iso-desc')).toHaveText(/^4 wide, 5 deep, 4 layers, \d+ bricks$/);
  const pixels = () => iso.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  const first = await pixels();
  await page.getByRole('button', { name: 'Turn right', exact: true }).click();
  await expect(iso).toHaveAttribute('aria-label', 'The model in 3D, seen from the south-east');
  expect(await pixels()).not.toBe(first);
  await iso.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(iso).toHaveAttribute('aria-label', 'The model in 3D, seen from the south-west');
  expect(await pixels()).toBe(first);
  await page.getByLabel('Show up to layer', { exact: true }).selectOption('1');
  await expect(iso).toHaveAttribute('aria-label', 'The model in 3D, seen from the south-west, layers 1 to 1');
  const corner = () => iso.evaluate((c: HTMLCanvasElement) => [...c.getContext('2d')!.getImageData(1, 1, 1, 1).data].slice(0, 3).join(','));
  const light = await corner();
  await page.locator('header hw-theme-toggle').locator('button').click();
  await expect.poll(corner).not.toBe(light);
  const token = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--canvas-bg').trim());
  expect(await corner()).toBe([1, 3, 5].map((i) => parseInt(token.slice(i, i + 2), 16)).join(','));
});

test('AC-30: when the canvas cannot be drawn, the page says so and the lists still work', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto('/');
  await pickSample(page, 'Arch');
  await expect(page.locator('.iso-view .canvas-error')).toHaveText('Your browser could not draw the model. The lists below still work.');
  await expect(page.locator('.layer-view .canvas-error')).toBeVisible();
  await expect(page.locator('table.parts tfoot td')).toHaveText('10');
});

test("R1.1-3: the page's label style stays inside main; a label in the sign-in region keeps the template's look", async ({ page }) => {
  await page.goto('/');
  const styles = await page.evaluate(() => {
    const inSignin = document.createElement('label');
    inSignin.textContent = 'Sign-in code';
    document.getElementById('signin')!.append(inSignin);
    const inMain = document.createElement('label');
    inMain.textContent = 'x';
    document.querySelector('main')!.append(inMain);
    const s = (e: Element) => {
      const c = getComputedStyle(e);
      return `${c.display} ${c.marginTop} ${c.fontWeight}`;
    };
    return { signin: s(inSignin), main: s(inMain) };
  });
  expect(styles.signin).toBe('inline 0px 400');
  expect(styles.main).toBe('block 12px 600');
});
