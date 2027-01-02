// The picture, large: the same walk on a phone (large-phone.spec.ts) and on a computer (large.spec.ts).
import { expect, test, type Page } from '@playwright/test';
import { axe, serious } from './a11y';
import { open, withFooter } from './helpers';

const LOOKS = ['Claude in a browser', 'Claude app, Code tab', 'WhatsApp'];

export const zoom = (page: Page) => page.getByRole('button', { name: 'See the picture large' });
export const dialog = (page: Page) => page.getByRole('dialog', { name: 'The picture, large' });

/** Presses the picture itself where it shows, as a finger or a mouse does, and waits for the large one to load. */
export async function pressPicture(page: Page): Promise<void> {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator('.pv canvas').click({ position: { x: 60, y: 60 } });
  await loaded(page);
}

async function loaded(page: Page): Promise<void> {
  await expect(dialog(page)).toBeVisible();
  await page.waitForFunction(() => {
    const i = document.querySelector<HTMLImageElement>('dialog img')!;
    return i.complete && i.naturalWidth > 0;
  });
}

/** The pixels of the large picture that differ from the preview's canvas (which the saved and the shared file equal:
 * AC-13, AC-14); -1 when the sizes differ. */
export const differs = (page: Page) =>
  page.evaluate(() => {
    const i = document.querySelector<HTMLImageElement>('dialog img')!;
    const c = document.querySelector<HTMLCanvasElement>('.pv canvas')!;
    if (i.naturalWidth !== c.width || i.naturalHeight !== c.height) return -1;
    const o = new OffscreenCanvas(c.width, c.height);
    const x = o.getContext('2d')!;
    x.drawImage(i, 0, 0);
    const a = new Uint32Array(x.getImageData(0, 0, c.width, c.height).data.buffer);
    const b = new Uint32Array(c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.buffer);
    return a.reduce((n, v, k) => n + (v === b[k] ? 0 : 1), 0);
  });

async function longChat(page: Page): Promise<void> {
  await page.evaluate(() => {
    const add = [...document.querySelectorAll('button')].find((b) => b.textContent == 'Add a message')!;
    for (let i = 0; i < 12; i++) add.click();
    for (const t of document.querySelectorAll<HTMLTextAreaElement>('.msgs textarea'))
      if (!t.value) {
        t.value = 'Another line of the joke, a little longer than one line on the phone.';
        t.dispatchEvent(new Event('input'));
      }
  });
}

export function largeTests(w: number, h: number): void {
  const at = `at ${w} by ${h}`;
  test.describe(`the picture, large, ${at}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await withFooter(page);
    });

    for (const theme of ['light', 'dark'] as const)
      test(`${theme}: a press shows each look at the screen's width, or its own, sharp, the picture that is saved, one screen and whole`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: theme });
        await open(page);
        await longChat(page);
        for (const look of LOOKS) {
          await page.getByRole('button', { name: look, exact: true }).click();
          for (const whole of [false, true]) {
            await page.getByLabel('Show the whole chat').setChecked(whole);
            // The picture's own light and dark, once each way.
            await page.getByLabel('Dark picture').setChecked((theme == 'dark') != whole);
            await pressPicture(page);
            const where = `${look}, ${whole ? 'whole' : 'one screen'}`;
            expect(await differs(page), where).toBe(0);
            const box = await page.evaluate(() => {
              const d = document.querySelector('dialog')!;
              const i = d.querySelector('img')!;
              const r = i.getBoundingClientRect();
              const before = { width: r.width, natural: i.naturalWidth, ratio: r.height / r.width, own: i.naturalHeight / i.naturalWidth, sideways: d.scrollWidth - d.clientWidth, view: document.documentElement.clientWidth };
              d.scrollTop = d.scrollHeight;
              return { ...before, scrolled: d.scrollTop, bottom: i.getBoundingClientRect().bottom, height: innerHeight };
            });
            expect(Math.abs(box.width - Math.min(box.view, box.natural)), where).toBeLessThan(0.6);
            expect(Math.abs(box.ratio - box.own), where).toBeLessThan(0.01);
            expect(box.sideways, where).toBe(0);
            expect(box.scrolled, where).toBeGreaterThan(0);
            expect(box.bottom, where).toBeLessThanOrEqual(box.height + 1);
            // "Close" stays in view at the end of a long picture.
            await expect(page.getByRole('button', { name: 'Close', exact: true }), where).toBeInViewport({ ratio: 1 });
            await page.keyboard.press('Escape');
            await expect(dialog(page)).toBeHidden();
          }
        }
      });

    test('"Close", Escape and a press outside close it; a press on it does not; the focus comes back and the page has not moved', async ({ page }) => {
      await open(page);
      const closers: [string, () => Promise<void>][] = [
        ['Close', () => page.getByRole('button', { name: 'Close', exact: true }).click()],
        ['Escape', () => page.keyboard.press('Escape')],
        ['outside', () => page.mouse.click(8, 8)],
      ];
      for (const [name, close] of closers) {
        await page.evaluate(() => window.scrollTo(0, 40));
        await page.locator('.pv canvas').click({ position: { x: 60, y: 120 } });
        await loaded(page);
        await expect(page.getByRole('button', { name: 'Close', exact: true }), name).toBeFocused();
        await page.mouse.click(w / 2, h / 2);
        await expect(dialog(page), name).toBeVisible();
        // Scrolling past the end of the picture does not move the page behind.
        await page.evaluate(() => {
          const d = document.querySelector('dialog')!;
          d.scrollTop = d.scrollHeight;
        });
        await page.mouse.wheel(0, 600);
        expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY), name).toBe('hidden');
        expect(await page.evaluate(() => getComputedStyle(document.querySelector('dialog')!).overscrollBehaviorY), name).toBe('contain');
        // Tab never reaches a control of the page behind.
        for (let i = 0; i < 3; i++) {
          await page.keyboard.press('Tab');
          expect(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement?.closest('dialog')), name).toBe(true);
        }
        await close();
        await expect(dialog(page), name).toBeHidden();
        await expect(zoom(page), name).toBeFocused();
        expect(await page.evaluate(() => scrollY), name).toBe(40);
        expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY), name).not.toBe('hidden');
      }
    });

    test('by keyboard: the picture is a button; Enter opens it, the keys scroll it, Enter on "Close" closes it', async ({ page }) => {
      await open(page);
      await page.evaluate(() => (document.querySelector('hw-theme-toggle') as HTMLElement).focus());
      for (let i = 0; i < 4 && !(await zoom(page).evaluate((b) => b === document.activeElement)); i++) await page.keyboard.press('Tab');
      await expect(zoom(page)).toBeFocused();
      // The ring is drawn round the picture, not round an empty column.
      const [ring, picture] = await page.evaluate(() => [document.activeElement!, document.querySelector('.pv canvas')!].map((e) => e.getBoundingClientRect().width));
      expect(Math.abs(ring - picture)).toBeLessThan(1);
      // On a short window the focus itself scrolls the page to the picture.
      const y = await page.evaluate(() => scrollY);
      await page.keyboard.press('Enter');
      await loaded(page);
      await page.keyboard.press('End');
      await expect.poll(() => page.evaluate(() => document.querySelector('dialog')!.scrollTop)).toBeGreaterThan(0);
      expect(await page.evaluate(() => scrollY)).toBe(y);
      await page.keyboard.press('Enter');
      await expect(dialog(page)).toBeHidden();
      await expect(zoom(page)).toBeFocused();
    });

    test('shows the words typed last; a screen reader hears what it is; axe finds nothing serious, light and dark', async ({ page }) => {
      await open(page);
      await page.getByLabel('Message 1', { exact: true }).fill('Typed a moment ago');
      for (const theme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: theme });
        await pressPicture(page);
        expect(await differs(page)).toBe(0);
        await expect(dialog(page).getByRole('img')).toHaveAccessibleName(/Typed a moment ago/);
        expect(serious(await axe(page)), theme).toEqual([]);
        await page.keyboard.press('Escape');
        await expect(dialog(page)).toBeHidden();
      }
      // Closed, the chat's text is still the name of an image of its own.
      await expect(page.locator('.pv').getByRole('img')).toHaveAccessibleName(/Typed a moment ago/);
    });

    test('the hint and the main button are in the first screen with the picture, in each look', async ({ page }) => {
      await open(page);
      const hint = page.getByText('Press the picture to see it large.');
      for (const look of LOOKS) {
        await page.getByRole('button', { name: look, exact: true }).click();
        await page.evaluate(() => window.scrollTo(0, 0));
        await expect(hint).toBeVisible();
        const bottoms = await page.evaluate(() => ['button.pri', '.tip'].map((s) => document.querySelector(s)!.getBoundingClientRect().bottom));
        // On a computer the picture keeps its full 393 px, so the button is below a short window, as before.
        if (w < 821) for (const b of bottoms) expect(b, look).toBeLessThanOrEqual(h);
        // Beside the button, not under it: it costs no height.
        expect(Math.abs(bottoms[0] - bottoms[1]), look).toBeLessThan(44);
      }
    });

    test('a long press or a right click reaches the picture itself, closed and large; printing leaves the large view out', async ({ page }) => {
      await open(page);
      await page.evaluate(() => window.scrollTo(0, 0));
      const top = (sel: string) =>
        page.evaluate((s) => {
          const r = document.querySelector(s)!.getBoundingClientRect();
          const e = document.elementFromPoint(r.left + r.width / 2, Math.max(r.top, 0) + 100)!;
          const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
          return [e.tagName, e.dispatchEvent(menu), getComputedStyle(e).userSelect != 'none'];
        }, sel);
      expect(await top('.pv canvas')).toEqual(['CANVAS', true, true]);
      await pressPicture(page);
      expect(await top('dialog img')).toEqual(['IMG', true, true]);
      await page.emulateMedia({ media: 'print' });
      await expect(page.locator('dialog')).toBeHidden();
      await expect(page.locator('.pv canvas')).toBeVisible();
      await expect(page.locator('.frame button')).toBeHidden();
    });
  });
}
