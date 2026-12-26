/**
 * AC-37: the walkthrough. From `#/` through levels w1-01 to w1-05 (tapping the breaks, "Set it", reading the reveal,
 * "Next level") with no sign-in and no console error, at 375 x 667 (touch) and 1280 x 800 (the two projects). A
 * growing test: milestone 1b adds the step that reads the histogram from a seeded fake.
 */
import { expect, test } from '@playwright/test';
import { LEVELS, setOptimum, watchErrors } from './helpers';

test('a player sets levels w1-01 to w1-05 from the home screen, with no sign-in', async ({ page }, info) => {
  const touch = info.project.name === 'phone';
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Line Break' })).toBeVisible();
  await page.getByRole('link', { name: 'Play level 1' }).click();
  for (const level of LEVELS.slice(0, 5)) {
    await expect(page.getByRole('heading', { level: 1, name: level.title, exact: true })).toBeVisible();
    await setOptimum(page, level.id, touch);
    await expect(page.locator('#lb-reason')).toHaveText('Every line fits. Set it to see the best setting.');
    await page.getByRole('button', { name: 'Set it' }).click();
    const reveal = page.locator('.reveal');
    await expect(reveal.getByRole('heading', { level: 2 })).toHaveText('★ Optimal');
    await expect(reveal.locator('figure')).toHaveCount(2);
    await expect(reveal).toContainText('Greedy:');
    await reveal.getByRole('link', { name: 'Next level' }).click();
  }
  await expect(page.getByRole('heading', { level: 1, name: LEVELS[5].title })).toBeVisible();
  await page.goto('/#/');
  await expect(page.getByRole('link', { name: 'Continue' })).toHaveAttribute('href', '#/level/w1-06');
  await expect(page.locator('.level-link').first()).toContainText('Optimal');
  await expect(page.getByText(/sign in/i)).toHaveCount(0);
  errors.expectNone();
});
