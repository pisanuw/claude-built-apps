// Milestone 4, polish: AC-32 (axe in light and dark, with the editor filled and with the replies open), the empty and
// error states scanned too, the page's layout while the scripts are late (AC-31's shift), and the design guide's
// checks a browser is needed for: a visible focus ring, forced colours and print (docs/design-guide.md, section 9; D-53).
// Every request to api.anthropic.com is answered by the stand-in; no real key is used.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { axe, serious, type AxeFinding } from './a11y';
import { open, withFooter } from './helpers';
import { TEST_KEY, apiError, replies, standIn } from './stand-in';

const OG = readFileSync('public/og.png');

/** Opens the page in the given theme, as a first visit on a device set to it (the platform's switch follows it). */
async function openIn(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.emulateMedia({ colorScheme: theme });
  await open(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

/** Scans, records every finding (minor ones too) on the test, and returns the serious and critical ones. */
async function scan(page: Page, where: string): Promise<AxeFinding[]> {
  const all = await axe(page);
  test.info().annotations.push({ type: `axe: ${where}`, description: all.length ? JSON.stringify(all) : 'no violation' });
  return serious(all);
}

/** Every field of every look filled, a message of a kind the look does not draw, a photo and the note. */
async function fillEditor(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'WhatsApp', exact: true }).click();
  await page.getByLabel('Name', { exact: true }).fill('Aunt Prudence');
  await page.getByLabel('Line under the name').fill('online');
  await page.getByLabel('Photo').setInputFiles({ name: 'abstract.png', mimeType: 'image/png', buffer: OG });
  await page.getByLabel('Phone clock').fill('10:10');
  await page.getByLabel('Beside the clock').selectOption('silent');
  await page.getByLabel('Signal bars').fill('3');
  await page.getByLabel('Battery %').fill('12');
  await page.getByLabel('Message 1', { exact: true }).fill('Did you feed the goldfish?');
  await page.getByLabel('Time of message 1').fill('08:02');
  await page.getByLabel('Emoji reaction to message 1').fill('🐟');
  await page.getByLabel('Show the whole chat').check();
  await page.getByRole('button', { name: 'Claude in a browser', exact: true }).click();
  await page.getByLabel('Title', { exact: true }).fill('Goldfish care');
  await page.getByLabel('Model name').fill('A made-up model');
  await page.getByLabel('Open tabs').fill('7');
  // A step: drawn in the two Claude looks, and marked "not shown in this look" in WhatsApp.
  await page.getByLabel('Kind of message 2').selectOption('step');
  await page.getByLabel('How should they sound?').fill('dry, like a butler');
}

for (const theme of ['light', 'dark'] as const) {
  test(`AC-32 (${theme}): axe finds nothing serious or critical with the editor filled, in each look`, async ({ page }) => {
    await withFooter(page);
    await openIn(page, theme);
    expect(await scan(page, `${theme}, first visit`)).toEqual([]);
    await fillEditor(page);
    expect(await scan(page, `${theme}, editor filled, Claude in a browser`)).toEqual([]);
    for (const look of ['Claude app, Code tab', 'WhatsApp']) {
      await page.getByRole('button', { name: look, exact: true }).click();
      if (look == 'WhatsApp') await expect(page.getByText('not shown in this look', { exact: true })).toBeVisible();
      expect(await scan(page, `${theme}, editor filled, ${look}`)).toEqual([]);
    }
  });

  test(`AC-32 (${theme}): axe finds nothing serious or critical with the replies open, and with a failure's sentence`, async ({ page }) => {
    await standIn(page, (n) => (n == 1 ? { json: replies('Certainly, madam.', 'The goldfish is thriving.', 'I fed it twice, to be safe.') } : apiError(529, 'overloaded_error', 'Overloaded')));
    await withFooter(page);
    await openIn(page, theme);
    await fillEditor(page);
    await page.getByRole('button', { name: 'Add a message' }).click();
    await page.keyboard.type('And the cat?');
    await page.getByLabel('Your Anthropic API key').fill(TEST_KEY);
    await page.getByRole('button', { name: 'Keep my key' }).click();
    await page.getByRole('button', { name: 'Suggest replies' }).click();
    await expect(page.getByLabel('Reply 3', { exact: true })).toHaveValue('I fed it twice, to be safe.');
    expect(await scan(page, `${theme}, replies open`)).toEqual([]);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText('Anthropic could not answer just now. Try again in a moment.')).toBeVisible();
    expect(await scan(page, `${theme}, a failure's sentence with the replies open`)).toEqual([]);
  });

  test(`AC-32 (${theme}): the empty and error states have nothing serious or critical either`, async ({ page }) => {
    await openIn(page, theme);
    page.on('dialog', (d) => void d.accept());
    await page.getByRole('button', { name: 'New chat' }).click();
    await expect(page.getByText('Add a message to start.')).toBeVisible();
    expect(await scan(page, `${theme}, an empty chat`)).toEqual([]);
    await page.getByRole('button', { name: 'WhatsApp', exact: true }).click();
    await page.getByLabel('Photo').setInputFiles({ name: 'notes.png', mimeType: 'image/png', buffer: Buffer.from('this is not a picture') });
    await expect(page.getByRole('alert')).toHaveText('That file is not a picture this browser can read.');
    expect(await scan(page, `${theme}, a photo that is not a picture`)).toEqual([]);
    // A chat too long for one picture: the main button is disabled and the sentence shows.
    await page.getByLabel('Show the whole chat').check();
    await page.evaluate(() => {
      const add = [...document.querySelectorAll('button')].find((b) => b.textContent == 'Add a message')!;
      for (let i = 0; i < 80; i++) add.click();
      for (const t of document.querySelectorAll<HTMLTextAreaElement>('.msgs textarea')) {
        t.value = 'A long line about the weather. '.repeat(20);
        t.dispatchEvent(new Event('input'));
      }
    });
    await expect(page.getByText('This chat is too long for one picture.', { exact: false })).toBeVisible();
    expect(await scan(page, `${theme}, too long for one picture`)).toEqual([]);
  });
}

test('AC-31: with the scripts held until after the first paint, the footer does not jump (layout shift under 0.1)', async ({ page }) => {
  await withFooter(page);
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/assets/*.js', async (route) => {
    await held;
    await route.continue();
  });
  await page.addInitScript(() => {
    const w = window as unknown as { __shift: number; __painted: boolean };
    w.__shift = 0;
    w.__painted = false;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) if (!e.hadRecentInput) w.__shift += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
    new PerformanceObserver(() => (w.__painted = true)).observe({ type: 'paint', buffered: true });
  });
  await page.goto('/', { waitUntil: 'commit' });
  await page.waitForFunction(() => (window as unknown as { __painted: boolean }).__painted);
  // The first paint, before any script: the header, and the footer below the first screen.
  const footerTop = await page.locator('site-footer').evaluate((f) => f.getBoundingClientRect().top);
  expect(footerTop).toBeGreaterThanOrEqual(await page.evaluate(() => innerHeight));
  release();
  await expect(page.locator('button.pri')).toBeEnabled();
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const shift = await page.evaluate(() => (window as unknown as { __shift: number }).__shift);
  test.info().annotations.push({ type: 'layout shift', description: String(shift) });
  expect(shift).toBeLessThan(0.1);
});

test('design guide, section 9: a visible focus ring on every kind of control reached by Tab', async ({ page }) => {
  await open(page);
  const seen = new Set<string>();
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    const ring = await page.evaluate(() => {
      const e = document.activeElement as HTMLElement | null;
      const inner = (e?.shadowRoot?.activeElement as HTMLElement | null) ?? e;
      if (!inner || inner === document.body) return null;
      const s = getComputedStyle(inner);
      return { kind: `${inner.tagName.toLowerCase()}${inner.getAttribute('type') ? `[${inner.getAttribute('type')}]` : ''}`, style: s.outlineStyle, width: parseFloat(s.outlineWidth) };
    });
    if (!ring) continue;
    expect(ring.style, ring.kind).not.toBe('none');
    expect(ring.width, ring.kind).toBeGreaterThanOrEqual(2);
    seen.add(ring.kind);
  }
  for (const kind of ['button', 'button[button]', 'input[text]', 'select', 'textarea', 'input[checkbox]']) if (!seen.has(kind)) test.info().annotations.push({ type: 'not reached in 40 tabs', description: kind });
  expect(seen.has('button[button]')).toBe(true);
  expect(seen.has('input[text]')).toBe(true);
  expect(seen.has('textarea')).toBe(true);
});

test('design guide, section 9: in forced colours the chosen look keeps a border of its own; print gives the picture alone', async ({ page }) => {
  await open(page);
  const border = (name: string) => page.getByRole('button', { name, exact: true }).evaluate((b) => getComputedStyle(b).borderTopColor);
  const weight = (name: string) => page.getByRole('button', { name, exact: true }).evaluate((b) => getComputedStyle(b).fontWeight);
  // Without forced colours: the chosen look's border is the text colour, with a heavier weight; the accent is not used.
  expect(await border('Claude in a browser')).not.toBe(await border('WhatsApp'));
  expect(await weight('Claude in a browser')).toBe('600');
  expect(await weight('WhatsApp')).toBe('400');
  await page.emulateMedia({ forcedColors: 'active' });
  expect(await border('Claude in a browser')).not.toBe(await border('WhatsApp'));
  expect(await weight('Claude in a browser')).toBe('600');
  await page.emulateMedia({ forcedColors: 'none', media: 'print' });
  await expect(page.locator('.pv canvas')).toBeVisible();
  for (const hidden of ['.ed', 'button.pri', 'hw-theme-toggle']) await expect(page.locator(hidden)).toBeHidden();
  const w = await page.locator('.pv canvas').evaluate((c) => c.getBoundingClientRect().width);
  expect(w).toBeGreaterThan(300);
  expect(w).toBeLessThanOrEqual(393);
});
