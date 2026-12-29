import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Page } from '@playwright/test';

/**
 * Milestone 6's page checks: axe with the WCAG 2.1 AA tags (AC-77), the page's sideways scroll, controls smaller than
 * 44 px and text smaller than 16 px (AC-76, with S3-5: a link in a list is not an inline link; the Email code panel and
 * the dialogs are opened and measured; what the helper excuses is printed), and the accessibility tree's names (AC-77,
 * AC-87). Adapted from term-puzzle-season's e2e/a11y.ts (itself brick-by-constraint's and Bot Ladder's).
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

/** AC-77's "serious or critical". */
export const serious = (f: AxeFinding[]) => f.filter((v) => v.impact === 'serious' || v.impact === 'critical');

/** How far the page scrolls sideways (0 when it does not). */
export const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/**
 * AC-76: every visible button, and every link outside running text, smaller than 44 px high (or narrower than 44 px),
 * in the app's own parts, the top bar and the sign-in panel. A checkbox counts with its row (the box and its label); a
 * link inside a sentence of a paragraph is running text (WCAG 2.5.8's inline exception), a link in a list is not; the
 * deploy's footer is not the app's.
 */
export async function smallControls(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const inlineLink = (e: HTMLElement): boolean => {
      const prose = e.parentElement?.closest('p, dd');
      return e.tagName === 'A' && !!prose && (prose.textContent ?? '').trim().length > (e.textContent ?? '').trim().length + 1 && getComputedStyle(e).display === 'inline';
    };
    const sel = '#app button, #app a[href], #app input:not([type="hidden"]), #app select, #app textarea, #app summary, hw-theme-toggle';
    for (const e of document.querySelectorAll<HTMLElement>(sel)) {
      if (!e.getClientRects().length || e.closest('[hidden]')) continue;
      if (getComputedStyle(e).visibility === 'hidden' || e.closest('[aria-hidden="true"]')) continue;
      // The sign-in panel, opened by "Email code" or the person's button, is measured too (S3-5).
      // Only a link inside a sentence of a paragraph is running text; a list of names, each with a role or a time
      // beside it, is navigation and is measured (S3-5).
      if (inlineLink(e)) continue;
      let box: HTMLElement = e;
      if (e instanceof HTMLInputElement && (e.type === 'checkbox' || e.type === 'radio')) {
        const label = e.id ? document.querySelector<HTMLElement>(`label[for="${e.id}"]`) : null;
        box = (e.closest('label') as HTMLElement | null) ?? (label && label.parentElement === e.parentElement ? (e.parentElement as HTMLElement) : e);
      }
      const r = box.getBoundingClientRect();
      const name = (e.getAttribute('aria-label') || e.textContent || e.id || '').trim().slice(0, 40);
      if (r.height < 44 - 0.5 || (e.tagName !== 'A' && r.width < 44 - 0.5)) out.push(`${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''} "${name}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  });
}

/** The links smallControls excuses as running text, with their sizes, so a run can print what it let through. */
export async function excusedLinks(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('#app a[href]')]
      .filter((e) => e.getClientRects().length && !e.closest('[hidden]'))
      .filter((e) => {
        const prose = e.parentElement?.closest('p, dd');
        return !!prose && (prose.textContent ?? '').trim().length > (e.textContent ?? '').trim().length + 1 && getComputedStyle(e).display === 'inline';
      })
      .map((e) => {
        const r = e.getBoundingClientRect();
        return `a "${(e.textContent ?? '').trim().slice(0, 40)}" ${Math.round(r.width)}x${Math.round(r.height)}`;
      }),
  );
}

/**
 * AC-76: every piece of visible text in the app's own parts drawn below 16 px, the sign-in panel's included. The bar's
 * two sign-in buttons' labels are Google's 14 px by its branding rules (BUILD_ROUTINE.md), and below 640 px they are
 * hidden behind the icons anyway.
 */
export async function smallText(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const walk = document.createTreeWalker(document.getElementById('app') as HTMLElement, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const el = n.parentElement;
      if (!el || !(n.textContent ?? '').trim() || !el.getClientRects().length || el.closest('[hidden]')) continue;
      // Only the bar's two buttons keep Google's 14 px label; the panel's buttons are the app's.
      if (el.closest('.hw-signin-button') && !el.closest('.hw-signin-panel')) continue;
      // AC-76: "text is at least 16 px except the print sheet" (the cards are fitted to the paper).
      if (el.closest('.sheet-scroll')) continue;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || style.clip === 'rect(0px, 0px, 0px, 0px)') continue;
      const px = parseFloat(style.fontSize);
      if (px < 16 - 0.01) out.push(`${el.tagName.toLowerCase()}.${el.className} "${(n.textContent ?? '').trim().slice(0, 30)}" ${px}px`);
    }
    return out;
  });
}

/** AC-77: every button and link in Chromium's accessibility tree that has no name. */
export async function unnamedControls(page: Page): Promise<string[]> {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { nodes } = (await cdp.send('Accessibility.getFullAXTree')) as { nodes: { ignored: boolean; role?: { value: string }; name?: { value: string } }[] };
    const controls = nodes.filter((n) => !n.ignored && ['button', 'link'].includes(n.role?.value ?? ''));
    if (controls.length === 0) return ['no button or link found in the tree'];
    return controls.filter((n) => !(n.name?.value ?? '').trim()).map((n) => `${n.role?.value} with no name`);
  } finally {
    await cdp.detach();
  }
}

/** AC-77: one h1, and no heading more than one level below the one before it. */
export const headingProblems = (page: Page) =>
  page.evaluate(() => {
    const hs = [...document.querySelectorAll<HTMLElement>('#app h1, #app h2, #app h3, #app h4, #app h5, #app h6')].filter((x) => x.getClientRects().length);
    const out: string[] = [];
    if (hs.filter((x) => x.tagName === 'H1').length !== 1) out.push(`${hs.filter((x) => x.tagName === 'H1').length} h1`);
    let last = 0;
    for (const x of hs) {
      const level = Number(x.tagName[1]);
      if (level > last + 1) out.push(`${x.tagName} "${x.textContent?.slice(0, 30)}" after h${last}`);
      last = level;
    }
    return out;
  });

/** AC-77: every visible field has a label (its own <label>, aria-label or aria-labelledby). */
export const unlabelledFields = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLInputElement>('#app input:not([type="hidden"]), #app select, #app textarea')]
      .filter((x) => x.getClientRects().length && !x.closest('[hidden]'))
      .filter((x) => !(x.labels && x.labels.length > 0) && !x.getAttribute('aria-label') && !x.getAttribute('aria-labelledby'))
      .map((x) => `${x.tagName.toLowerCase()}#${x.id}`),
  );

/** The focused element's outline, for "a visible focus ring" (AC-77). */
export const focusRing = (page: Page) =>
  page.evaluate(() => {
    const e = document.activeElement as HTMLElement | null;
    // A button drawn inside a shadow root (the theme switch) carries the ring itself.
    const inner = (e?.shadowRoot?.activeElement as HTMLElement | null) ?? e;
    if (!inner || inner === document.body) return { what: 'body', style: 'none', width: 0 };
    const s = getComputedStyle(inner);
    return { what: `${inner.tagName.toLowerCase()}${inner.id ? `#${inner.id}` : ''}`, style: s.outlineStyle, width: parseFloat(s.outlineWidth) };
  });
