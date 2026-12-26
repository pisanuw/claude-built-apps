import { expect, type Page } from '@playwright/test';
import { LEVELS, solutionOf } from '../src/levels/index';

export { LEVELS };

/** The optimal breaks of a level (positions, 1-based). */
export const optimumOf = (id: string): readonly number[] => {
  const level = LEVELS.find((l) => l.id === id);
  if (!level) throw new Error(id);
  return solutionOf(level).optimum.answer;
};

/** Collects console errors and page errors; `expectNone` fails the test on any. */
export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return { expectNone: () => expect(errors).toEqual([]) };
}

/** Taps (on a touch screen) or clicks the word with this index. */
export async function tapWord(page: Page, i: number, touch: boolean) {
  const w = page.locator(`.play .editor .w[data-i="${i}"]`);
  if (touch) await w.tap();
  else await w.click();
}

/** Places the optimal breaks of a level, from an unset paragraph. */
export async function setOptimum(page: Page, id: string, touch: boolean) {
  for (const k of optimumOf(id)) await tapWord(page, k - 1, touch);
}

export const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
