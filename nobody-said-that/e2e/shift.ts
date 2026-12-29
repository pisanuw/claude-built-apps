/**
 * AC-41's layout-shift measure (knowledge, 2026-11-25; tagging-doctor's e2e/layout-shift.spec.ts): the page's scripts
 * are held until the first contentful paint, and the HTML carries the deploy's footer, injected by the deploy's own
 * script, so a page that moves its footer or a late slot shows it. Waits on conditions only.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, type Page, type Route } from '@playwright/test';

const FOOTER_SCRIPT = path.resolve('../scripts/site-footer.mjs');
/** The footer script sits beside the package in the monorepo only. */
export const FOOTER_FOUND = fs.existsSync(FOOTER_SCRIPT);

async function withFooter(html: string): Promise<string> {
  const { injectFooter } = (await import(pathToFileURL(FOOTER_SCRIPT).href)) as { injectFooter: (h: string, app: string) => string };
  return injectFooter(html, 'nobody-said-that');
}

/** Holds matching requests until it is opened, then lets every held and later one through. */
function gate() {
  const held: Route[] = [];
  let open = false;
  return {
    handle: (r: Route) => (open ? r.continue() : void held.push(r)),
    open: async () => {
      open = true;
      for (const r of held.splice(0)) await r.continue();
    },
  };
}

/** Loads `url` with every script held until the first contentful paint and the footer in the HTML; returns the shifts. */
export async function shiftsOf(page: Page, url: string, ready: (page: Page) => Promise<void>): Promise<{ total: number; entries: { value: number; sources: string[] }[] }> {
  await page.addInitScript(() => {
    const w = window as unknown as { __shifts: { value: number; sources: string[] }[] };
    w.__shifts = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean; sources?: { node?: Node }[] }[]) {
        if (!e.hadRecentInput) w.__shifts.push({ value: e.value, sources: (e.sources ?? []).map((s) => (s.node instanceof Element ? `${s.node.nodeName}.${s.node.className}` : (s.node?.nodeName ?? '?'))) });
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  await page.route('**/*', async (r) => {
    if (r.request().resourceType() !== 'document') return r.fallback();
    const res = await r.fetch();
    await r.fulfill({ response: res, body: await withFooter(await res.text()) });
  });
  const scripts = gate();
  await page.route('**/assets/*.js', (r) => scripts.handle(r));
  // A fresh document: a page already on the origin would otherwise take `url` as a change of hash.
  await page.goto('about:blank');
  await page.goto(url, { waitUntil: 'commit' });
  await page.waitForFunction(() => performance.getEntriesByType('paint').some((e) => e.name === 'first-contentful-paint'));
  expect(await page.locator('site-footer').count()).toBe(1);
  await scripts.open();
  await ready(page);
  // Everything drawn: one more frame, so a shift of the last draw is reported.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const entries = await page.evaluate(() => (window as unknown as { __shifts: { value: number; sources: string[] }[] }).__shifts);
  return { total: entries.reduce((a, e) => a + e.value, 0), entries };
}

