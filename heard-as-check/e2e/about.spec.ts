import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';

// The introduction and the About page (owner, 20 Dec 2026), on `vite preview` in preview mode.
// axe as polish.spec.ts runs it (importing that file would run its tests here too).
const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
async function axe(page: Page): Promise<{ id: string; nodes: string[] }[]> {
  if (!(await page.evaluate(() => 'axe' in window))) await page.addScriptTag({ path: AXE });
  return page.evaluate(async (tags) => {
    const w = window as unknown as { axe: { run: (c: Document, o: unknown) => Promise<{ violations: { id: string; nodes: { target: string[] }[] }[] }> } };
    const r = await w.axe.run(document, { runOnly: { type: 'tag', values: tags } });
    return r.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 5) }));
  }, TAGS);
}
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('the introduction is on the first screen at 1280 x 900 and its link opens the About page, which a reload keeps', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const more = page.locator('main > .intro .intro-more a');
  await expect(more).toHaveText('About Heard-As Check');
  const box = (await more.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(900);
  await more.click();
  await expect(page).toHaveURL(/#about$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('About Heard-As Check');
  await expect(page).toHaveTitle('About Heard-As Check');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('About Heard-As Check');
  await page.getByRole('link', { name: 'Back to the check' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Heard-As Check');
  await expect(page.getByRole('button', { name: 'A figure with no description', exact: true })).toBeVisible();
});

for (const theme of ['light', 'dark'] as const) {
  test(`the About page at 375 px in the ${theme} theme: axe clean, one h1, nothing sideways`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.addInitScript((t) => {
      try {
        localStorage.setItem('hw-theme', t);
      } catch {
        /* blocked */
      }
    }, theme);
    await page.goto('/#about');
    await expect(page.locator('#about-heading')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
    expect(await page.getByRole('heading', { level: 1 }).count()).toBe(1);
    expect(await axe(page)).toEqual([]);
    expect(await sideways(page)).toBe(0);
    // The home screen's intro is near the top on a phone too.
    await page.goto('/');
    const intro = (await page.locator('main > .intro').boundingBox())!;
    expect(intro.y).toBeLessThan(400);
    expect(await axe(page)).toEqual([]);
  });
}
