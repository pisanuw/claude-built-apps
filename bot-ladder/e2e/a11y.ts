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
  if (!(await page.evaluate(() => 'axe' in window))) await page.addScriptTag({ path: AXE });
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
      // A link inside a sentence is inline text, which the 44 px rule (WCAG 2.5.8's own exception) leaves alone.
      if (e.tagName === 'A' && e.parentElement && (e.parentElement.textContent ?? '').trim().length > (e.textContent ?? '').trim().length + 1 && getComputedStyle(e).display === 'inline') continue;
      let box: HTMLElement = e;
      if (e instanceof HTMLInputElement && (e.type === 'checkbox' || e.type === 'radio')) box = (e.closest('label') as HTMLElement | null) ?? e;
      const r = box.getBoundingClientRect();
      const name = (e.getAttribute('aria-label') || e.textContent || e.id || '').trim().slice(0, 40);
      if (r.left < -0.5 || r.right > window.innerWidth + 0.5) out.push(`${e.tagName.toLowerCase()} "${name}" off the screen: ${Math.round(r.left)} to ${Math.round(r.right)}`);
      if (r.width < 44 - 0.5 || r.height < 44 - 0.5) out.push(`${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''} "${name}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  });
}

/** How far the page scrolls sideways (0 when it does not). */
export const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
