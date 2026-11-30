import { expect, test } from '@playwright/test';
import { checkExamples } from '../scripts/live-check';

// AC-79: the live check's browser step against `vite preview` (the preview build): the three recorded
// examples render, and opening them asks the capture service nothing.
test('AC-79: the live check\'s examples step passes on the built page', async ({ page, baseURL }) => {
  const outcome = await checkExamples(page, `${baseURL}/`, 'https://backend-hub-wk2e.onrender.com/heard-as-check');
  expect(outcome).toEqual({ name: 'The recorded examples render', ok: true, detail: '3 examples, nothing sent to the capture service' });
});

test('AC-79: the examples step fails when an example does not render', async ({ page, baseURL }) => {
  await page.route(/\/assets\/no-alt-[^/]*\.js$/, (r) => r.abort('failed'));
  const outcome = await checkExamples(page, `${baseURL}/`, 'https://backend-hub-wk2e.onrender.com/heard-as-check');
  expect(outcome.ok).toBe(false);
});
