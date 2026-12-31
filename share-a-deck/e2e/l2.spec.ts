/**
 * L-2 (D-174) on the preview build: the report dialog (with a reason chosen and a long note, its tallest) and "Forget
 * your key?" at the live check's window sizes; the last button of each is pressed with the mouse. The signed-in
 * dialogs are in e2e/m6-live.spec.ts.
 */
import { expect, test } from '@playwright/test';
import { L2_SIZES, lastButtonByMouse } from './dialog-sizes';

for (const size of L2_SIZES) {
  test(`L-2 at ${size.width} x ${size.height}: "Report this deck" and "Forget your key?" end with a button the mouse reaches`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/#/d/ember777cake');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sample class deck');
    await lastButtonByMouse(page, page.getByRole('button', { name: 'Report this deck' }), 'Report this deck', async (d) => {
      await d.getByRole('radio').first().check();
      await d.getByRole('textbox').fill('The third card names a pupil in my class. '.repeat(4));
    });
    await page.evaluate(() => localStorage.setItem('hintwise.anthropicKey', 'sk-ant-test-WXYZ'));
    await page.goto('/#/make');
    await expect(page.getByText('Your key ending in WXYZ is saved.')).toBeVisible();
    await lastButtonByMouse(page, page.getByRole('button', { name: 'Forget my key' }), 'Forget your key?');
    expect(await page.evaluate(() => localStorage.getItem('hintwise.anthropicKey'))).toBe('sk-ant-test-WXYZ');
  });
}
