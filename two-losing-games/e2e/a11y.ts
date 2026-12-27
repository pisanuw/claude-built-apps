/**
 * Shared checks for milestone 6 (AC-43, AC-45): axe-core on the page as it is, and the size of every button and input
 * shown, and the page's width.
 */
import { createRequire } from 'node:module';
import type { Page } from '@playwright/test';

const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js');

/** axe-core's serious and critical violations on the page now, as "rule: targets" lines. */
export async function axeIssues(page: Page): Promise<string[]> {
  if (!(await page.evaluate(() => 'axe' in window))) await page.addScriptTag({ path: AXE });
  const violations = await page.evaluate(async () => {
    const r = await (window as unknown as { axe: { run: (c: unknown, o: unknown) => Promise<{ violations: { id: string; impact: string | null; nodes: { target: unknown[] }[] }[] }> } }).axe.run(document, {
      resultTypes: ['violations'],
    });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, targets: v.nodes.map((n) => JSON.stringify(n.target)) }));
  });
  return violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.targets.join(' ')}`);
}

/**
 * Every visible button, input, textarea and summary smaller than 44 x 44 px. Below 640 px only the template's sign-in
 * buttons (`.hw-signin-button`: Google, Email code, the person, Email me a sign-in code, Sign in, Sign out) keep the
 * template's 40 px (AC-45, D-72 as corrected for R6.1-2); every other control of the sign-in slot is measured.
 */
export async function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const narrow = window.innerWidth < 640;
    const out: string[] = [];
    for (const e of document.querySelectorAll<HTMLElement>('button, input, textarea, select, summary')) {
      if (e.closest('[hidden]') || e.getAttribute('type') === 'hidden') continue;
      const r = e.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (narrow && e.closest('.hw-signin-button')) continue;
      if (r.width < 44 - 0.5 || r.height < 44 - 0.5) out.push(`${e.tagName.toLowerCase()} "${(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 40)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  });
}

/** True when the page scrolls sideways. */
export const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

/** How many `main` landmarks and `h1` headings the page has. */
export const landmarks = (page: Page) => page.evaluate(() => [document.querySelectorAll('main, [role="main"]').length, document.querySelectorAll('h1').length]);
