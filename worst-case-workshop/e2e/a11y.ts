import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Page } from '@playwright/test';

/**
 * Milestone 6's shared checks (AC-36, AC-37, AC-39), after brick-by-constraint's e2e/a11y.ts: axe with the WCAG 2.1
 * AA tags, the page's sideways scroll, and every visible control smaller than 44 by 44 px.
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

/** The serious and critical ones: AC-36's "no serious or critical issue". */
export const serious = (f: AxeFinding[]) => f.filter((v) => v.impact === 'serious' || v.impact === 'critical');

/**
 * AC-37: every visible button, card, link in a list, field and slider thumb smaller than 44 by 44 px, or off the
 * screen sideways. A link inside a sentence is excepted (the criterion's own words). The slider is measured by its
 * thumb, which the page draws (main input[type=range]::-webkit-slider-thumb), not by the input; a control inside a box
 * that scrolls sideways (the admin table's) is reached by scrolling that box.
 */
export async function smallControls(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const sel = 'main button, main a[href], main input:not([type="hidden"]), main summary, header a[href], header button, hw-theme-toggle, #signin button, #signin input, #signin summary';
    for (const e of document.querySelectorAll<HTMLElement>(sel)) {
      if (!e.getClientRects().length || e.closest('[hidden]')) continue;
      if (getComputedStyle(e).visibility === 'hidden' || e.closest('[aria-hidden="true"]')) continue;
      const prose = e.parentElement?.closest('p, li, dd');
      const inSentence = e.tagName === 'A' && prose && !prose.closest('nav') && (prose.textContent ?? '').trim().length > (e.textContent ?? '').trim().length + 1 && getComputedStyle(e).display === 'inline';
      if (inSentence) continue;
      const r = e.getBoundingClientRect();
      const name = (e.getAttribute('aria-label') || e.textContent || e.id || '').trim().slice(0, 40);
      const scroller = e.closest<HTMLElement>('.admin-list');
      const scrolls = !!scroller && scroller.scrollWidth > scroller.clientWidth;
      if (!scrolls && (r.left < -0.5 || r.right > window.innerWidth + 0.5)) out.push(`${e.tagName.toLowerCase()} "${name}" off the screen: ${Math.round(r.left)} to ${Math.round(r.right)}`);
      let [w, h] = [r.width, r.height];
      if (e instanceof HTMLInputElement && e.type === 'range') {
        const thumb = getComputedStyle(e, '::-webkit-slider-thumb');
        [w, h] = [parseFloat(thumb.width), parseFloat(thumb.height)];
      }
      if (w < 44 - 0.5 || h < 44 - 0.5) out.push(`${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''}.${e.className} "${name}" ${Math.round(w)}x${Math.round(h)}`);
    }
    return out;
  });
}

/** How far the page scrolls sideways (0 when it does not). */
export const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
