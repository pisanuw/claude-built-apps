/**
 * R7.1-6 in the browser: every response from the page's own origin is served with public/_headers' headers, as
 * Netlify serves them (the preview server sends none), and each page is given the deploy's footer and analytics tag
 * where the monorepo's scripts are there to add them. The page records each content security policy violation.
 */
import fs from 'node:fs';
import { expect, type BrowserContext, type Page } from '@playwright/test';

export function headersOf(): Record<string, string> {
  const lines = fs.readFileSync('public/_headers', 'utf8').split('\n').filter((l) => l.startsWith('  '));
  return Object.fromEntries(lines.map((l) => [l.trim().slice(0, l.trim().indexOf(':')).toLowerCase(), l.trim().slice(l.trim().indexOf(':') + 1).trim()]));
}

export const MONOREPO = fs.existsSync('../scripts/site-footer.mjs') && fs.existsSync('../scripts/site-analytics.mjs');

/** Serves the headers on the origin's responses; `/api/` goes on to the routes that stand in for the function. */
export async function serveWithHeaders(context: BrowserContext, origin: string): Promise<void> {
  const headers = headersOf();
  type Inject = (h: string, app: string) => string;
  let footer: Inject = (h) => h;
  let analytics: Inject = (h) => h;
  let analyticsSrc = '';
  if (MONOREPO) {
    const f = (await import(new URL('../../scripts/site-footer.mjs', import.meta.url).href)) as { injectFooter: Inject };
    const a = (await import(new URL('../../scripts/site-analytics.mjs', import.meta.url).href)) as { injectAnalytics: Inject; ANALYTICS_SRC: string };
    footer = f.injectFooter;
    analytics = a.injectAnalytics;
    analyticsSrc = a.ANALYTICS_SRC;
  }
  await context.route((u) => u.origin === origin, async (r) => {
    // The function's answers keep their own headers, from the routes that stand in for it.
    if (new URL(r.request().url()).pathname.startsWith('/api/')) return r.fallback();
    if (MONOREPO && new URL(r.request().url()).pathname === '/hw-events.js') {
      await r.fulfill({ body: fs.readFileSync(analyticsSrc, 'utf8'), contentType: 'text/javascript', headers });
      return;
    }
    const res = await r.fetch();
    const isDoc = r.request().resourceType() === 'document';
    const body = isDoc ? analytics(footer(await res.text(), 'line-break'), 'line-break') : await res.body();
    await r.fulfill({ response: res, body, headers: { ...res.headers(), ...headers } });
  });
  await context.addInitScript(() => {
    const w = window as unknown as { __csp: string[] };
    w.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => w.__csp.push(`${e.violatedDirective} ${e.blockedURI} ${e.sample} at ${e.sourceFile}:${e.lineNumber} on ${location.hash}`));
  });
}

export const violations = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { __csp: string[] }).__csp);

/** The policy is on: an inline script the page did not ship is refused, and said so. */
export async function expectPolicyOn(page: Page): Promise<void> {
  await page.evaluate(() => {
    const s = document.createElement('script');
    s.textContent = 'window.__ran = true';
    document.body.append(s);
  });
  expect(await page.evaluate(() => (window as unknown as { __ran?: boolean }).__ran)).toBeUndefined();
  expect((await violations(page)).some((v) => v.startsWith('script-src'))).toBe(true);
}
