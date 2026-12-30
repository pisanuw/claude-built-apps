/**
 * AC-37: the walkthrough. From `#/` through levels w1-01 to w1-05 (tapping the breaks, "Set it", reading the reveal,
 * "Next level") with no sign-in and no console error, at 375 x 667 (touch) and 1280 x 800 (the two projects). A
 * growing test: milestone 1b added the step that reads the histogram from a seeded fake (e2e/helpers.ts).
 */
import { expect, test } from '@playwright/test';
import { solutionOf } from '../src/levels/index';
import { fakeAnswers, LEVELS, setOptimum, watchErrors } from './helpers';

test('a player sets levels w1-01 to w1-05 from the home screen, with no sign-in', async ({ page }, info) => {
  const touch = info.project.name === 'phone';
  const errors = watchErrors(page);
  const fake = await fakeAnswers(page);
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
    await expect(reveal.locator('.compare figure')).toHaveCount(2);
    await expect(reveal).toContainText('Greedy:');
    // the histogram from the seeded fake (AC-17): 3 at the optimum, 9 at greedy, and this player's first answer
    await expect(reveal.locator('.histogram')).toContainText('Better than 69% of players'); // 9 of 13 are higher
    await expect(reveal.locator('.histogram')).toContainText('13 answers counted');
    await expect(reveal.locator('.score-bars li.you .range')).toHaveText(String(solutionOf(level).optimum.total));
    await expect(reveal.locator('.score-bars li.you .count')).toHaveText('4');
    await expect(reveal).toContainText('Only your first answer counts in the histogram.');
    await reveal.getByRole('link', { name: 'Next level' }).click();
  }
  await expect(page.getByRole('heading', { level: 1, name: LEVELS[5].title })).toBeVisible();
  await page.goto('/#/');
  await expect(page.getByRole('link', { name: 'Continue' })).toHaveAttribute('href', '#/level/w1-06');
  await expect(page.locator('.level-link').first()).toContainText('Optimal');
  // Nobody signed in, and the game asked for no sign-in (AC-48's optional buttons stay in the top bar).
  await expect(page.locator('main').getByText(/sign in/i)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
  expect(fake.calls.filter((c) => c.startsWith('POST'))).toHaveLength(5); // one first answer a level
  errors.expectNone();
});
