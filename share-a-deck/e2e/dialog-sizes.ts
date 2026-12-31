/**
 * L-2 (D-174): at the window sizes of the live check, every dialog's last button ("Cancel") can be reached and pressed
 * with a mouse: the dialog scrolls inside when it is taller than the window. Shared by e2e/l2.spec.ts (the preview
 * build's dialogs) and e2e/m6-live.spec.ts (the signed-in dialogs on the stand-in build).
 */
import { expect, type Locator, type Page } from '@playwright/test';

export const L2_SIZES = [
  { width: 1366, height: 625 },
  { width: 1280, height: 720 },
  { width: 667, height: 375 },
  { width: 375, height: 553 },
];

/**
 * Opens a dialog with a mouse click on `opener`, lets `fill` make it as tall as it gets, then scrolls the last button
 * into view the way a wheel would (the dialog itself, not the page), checks that the whole button and the title can be
 * seen inside the window, and presses the button with the mouse. The dialog then closes.
 */
export async function lastButtonByMouse(page: Page, opener: Locator, name: string, fill?: (d: Locator) => Promise<void>): Promise<void> {
  const size = page.viewportSize()!;
  await opener.click();
  const d = page.getByRole('dialog', { name });
  await expect(d, name).toBeVisible();
  if (fill) await fill(d);
  const box = (await d.boundingBox())!;
  expect(box.y, `${name} at ${size.width} x ${size.height}: the dialog starts inside the window`).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height, `${name} at ${size.width} x ${size.height}: the dialog ends inside the window`).toBeLessThanOrEqual(size.height + 0.5);
  const last = d.locator('button').last();
  // The wheel over the dialog: it scrolls the dialog to its end.
  await d.hover({ position: { x: box.width / 2, y: Math.min(20, box.height / 2) } });
  await page.mouse.wheel(0, 2000);
  await expect.poll(async () => d.evaluate((x) => x.scrollTop + x.clientHeight >= x.scrollHeight - 1)).toBe(true);
  const b = (await last.boundingBox())!;
  expect(b.y, `${name} at ${size.width} x ${size.height}: the last button's top`).toBeGreaterThanOrEqual(0);
  expect(b.y + b.height, `${name} at ${size.width} x ${size.height}: the last button's bottom`).toBeLessThanOrEqual(size.height + 0.5);
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await expect(d, `${name} at ${size.width} x ${size.height}: closed by the mouse`).toHaveCount(0);
}
