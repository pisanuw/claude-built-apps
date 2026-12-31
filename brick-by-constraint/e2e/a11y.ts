import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Page } from '@playwright/test';

/**
 * Shared checks for milestone 6's steps (AC-69, AC-71): axe with the WCAG 2.1 AA tags, the page's sideways scroll,
 * and every visible control smaller than 44 by 44 px. Bot Ladder's helper (bot-ladder/e2e/a11y.ts), with a checkbox
 * measured with its label's row.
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
  if (!(await page.evaluate(() => 'axe' in window))) await page.evaluate(readFileSync(AXE, 'utf8'));
  return page.evaluate(async (tags) => {
    const w = window as unknown as { axe: { run: (c: Document, o: unknown) => Promise<{ violations: { id: string; impact: string | null; nodes: { target: string[] }[] }[] }> } };
    const r = await w.axe.run(document, { runOnly: { type: 'tag', values: tags } });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 5) }));
  }, TAGS);
}

/** The serious and critical ones: AC-69's "no serious or critical issue". */
export const serious = (f: AxeFinding[]) => f.filter((v) => v.impact === 'serious' || v.impact === 'critical');

/**
 * Every visible control smaller than 44 by 44 px, or off the screen sideways (AC-71). A checkbox counts with its row
 * (the box and its label, side by side in one element); a link inside a sentence is inline text (WCAG 2.5.8's own
 * exception); a control inside a box that scrolls sideways (a table's) is reached by scrolling that box.
 */
export async function smallControls(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const sel = 'main button, main a[href], main input:not([type="hidden"]), main select, main textarea, main summary, main [tabindex="0"], header a[href], header button, hw-theme-toggle';
    for (const e of document.querySelectorAll<HTMLElement>(sel)) {
      if (!e.getClientRects().length || e.closest('[hidden]')) continue;
      if (getComputedStyle(e).visibility === 'hidden' || e.closest('[aria-hidden="true"]')) continue;
      // A canvas that takes the focus is a drawing, measured by AC-71's own canvas clause.
      if (e.tagName === 'CANVAS') continue;
      // The top bar's sign-in buttons are the template's, 40 px high as Google's button is drawn (D-101): they are
      // checked against the branding rules (e2e/signin.spec.ts), not by this rule for the app's own controls.
      if (e.closest('#signin')) continue;
      const prose = e.parentElement?.closest('p, li, dd');
      if (e.tagName === 'A' && prose && (prose.textContent ?? '').trim().length > (e.textContent ?? '').trim().length + 1 && getComputedStyle(e).display === 'inline') continue;
      let box: HTMLElement = e;
      if (e instanceof HTMLInputElement && (e.type === 'checkbox' || e.type === 'radio')) {
        const label = e.id ? document.querySelector<HTMLElement>(`label[for="${e.id}"]`) : null;
        box = (e.closest('label') as HTMLElement | null) ?? (label && label.parentElement === e.parentElement ? (e.parentElement as HTMLElement) : e);
      }
      const r = box.getBoundingClientRect();
      const name = (e.getAttribute('aria-label') || e.textContent || e.id || '').trim().slice(0, 40);
      const scroller = e.closest<HTMLElement>('.table-wrap, .step-list');
      const scrolls = !!scroller && (scroller.scrollWidth > scroller.clientWidth || scroller.scrollHeight > scroller.clientHeight);
      if (!scrolls && (r.left < -0.5 || r.right > window.innerWidth + 0.5)) out.push(`${e.tagName.toLowerCase()} "${name}" off the screen: ${Math.round(r.left)} to ${Math.round(r.right)}`);
      if (r.width < 44 - 0.5 || r.height < 44 - 0.5) out.push(`${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''}.${e.className} "${name}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  });
}

/** How far the page scrolls sideways (0 when it does not). */
export const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Every visible canvas wider than the screen (AC-71: "the canvases fit the width"). */
export const wideCanvases = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('canvas')]
      .filter((c) => c.getClientRects().length && !c.closest('[hidden]'))
      .map((c) => ({ cls: c.className, right: c.getBoundingClientRect().right }))
      .filter((c) => c.right > window.innerWidth + 0.5)
      .map((c) => `${c.cls} ends at ${Math.round(c.right)}`),
  );

/** Words in table cells drawn over more than one line (a "1000" a digit a line). */
export async function brokenWords(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const cell of document.querySelectorAll<HTMLElement>('table th, table td')) {
      if (!cell.getClientRects().length || cell.closest('[hidden]')) continue;
      const walk = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const text = n.textContent ?? '';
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
