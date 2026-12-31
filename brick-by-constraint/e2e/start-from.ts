import { expect, type Locator, type Page } from '@playwright/test';

/**
 * "Start from" is one pull-down since CR-5 (AC-84 (h)): the steps that pick a sample, open a file or start drawing
 * open it first, as a visitor does. A sample's button is also found while the list is closed, to read its
 * `aria-pressed`.
 */
export const startToggle = (page: Page): Locator => page.locator('#start-toggle');

/** A sample's button, closed list or open. */
export const sampleButton = (page: Page, name: string): Locator => page.locator('.samples').getByRole('button', { name, exact: true, includeHidden: true });

/** Opens the "Start from" list, if it is closed. */
export async function openStartFrom(page: Page): Promise<void> {
  const toggle = startToggle(page);
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(page.locator('#start-list')).toBeVisible();
}

/** Opens "Start from" and picks the sample (AC-81, AC-84 (e)). */
export async function pickSample(page: Page, name: string): Promise<void> {
  await openStartFrom(page);
  await page.locator('#start-list').getByRole('button', { name, exact: true }).click();
}

/** Opens "Start from" and presses "Open a .vox file", "Open a picture" or "Draw". */
export async function chooseStart(page: Page, name: 'Open a .vox file' | 'Open a picture' | 'Draw'): Promise<void> {
  await openStartFrom(page);
  await page.locator('#start-list').getByRole('button', { name, exact: true }).click();
}

/** True when the element's whole box is inside the viewport (AC-81, AC-83: the box compared with `page.viewportSize()`). */
export async function inViewport(page: Page, locator: Locator): Promise<boolean> {
  const box = await locator.boundingBox();
  const vp = page.viewportSize()!;
  return !!box && box.y >= 0 && box.y + box.height <= vp.height && box.x >= 0 && box.x + box.width <= vp.width;
}
