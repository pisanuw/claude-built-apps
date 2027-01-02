// AC-32's scan: axe-core with the WCAG 2.1 A and AA rules, run in the page as it is at that moment. Adapted from
// share-a-deck's e2e/a11y.ts (itself term-puzzle-season's).
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Page } from '@playwright/test';

const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
export const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'];

export interface AxeFinding {
  id: string;
  impact: string | null;
  nodes: string[];
}

/** axe's violations on the page as it is now. axe is added with `evaluate`, which the page's policy does not stop. */
export async function axe(page: Page): Promise<AxeFinding[]> {
  if (!(await page.evaluate(() => 'axe' in window))) await page.evaluate(readFileSync(AXE, 'utf8'));
  return page.evaluate(async (tags) => {
    const w = window as unknown as {
      axe: { run: (c: Document, o: unknown) => Promise<{ violations: { id: string; impact: string | null; nodes: { target: string[] }[] }[] }> };
    };
    const r = await w.axe.run(document, { runOnly: { type: 'tag', values: tags } });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 5) }));
  }, TAGS);
}

/** AC-32's "serious or critical". */
export const serious = (f: AxeFinding[]): AxeFinding[] => f.filter((v) => v.impact === 'serious' || v.impact === 'critical');
