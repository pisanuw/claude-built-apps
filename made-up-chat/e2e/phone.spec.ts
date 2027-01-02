// The walkthrough on a touch-first phone at 375 px: AC-14 (share, with S2-1), S2-5 (Enter), S2-6 (no file sharing)
// and AC-18 (layout with the deploy's footer, tap targets).
import { expect, test } from '@playwright/test';
import { SHARE_STUB, differsFromPreview, open, withFooter } from './helpers';
import { TEST_KEY, replies, standIn } from './stand-in';

test('the phone is touch-first, as AC-14 defines it', async ({ page }) => {
  await open(page);
  expect(await page.evaluate(() => matchMedia('(hover: none) and (pointer: coarse)').matches)).toBe(true);
});

test('AC-14 and S2-1: one press right after an edit shares one PNG of the current chat, called before click() returns', async ({ page }) => {
  await page.addInitScript(SHARE_STUB, 'ok');
  await open(page);
  await expect(page.locator('button.pri')).toHaveText('Share picture');
  const result = await page.evaluate(() => {
    const w = window as unknown as { __shared: { files: File[] }[] };
    const box = document.querySelector('textarea') as HTMLTextAreaElement;
    const button = document.querySelector('button.pri') as HTMLButtonElement;
    box.value = 'Typed a moment before the press';
    box.dispatchEvent(new Event('input'));
    button.click();
    const d = w.__shared[0];
    return { calls: w.__shared.length, keys: d ? Object.keys(d) : [], files: d ? d.files.map((f) => [f.name, f.type]) : [] };
  });
  expect(result).toEqual({ calls: 1, keys: ['files'], files: [['made-up-chat.png', 'image/png']] });
  // Two frames later, the shared file is the picture as it is now, with the edit.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const b64 = await page.evaluate(async () => {
    const f = (window as unknown as { __shared: { files: File[] }[] }).__shared[0].files[0];
    const bytes = new Uint8Array(await f.arrayBuffer());
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  });
  expect(await differsFromPreview(page, b64)).toBe(0);
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', /Typed a moment before the press/);
  await expect(page.locator('.hold')).toBeHidden();
});

test('AC-14: cancelling the share sheet shows no message', async ({ page }) => {
  await page.addInitScript(SHARE_STUB, 'abort');
  await open(page);
  await page.locator('button.pri').click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared.length)).toBe(1);
  await page.evaluate(() => new Promise((r) => setTimeout(r, 50)));
  await expect(page.locator('.hold')).toBeHidden();
  await expect(page.locator('.status p:visible')).toHaveCount(0);
});

test('AC-14: any other failure shows the picture with "Press and hold the picture to save it." and a download link', async ({ page }) => {
  await page.addInitScript(SHARE_STUB, 'fail');
  await open(page);
  await page.locator('button.pri').click();
  await expect(page.getByText('Press and hold the picture to save it.')).toBeVisible();
  await expect(page.locator('.hold img')).toBeVisible();
  const link = page.getByRole('link', { name: 'Download the picture' });
  await expect(link).toHaveAttribute('download', 'made-up-chat.png');
  await expect(link).toBeFocused();
});

test('AC-14 as CR-5 words it (D-36): a share that fails after an edit shows nothing, and the next press shares the current picture', async ({ page }) => {
  await page.addInitScript(SHARE_STUB, 'held');
  await open(page);
  await page.locator('button.pri').tap();
  await page.getByLabel('Message 2', { exact: true }).fill('Edited while the share sheet was open');
  await page.evaluate(() => (window as unknown as { __failShare: () => void }).__failShare());
  await expect.poll(() => page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared.length)).toBe(1);
  await page.evaluate(() => new Promise((r) => setTimeout(r, 50)));
  await expect(page.locator('.hold')).toBeHidden();
  await page.locator('button.pri').tap();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared.length)).toBe(2);
  const b64 = await page.evaluate(async () => {
    const f = (window as unknown as { __shared: { files: File[] }[] }).__shared[1].files[0];
    const bytes = new Uint8Array(await f.arrayBuffer());
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  });
  expect(await differsFromPreview(page, b64)).toBe(0);
  // The nearest right case: a failure with no edit in between shows the picture to hold.
  await page.evaluate(() => (window as unknown as { __failShare: () => void }).__failShare());
  await expect(page.getByText('Press and hold the picture to save it.')).toBeVisible();
});

test('S2-6: a touch-first device without file sharing shows the picture to press and hold, with the download link', async ({ page }) => {
  await page.addInitScript(SHARE_STUB, 'no-files');
  await open(page);
  await expect(page.locator('button.pri')).toHaveText('Save picture');
  await page.locator('button.pri').click();
  await expect(page.getByText('Press and hold the picture to save it.')).toBeVisible();
  const img = page.locator('.hold img');
  await expect(img).toBeVisible();
  expect(await img.evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight])).toEqual([1179, 2634]);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Download the picture' }).click()]);
  expect(download.suggestedFilename()).toBe('made-up-chat.png');
  expect(await page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared.length)).toBe(0);
});

test('S2-5: on a touch-first device Enter makes a new line, and "Add a message" adds a message', async ({ page }) => {
  await open(page);
  const box = page.getByLabel('Message 2', { exact: true });
  await box.fill('First paragraph.');
  await box.press('Enter');
  await box.press('Enter');
  await page.keyboard.type('Second paragraph.');
  await expect(box).toHaveValue('First paragraph.\n\nSecond paragraph.');
  await expect(page.locator('textarea')).toHaveCount(6);
  await page.getByRole('button', { name: 'Add a message' }).tap();
  await expect(page.locator('textarea')).toHaveCount(7);
});

test('AC-18: at 375 px with the footer, no sideways scroll, the preview first, every tap target at least 44 by 44', async ({ page }) => {
  await withFooter(page);
  await open(page);
  await expect(page.locator('site-footer[data-site-footer]')).toHaveCount(1);
  for (const look of ['Claude in a browser', 'Claude app, Code tab', 'WhatsApp']) {
    await page.getByRole('button', { name: look, exact: true }).tap();
    const wide = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    expect(wide[0], look).toBeLessThanOrEqual(wide[1]);
    const order = await page.evaluate(() => [document.querySelector('.pv')!.getBoundingClientRect().top, document.querySelector('.ed')!.getBoundingClientRect().top]);
    expect(order[0]).toBeLessThan(order[1]);
    const small = await page.evaluate(() => {
      const out: string[] = [];
      const els = document.querySelectorAll('button, input, select, textarea, a, hw-theme-toggle');
      for (const el of els) {
        const e = el as HTMLElement;
        if (e.closest('[hidden]') || e.getClientRects().length === 0) continue;
        // A checkbox is pressed through its whole label.
        const target = e instanceof HTMLInputElement && e.type === 'checkbox' ? (e.closest('label') as HTMLElement) : e;
        const r = target.getBoundingClientRect();
        if (r.width < 44 || r.height < 44) out.push(`${e.outerHTML.slice(0, 80)} ${r.width}x${r.height}`);
      }
      return out;
    });
    expect(small, look).toEqual([]);
  }
  // The footer sits below the app, not beside it.
  const f = await page.locator('site-footer').boundingBox();
  const about = await page.locator('.about').boundingBox();
  expect(f!.y).toBeGreaterThan(about!.y);
});

test('AC-18 with AI replies (milestone 2): the replies fit at 375 px, and every control in them is at least 44 by 44', async ({ page }) => {
  await standIn(page, () => ({ json: replies('A reply that is long enough to wrap onto a second line on a phone', 'Two', 'Three') }));
  await withFooter(page);
  await open(page);
  await page.getByLabel('Your Anthropic API key').fill(TEST_KEY);
  await page.getByRole('button', { name: 'Keep my key' }).tap();
  await page.getByRole('button', { name: 'Add a message' }).tap();
  await page.keyboard.type('Go on then');
  await page.getByRole('button', { name: 'Suggest replies' }).tap();
  await expect(page.getByLabel('Reply 3', { exact: true })).toHaveValue('Three');
  const wide = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(wide[0]).toBeLessThanOrEqual(wide[1]);
  const small = await page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll('.ai button, .ai input, .ai textarea')) {
      const e = el as HTMLElement;
      if (e.closest('[hidden]') || e.getClientRects().length === 0) continue;
      const r = e.getBoundingClientRect();
      if (r.width < 44 || r.height < 44) out.push(`${e.outerHTML.slice(0, 80)} ${r.width}x${r.height}`);
    }
    return out;
  });
  expect(small).toEqual([]);
  await page.getByRole('button', { name: 'Use this one (reply 1)' }).tap();
  await expect(page.getByLabel('Message 8', { exact: true })).toHaveValue(/^A reply that is long/);
});

// Design guide, section 2 (D-53): on a phone the picture and the main button are both in the first screen.
for (const [w, h] of [
  [375, 667],
  [360, 640],
] as const) {
  test(`design guide: at ${w} by ${h}, with the footer, the picture and the main button are in the first screen, in each look`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await withFooter(page);
    await open(page);
    for (const look of ['Claude in a browser', 'Claude app, Code tab', 'WhatsApp']) {
      await page.getByRole('button', { name: look, exact: true }).tap();
      await page.evaluate(() => window.scrollTo(0, 0));
      const box = await page.evaluate(() => {
        const r = (s: string) => document.querySelector(s)!.getBoundingClientRect();
        return { canvas: r('.pv canvas'), button: r('button.pri'), width: document.documentElement.scrollWidth };
      });
      expect(box.button.bottom, look).toBeLessThanOrEqual(h);
      expect(box.canvas.top, look).toBeGreaterThanOrEqual(0);
      // The picture keeps its shape, and is not shrunk to a stamp.
      expect(box.canvas.height / box.canvas.width, look).toBeCloseTo(2634 / 1179, 1);
      expect(box.canvas.width, look).toBeGreaterThanOrEqual(180);
      expect(box.width, look).toBeLessThanOrEqual(w);
    }
  });
}

// R4.1-1: the height cap is for the screen-size picture only; the whole chat keeps the column's width and the page
// scrolls, as in milestone 3 (D-59). Reviewer's test, at both small sizes.
for (const [w, h] of [
  [375, 667],
  [360, 640],
] as const) {
  test(`R4.1-1: at ${w} by ${h}, with "Show the whole chat" on, a long chat is shown at the column width`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await open(page);
    const width = () => page.locator('.pv canvas').evaluate((c) => c.getBoundingClientRect().width);
    const column = await page.locator('.pv').evaluate((p) => p.getBoundingClientRect().width);
    // The nearest case the old code got right: the screen-size picture stays short, so the main button shows with it.
    expect(await width()).toBeLessThan(column - 40);
    await page.getByLabel('Show the whole chat').check();
    await page.evaluate(() => {
      const add = [...document.querySelectorAll('button')].find((b) => b.textContent == 'Add a message')!;
      for (let i = 0; i < 20; i++) add.click();
      for (const t of document.querySelectorAll<HTMLTextAreaElement>('.msgs textarea'))
        if (!t.value) {
          t.value = 'Another line of the joke, a little longer than one line on the phone.';
          t.dispatchEvent(new Event('input'));
        }
    });
    await expect(page.locator('.frame')).toHaveClass(/\bwhole\b/);
    expect(await width()).toBeGreaterThanOrEqual(300); // 62 at 7bdb2dd
    expect(Math.abs((await width()) - column)).toBeLessThanOrEqual(1);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(wide).toBeLessThanOrEqual(w);
    // Off again: the screen-size picture is short again.
    await page.getByLabel('Show the whole chat').uncheck();
    expect(await width()).toBeLessThan(column - 40);
  });
}

// R4.2-1: a whole chat that fits one screen is the same picture as the screen-size view, so it keeps the cap and the
// main button stays in the first screen.
for (const [w, h] of [
  [375, 667],
  [360, 640],
] as const) {
  test(`R4.2-1: at ${w} by ${h}, "Show the whole chat" on a chat of one short message keeps the main button in the first screen`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await open(page);
    page.on('dialog', (d) => void d.accept());
    await page.getByRole('button', { name: 'New chat' }).tap();
    await page.getByRole('button', { name: 'Add a message' }).tap();
    await page.getByLabel('Message 1', { exact: true }).fill('Hi');
    await page.getByLabel('Show the whole chat').check();
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.locator('.frame')).not.toHaveClass(/\bwhole\b/);
    expect(await page.locator('.pv canvas').evaluate((c: HTMLCanvasElement) => [c.width, c.height])).toEqual([1179, 2634]);
    const bottom = await page.locator('button.pri').evaluate((b) => b.getBoundingClientRect().bottom);
    expect(bottom).toBeLessThanOrEqual(h);
  });
}

