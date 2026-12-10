import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Page } from '@playwright/test';

/**
 * Shared checks for milestone 6's steps (AC-75, AC-76): axe with the WCAG 2.1 AA tags, the page's sideways scroll,
 * and every visible control smaller than 44 by 44 px. The same measures as heard-as-check's polish steps.
 */
const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
export const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

export interface AxeFinding {
  id: string;
  impact: string | null;
  nodes: string[];
}

/** axe's violations on the page as it is now. */
export async function axe(page: Page): Promise<AxeFinding[]> {
  // Evaluated by the test runner, not added as a <script>: the page's policy refuses inline scripts (R6b.1-5 (6)).
  if (!(await page.evaluate(() => 'axe' in window))) await page.evaluate(readFileSync(AXE, 'utf8'));
  return page.evaluate(async (tags) => {
    const w = window as unknown as { axe: { run: (c: Document, o: unknown) => Promise<{ violations: { id: string; impact: string | null; nodes: { target: string[] }[] }[] }> } };
    const r = await w.axe.run(document, { runOnly: { type: 'tag', values: tags } });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 5) }));
  }, TAGS);
}

/** The serious and critical ones: AC-75's "no serious issue". */
export const serious = (f: AxeFinding[]) => f.filter((v) => v.impact === 'serious' || v.impact === 'critical');

/** Every visible control smaller than 44 by 44 px, or off the screen sideways; a checkbox counts with its label, and a link inside a sentence is inline text. */
export async function smallControls(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const sel = 'button, a[href], input:not([type="hidden"]), select, textarea, summary, [tabindex="0"], hw-theme-toggle';
    for (const e of document.querySelectorAll<HTMLElement>(sel)) {
      if (!e.getClientRects().length || e.closest('[hidden]')) continue;
      if (getComputedStyle(e).visibility === 'hidden') continue;
      // A link inside a sentence of prose (a p, li or dd) is inline text, which the 44 px rule (WCAG 2.5.8's own
      // exception) leaves alone. A link in a table cell is the row's control, never prose (Manager's re-check of m6b).
      const prose = e.parentElement?.closest('p, li, dd');
      if (e.tagName === 'A' && prose && !e.closest('td, th') && (prose.textContent ?? '').trim().length > (e.textContent ?? '').trim().length + 1 && getComputedStyle(e).display === 'inline') continue;
      let box: HTMLElement = e;
      if (e instanceof HTMLInputElement && (e.type === 'checkbox' || e.type === 'radio')) box = (e.closest('label') as HTMLElement | null) ?? e;
      const r = box.getBoundingClientRect();
      const name = (e.getAttribute('aria-label') || e.textContent || e.id || '').trim().slice(0, 40);
      // Past the screen's edge inside a table's own scrolling box is reached by scrolling that box, not the page.
      const box2 = e.closest<HTMLElement>('.table-wrap');
      const scrolls = !!box2 && box2.scrollWidth > box2.clientWidth && ['auto', 'scroll'].includes(getComputedStyle(box2).overflowX);
      if (!scrolls && (r.left < -0.5 || r.right > window.innerWidth + 0.5)) out.push(`${e.tagName.toLowerCase()} "${name}" off the screen: ${Math.round(r.left)} to ${Math.round(r.right)}`);
      if (r.width < 44 - 0.5 || r.height < 44 - 0.5) out.push(`${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''} "${name}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  });
}

/** How far the page scrolls sideways (0 when it does not). */
export const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Words in table cells drawn over more than one line (a "1000" a digit a line): AC-76's tables must not do that. */
export async function brokenWords(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const cell of document.querySelectorAll<HTMLElement>('table th, table td')) {
      if (!cell.getClientRects().length) continue;
      const walk = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const text = n.textContent ?? '';
        // A break right after a hyphen is the browser's ordinary line break ("self-" / "declared"), not a broken word
        // (R6b.2-3 (1), Manager's minor (d)): the parts between white space and hyphens are measured.
        for (const m of text.matchAll(/[^\s-]+-?/g)) {
          const r = document.createRange();
          r.setStart(n, m.index ?? 0);
          r.setEnd(n, (m.index ?? 0) + m[0].length);
          const lines = new Set([...r.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top)));
          if (lines.size > 1) out.push(`"${m[0].slice(0, 30)}" over ${lines.size} lines`);
        }
      }
    }
    return out;
  });
}
