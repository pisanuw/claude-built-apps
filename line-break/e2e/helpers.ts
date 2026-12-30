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

/**
 * A seeded fake of `/api/answers` for the Playwright runs (AC-17, AC-37): the function's own logic (src/server/api.ts)
 * over an in-memory store, answering every request of the page in the test's process. Each level starts with 12
 * players: 3 at the optimum and 9 at the greedy setting. `delayMs` makes it slow; `status` answers every call with
 * that status instead.
 */
import type { BrowserContext, Page as PwPage } from '@playwright/test';
import { handle } from '../src/server/api';
import { MemoryStore } from '../test/helpers/memory-store';
import { solutionOf as solution } from '../src/levels/index';

export function seededStore(): MemoryStore {
  const store = new MemoryStore();
  LEVELS.forEach((level, li) => {
    const s = solution(level);
    for (let p = 0; p < 12; p++) store.seed(level.key, (li * 100 + p + 1).toString(16).padStart(64, '0'), [...(p < 3 ? s.optimum.answer : s.greedyAnswer)], 5 + (p % 4) * 3);
  });
  return store;
}

export interface FakeAnswers {
  store: MemoryStore;
  delayMs: number;
  status: number | null;
  calls: string[];
}

export async function fakeAnswers(target: BrowserContext | PwPage, store = seededStore()): Promise<FakeAnswers> {
  const fake: FakeAnswers = { store, delayMs: 0, status: null, calls: [] };
  await target.route('**/api/answers*', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    fake.calls.push(`${req.method()} ${u.pathname}${u.search}`);
    if (fake.delayMs) await new Promise((r) => setTimeout(r, fake.delayMs));
    if (fake.status !== null) return route.fulfill({ status: fake.status, contentType: 'application/json', body: '{"error":"fake"}' });
    const res = await handle({ method: req.method(), path: `${u.pathname}${u.search}`, body: req.postData() }, () => fake.store);
    await route.fulfill({ status: res.status, headers: res.headers, body: res.body });
  });
  return fake;
}
