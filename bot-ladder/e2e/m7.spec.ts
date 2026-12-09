/**
 * Milestone 7: the measure of AC-76's tables (R6b.2-3 (1), Manager's minor (d) of m6b). A browser breaks a line after
 * a hyphen ("self-" / "declared", "Ann-" / "Marie"), which reads well and is not a broken word; a word laid out a
 * letter a line still is.
 */
import { expect, test } from '@playwright/test';
import { brokenWords } from './a11y';

test('R6b.2-3 (1): brokenWords passes a break after a hyphen and still reports a word broken letter by letter', async ({ page }) => {
  await page.setContent(`<!doctype html><style>
    table { table-layout: fixed; border-collapse: collapse; font: 16px sans-serif; }
    td { overflow-wrap: normal; word-break: normal; vertical-align: top; }
    .narrow { width: 60px; }
    .letters { width: 12px; word-break: break-all; }
  </style>
  <table><tr><td class="narrow">self-declared</td><td class="narrow">Ann-Marie</td><td class="letters">1000</td></tr></table>`);
  // Each hyphenated name is on two lines, broken right after its hyphen.
  const lines = await page.evaluate(() => [...document.querySelectorAll('td.narrow')].map((td) => {
    const r = document.createRange();
    r.selectNodeContents(td);
    return new Set([...r.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top))).size;
  }));
  expect(lines).toEqual([2, 2]);
  expect(await brokenWords(page)).toEqual(['"1000" over 4 lines']);
});
