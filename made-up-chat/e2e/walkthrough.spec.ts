// The walkthrough on a computer: AC-2, AC-3, AC-5, AC-8, AC-9, AC-11 to AC-13, AC-15, AC-16, AC-18 (keyboard) and
// AC-19, against the built app.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { FONT_ROWS } from './harness';
import { differsFromPreview, open, pixels, pngInfo } from './helpers';

const OG = readFileSync('public/og.png');
const MAX_PIXELS = 16_777_216;

test('AC-2: the 12 font files and both licences come from the app\'s own origin, unchanged', async ({ page, baseURL }) => {
  await open(page);
  for (const f of FONT_ROWS) {
    const res = await page.request.get(`${baseURL}/fonts/${f.file}`);
    expect(res.status(), f.file).toBe(200);
    expect(createHash('sha256').update(await res.body()).digest('hex'), f.file).toBe(f.sha256);
  }
  for (const l of ['OFL-SchibstedGrotesk.txt', 'OFL-Newsreader.txt']) {
    expect(await (await page.request.get(`${baseURL}/fonts/${l}`)).text()).toContain('SIL OPEN FONT LICENSE Version 1.1');
  }
  // The page itself loaded all 12.
  expect(await page.evaluate(() => [...document.fonts].filter((f) => (f.family == 'CS' || f.family == 'CF') && f.status == 'loaded').length)).toBe(12);
});

test('AC-3 and AC-4: the first look, then each look with its fields, the messages unchanged', async ({ page }) => {
  await open(page);
  const looks = page.getByRole('group', { name: 'Look' }).getByRole('button');
  await expect(looks).toHaveText(['Claude in a browser', 'Claude app, Code tab', 'WhatsApp']);
  await expect(page.getByRole('button', { name: 'Claude in a browser' })).toHaveAttribute('aria-pressed', 'true');
  const start = await pixels(page);
  const words = await page.locator('textarea').evaluateAll((t) => (t as HTMLTextAreaElement[]).map((x) => x.value));
  await page.getByRole('button', { name: 'WhatsApp', exact: true }).click();
  await expect(page.getByRole('button', { name: 'WhatsApp', exact: true })).toBeFocused();
  await expect(page.getByRole('button', { name: 'WhatsApp', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Claude in a browser' })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByLabel('Line under the name')).toBeVisible();
  await expect(page.getByLabel('Title', { exact: true })).toHaveCount(0);
  expect(await pixels(page)).not.toBe(start);
  expect(await page.locator('textarea').evaluateAll((t) => (t as HTMLTextAreaElement[]).map((x) => x.value))).toEqual(words);
  await page.getByRole('button', { name: 'Claude app, Code tab' }).click();
  await expect(page.getByLabel('Number in the ring')).toBeVisible();
  for (const name of ['Mum', 'Bug', 'Laptop']) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(page.locator('textarea').first()).not.toHaveValue('');
  }
  await expect(page.getByRole('button', { name: 'Claude in a browser' })).toHaveAttribute('aria-pressed', 'true');
  expect(await pixels(page)).toBe(start);
});

test('AC-5: adding, typing, changing who says it, moving and deleting each change the picture at once', async ({ page }) => {
  await open(page);
  let last = await pixels(page);
  const changed = async (what: string) => {
    const now = await pixels(page);
    expect(now, what).not.toBe(last);
    last = now;
  };
  await page.getByLabel('Message 6', { exact: true }).fill('Changed words');
  await changed('typing');
  await page.getByLabel('Kind of message 6').selectOption('me');
  await changed('who says it');
  await page.getByRole('button', { name: 'Move message 6 up' }).click();
  await changed('move up');
  await page.getByRole('button', { name: 'Delete message 1' }).click();
  await changed('delete');
  await page.getByRole('button', { name: 'Add a message' }).click();
  await page.keyboard.type('Added');
  await changed('add and type');
  // Enter adds a message after this one; Shift+Enter makes a new line.
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('second line');
  await expect(page.getByLabel('Message 6', { exact: true })).toHaveValue('Added\nsecond line');
  await page.keyboard.press('Enter');
  await expect(page.locator('textarea')).toHaveCount(7);
  await expect(page.getByLabel('Message 7', { exact: true })).toBeFocused();
});

test('AC-8: every field changes the picture\'s pixels', async ({ page }) => {
  await open(page);
  // A chat long enough that "Show the whole chat" makes it taller.
  for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Add a message' }).click();
  for (let i = 7; i <= 12; i++) await page.getByLabel(`Message ${i}`, { exact: true }).fill(`Message number ${i}`);
  const steps: [string, () => Promise<void>][] = [];
  const text = (label: string, value: string) => steps.push([label, () => page.getByLabel(label, { exact: true }).fill(value)]);
  const box = (label: string) => steps.push([label, () => page.getByLabel(label, { exact: true }).click()]);
  text('Title', 'Another title');
  text('Model name', 'Model X');
  text('Beside each question', '3 min ago');
  text('Open tabs', '5');
  text('Phone clock', '10:08');
  steps.push(['Beside the clock', () => page.getByLabel('Beside the clock').selectOption('silent').then(() => undefined)]);
  text('Signal bars', '1');
  text('Battery %', '90');
  box('Dark picture');
  box('Show the whole chat');
  box('“Made-up chat” under the picture');
  let last = await pixels(page);
  for (const [label, act] of steps) {
    await act();
    const now = await pixels(page);
    expect(now, label).not.toBe(last);
    last = now;
  }
  await page.getByRole('button', { name: 'Claude app, Code tab' }).click();
  last = await pixels(page);
  await page.getByLabel('Number in the ring').fill('64');
  expect(await pixels(page), 'Number in the ring').not.toBe(last);
  await page.getByRole('button', { name: 'WhatsApp', exact: true }).click();
  for (const [label, value] of [
    ['Name', 'Robin'],
    ['Line under the name', 'typing…'],
  ]) {
    last = await pixels(page);
    await page.getByLabel(label, { exact: true }).fill(value);
    expect(await pixels(page), label).not.toBe(last);
  }
  // Clamped: 250 draws as 100, the same as 100.
  await page.getByRole('button', { name: 'Claude in a browser' }).click();
  await page.getByLabel('Open tabs').fill('100');
  const hundred = await pixels(page);
  await page.getByLabel('Open tabs').fill('250');
  expect(await pixels(page)).toBe(hundred);
  await page.getByLabel('Signal bars').fill('4');
  const four = await pixels(page);
  await page.getByLabel('Signal bars').fill('9');
  expect(await pixels(page)).toBe(four);
});

test('AC-9: a photo in the WhatsApp header, "Remove photo", and a file that is not a picture', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Mum' }).click();
  const silhouette = await pixels(page);
  await page.getByLabel('Photo').setInputFiles({ name: 'abstract.png', mimeType: 'image/png', buffer: OG });
  await expect.poll(() => pixels(page)).not.toBe(silhouette);
  const withPhoto = await pixels(page);
  await page.getByLabel('Photo').setInputFiles({ name: 'notes.png', mimeType: 'image/png', buffer: Buffer.from('this is not a picture') });
  await expect(page.getByRole('alert')).toHaveText('That file is not a picture this browser can read.');
  expect(await pixels(page)).toBe(withPhoto);
  await page.getByRole('button', { name: 'Remove photo' }).click();
  expect(await pixels(page)).toBe(silhouette);
});

test('AC-10: "New chat" asks first once the chat was changed, and Cancel changes nothing', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'New chat' }).click();
  await expect(page.locator('textarea')).toHaveCount(0);
  await expect(page.getByText('Add a message to start.')).toBeVisible();
  await page.getByRole('button', { name: 'Laptop' }).click();
  await page.getByLabel('Message 1', { exact: true }).fill('Mine');
  const asked: string[] = [];
  page.once('dialog', (d) => (asked.push(d.message()), void d.dismiss()));
  await page.getByRole('button', { name: 'New chat' }).click();
  expect(asked).toEqual(['Replace the chat you have typed?']);
  await expect(page.getByLabel('Message 1', { exact: true })).toHaveValue('Mine');
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Bug' }).click();
  await expect(page.getByLabel('Message 1', { exact: true })).toHaveValue('Fix the failing test');
});

test('AC-11 and AC-13: the download is made-up-chat.png, 1179 by 2634 (2556 without the line), the preview\'s pixels, no text chunks', async ({ page }) => {
  await open(page);
  for (const [mark, height] of [
    [true, 2634],
    [false, 2556],
  ] as const) {
    if (!mark) await page.getByLabel('“Made-up chat” under the picture').uncheck();
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save picture' }).click()]);
    expect(download.suggestedFilename()).toBe('made-up-chat.png');
    const buf = readFileSync((await download.path())!);
    const info = pngInfo(buf);
    expect([info.width, info.height]).toEqual([1179, height]);
    for (const bad of ['tEXt', 'zTXt', 'iTXt', 'tIME', 'eXIf']) expect(info.chunks).not.toContain(bad);
    expect(await differsFromPreview(page, buf.toString('base64'))).toBe(0);
  }
  // The switch is not remembered.
  await page.reload();
  await expect(page.getByLabel('“Made-up chat” under the picture')).toBeChecked();
});

test('AC-12: a whole chat of 200 long messages never asks for a canvas over 16,777,216 pixels', async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => {
    const w = window as unknown as { __sizes: number[] };
    w.__sizes = [];
    for (const prop of ['width', 'height'] as const) {
      const d = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, prop)!;
      Object.defineProperty(HTMLCanvasElement.prototype, prop, {
        ...d,
        set(this: HTMLCanvasElement, v: number) {
          d.set!.call(this, v);
          w.__sizes.push(this.width * this.height);
        },
      });
    }
  });
  await open(page);
  await page.getByRole('button', { name: 'New chat' }).click();
  const long = 'A long message that goes on and on, so that the whole chat becomes far taller than one picture can be. '.repeat(4);
  await page.evaluate(
    ({ long, n }) => {
      const add = [...document.querySelectorAll('button')].find((b) => b.textContent == 'Add a message')!;
      for (let i = 0; i < n; i++) add.click();
      document.querySelectorAll('textarea').forEach((t) => {
        t.value = long;
        t.dispatchEvent(new Event('input'));
      });
    },
    { long, n: 205 },
  );
  await expect(page.locator('textarea')).toHaveCount(200);
  await expect(page.getByRole('button', { name: 'Add a message' })).toBeDisabled();
  await expect(page.getByText('A chat holds at most 200 messages.')).toBeVisible();
  // Step up through the sizes: the screen, 3x, 2x, then too long.
  const seen: string[] = [];
  for (const keep of [200, 30, 12, 3]) {
    await page.evaluate((keep) => {
      // Delete from the end until `keep` are left; each delete redraws.
      let n = document.querySelectorAll('textarea').length;
      while (n > keep) {
        (document.querySelector(`button[aria-label="Delete message ${n}"]`) as HTMLButtonElement).click();
        n--;
      }
    }, keep);
    if (!(await page.getByLabel('Show the whole chat').isChecked())) await page.getByLabel('Show the whole chat').check();
    seen.push(await page.evaluate(() => `${(document.querySelector('.pv canvas') as HTMLCanvasElement).width}`));
    if (keep == 200) {
      await expect(page.getByText('This chat is too long for one picture. Turn off Show the whole chat, or delete some messages.')).toBeVisible();
      await expect(page.locator('button.pri')).toBeDisabled();
      // The preview shows the screen-size picture, not a blank one.
      const blank = await page.evaluate(() => {
        const c = document.querySelector('.pv canvas') as HTMLCanvasElement;
        const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
        const first = d.slice(0, 4).join();
        for (let i = 0; i < d.length; i += 4 * 97) if (d.slice(i, i + 4).join() !== first) return false;
        return true;
      });
      expect(blank).toBe(false);
      expect(await page.evaluate(() => (document.querySelector('.pv canvas') as HTMLCanvasElement).height)).toBe(2634);
      // The editor keeps working.
      await page.getByLabel('Message 1', { exact: true }).fill('Still editable');
    } else {
      await expect(page.locator('button.pri')).toBeEnabled();
    }
  }
  expect(seen).toEqual(['1179', '786', '1179', '1179']);
  const sizes = await page.evaluate(() => (window as unknown as { __sizes: number[] }).__sizes);
  expect(sizes.length).toBeGreaterThan(400);
  expect(Math.max(...sizes)).toBeLessThanOrEqual(MAX_PIXELS);
});

test('AC-15: "Loading fonts…", a font that fails with "Try again", and the page without scripts', async ({ page, browser }) => {
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  let fail = true;
  await page.route('**/fonts/cf-600-italic-latin.woff2', async (route) => {
    await held;
    if (fail) await route.abort();
    else await route.continue();
  });
  // The held font delays the load event, so wait for the document only.
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Loading fonts…')).toBeVisible();
  await expect(page.locator('button.pri')).toBeDisabled();
  release();
  await expect(page.getByText('Some fonts did not load, so the picture may look different.')).toBeVisible();
  await expect(page.locator('button.pri')).toBeEnabled();
  fail = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Some fonts did not load')).toBeHidden();
  await expect(page.getByText('Loading fonts…')).toBeHidden();
  expect(await page.evaluate(() => [...document.fonts].filter((f) => f.status == 'loaded').length)).toBe(12);

  const off = await browser.newContext({ javaScriptEnabled: false });
  const p = await off.newPage();
  await p.goto(page.url());
  // Playwright's text search skips <noscript>, so find the paragraph by its class and read what is shown.
  await expect(p.locator('.noscript')).toBeVisible();
  expect(await p.locator('body').innerText()).toContain('Made-Up Chat needs JavaScript to draw the picture. Turn JavaScript on and reload the page.');
  await off.close();
});

test('AC-16: with a marker in every field and a photo, nothing leaves the page or stays in the browser', async ({ page, context, baseURL }) => {
  const requests: { method: string; url: string; body: string | null }[] = [];
  page.on('request', (r) => requests.push({ method: r.method(), url: r.url(), body: r.postData() }));
  await open(page);
  const M = 'MARKER-7f3a';
  for (const look of ['Claude in a browser', 'Claude app, Code tab', 'WhatsApp']) {
    await page.getByRole('button', { name: look, exact: true }).click();
    for (const input of await page.locator('.opts input[type="text"]').all()) await input.fill(M);
    for (const box of await page.locator('textarea').all()) await box.fill(M);
  }
  for (const t of await page.locator('.msgs input').all()) await t.fill(M);
  // The note for AI replies too: nothing is sent until "Suggest replies" is pressed (AC-25).
  await page.getByLabel('How should they sound?').fill(M);
  await page.getByLabel('Photo').setInputFiles({ name: `${M}.png`, mimeType: 'image/png', buffer: OG });
  await page.getByRole('button', { name: 'Claude in a browser' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save picture' }).click()]);
  await download.path();
  // AC-25 replaced AC-16's sentence once replies can be asked for.
  await expect(page.getByText('What you type stays on your device unless you ask for AI replies. The photo you choose never leaves it. Visits are counted without cookies.')).toBeVisible();
  const web = requests.filter((r) => /^https?:/.test(r.url));
  expect(web.length).toBeGreaterThan(10);
  for (const r of web) {
    expect(r.method, r.url).toBe('GET');
    expect(new URL(r.url).origin, r.url).toBe(new URL(baseURL!).origin);
    expect(r.url).not.toContain(M);
    expect(r.body).toBeNull();
  }
  for (const r of requests) expect(/^(https?|blob|data):/.test(r.url), r.url).toBe(true);
  const kept = await page.evaluate(async () => ({
    local: JSON.stringify({ ...localStorage }),
    session: JSON.stringify({ ...sessionStorage }),
    cookie: document.cookie,
    dbs: (await indexedDB.databases()).length,
  }));
  expect(kept).toEqual({ local: '{}', session: '{}', cookie: '', dbs: 0 });
  expect(await context.cookies()).toEqual([]);
});

test('AC-18: every control can be reached by keyboard; focus follows "Delete" and a look', async ({ page }) => {
  await open(page);
  const controls = await page.locator('main button:visible, main input:visible, main select:visible, main textarea:visible').count();
  const reached = new Set<string>();
  for (let i = 0; i < controls + 10; i++) {
    await page.keyboard.press('Tab');
    const id = await page.evaluate(() => {
      const a = document.activeElement as HTMLElement;
      if (!a.closest('main')) return '';
      a.dataset.seen = a.dataset.seen ?? String(Math.random());
      return a.dataset.seen;
    });
    if (id) reached.add(id);
  }
  const enabled = await page.locator('main button:visible:enabled, main input:visible, main select:visible, main textarea:visible').count();
  expect(reached.size).toBe(enabled);
  // Used by keyboard: Space presses a look, Enter in a box adds a message.
  await page.getByRole('button', { name: 'WhatsApp', exact: true }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'WhatsApp', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'WhatsApp', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Delete message 2' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Message 2', { exact: true })).toBeFocused();
});

test('AC-19: the header button switches the page, is remembered, and leaves the picture alone', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await open(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const before = await pixels(page);
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await pixels(page)).toBe(before);
  await page.reload();
  await expect(page.locator('button.pri')).toBeEnabled();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('button', { name: 'Switch to light mode' })).toBeVisible();
  expect(await pixels(page)).toBe(before);
});

test('R1.1-6: a browser without the canvas\'s roundRect gets a plain sentence, not a blank picture', async ({ page }) => {
  await page.addInitScript(() => {
    delete (CanvasRenderingContext2D.prototype as { roundRect?: unknown }).roundRect;
  });
  await page.goto('/');
  await expect(page.getByText('This browser is too old to draw the picture.')).toBeVisible();
  await expect(page.locator('canvas')).toHaveCount(0);
});

test('R1.2-2: an SVG with a foreignObject is refused as not a picture, and saving keeps working; a plain SVG is drawn', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Mum' }).click();
  const silhouette = await pixels(page);
  const taints = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><foreignObject width="100" height="100"><div xmlns="http://www.w3.org/1999/xhtml" style="background:red;width:100px;height:100px">x</div></foreignObject></svg>`;
  await page.getByLabel('Photo').setInputFiles({ name: 'odd.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(taints) });
  await expect(page.getByRole('alert')).toHaveText('That file is not a picture this browser can read.');
  expect(await pixels(page)).toBe(silhouette);
  const [first] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save picture' }).click()]);
  expect(pngInfo(readFileSync((await first.path())!)).width).toBe(1179);
  await expect(page.getByText('The picture could not be made. Try again.')).toBeHidden();
  const plain = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><circle cx="50" cy="50" r="40" fill="#0a7"/></svg>`;
  await page.getByLabel('Photo').setInputFiles({ name: 'circle.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(plain) });
  await expect.poll(() => pixels(page)).not.toBe(silhouette);
  await expect(page.locator('.photo .error')).toHaveText('');
  const [second] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save picture' }).click()]);
  expect(await differsFromPreview(page, readFileSync((await second.path())!).toString('base64'))).toBe(0);
});
