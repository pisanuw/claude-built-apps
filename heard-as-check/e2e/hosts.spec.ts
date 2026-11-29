import { expect, test, type Page, type Request } from '@playwright/test';
import { auth, capture, CORS, HEALTH, signIn } from './stubs';

/**
 * AC-6: the built page, with the production build values, requests only the
 * hosts of SPEC section 6 while it loads and while the sign-in panel and the
 * upload screen are used. Every request is recorded; the page's own origin is
 * served by `vite preview`, the allowed outside hosts are answered by stubs,
 * and anything else is refused and fails the test.
 */
const ALLOWED = new Set(['auth.hintwise.org', 'challenges.cloudflare.com', 'backend-hub-wk2e.onrender.com']);

async function record(page: Page, own: string): Promise<{ hosts: Set<string>; urls: string[] }> {
  const hosts = new Set<string>();
  const urls: string[] = [];
  page.on('request', (r: Request) => {
    const u = new URL(r.url());
    if (u.protocol === 'data:' || u.protocol === 'blob:' || u.protocol === 'about:') return;
    hosts.add(u.host);
    urls.push(`${r.method()} ${u.origin}${u.pathname}`);
  });
  await page.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.host === own) return route.continue();
    if (u.host === 'auth.hintwise.org') return auth(route);
    if (u.host === 'backend-hub-wk2e.onrender.com') {
      const m = route.request().method();
      if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      if (u.pathname === '/heard-as-check/api/health') return route.fulfill({ json: HEALTH, headers: CORS });
      if (u.pathname === '/heard-as-check/api/jobs' && m === 'POST') return route.fulfill({ status: 202, json: { id: 'a'.repeat(32), status: 'running' }, headers: CORS });
      if (u.pathname.endsWith('/result')) return route.fulfill({ body: capture('basic'), contentType: 'application/json', headers: CORS });
      return route.fulfill({ json: { id: 'a'.repeat(32), status: 'done', stage: null, failure: null }, headers: CORS });
    }
    if (ALLOWED.has(u.host)) return route.fulfill({ status: 200, body: '', contentType: 'text/javascript' });
    return route.abort();
  });
  return { hosts, urls };
}

const allowedOrOwn = (own: string, hosts: Set<string>) => [...hosts].filter((h) => h !== own && !ALLOWED.has(h));

test('signed out: loading, the sign-in panel and an example request only the listed hosts, and nothing of the capture service', async ({ page, baseURL }) => {
  const own = new URL(baseURL!).host;
  const { hosts, urls } = await record(page, own);
  await page.goto('/');
  await expect(page.getByText('Simulated from pdf.js in Chromium; evaluation, not certification.').first()).toBeVisible();
  await page.getByRole('button', { name: 'Email code' }).click();
  await page.getByRole('textbox', { name: 'Email for a sign-in code' }).fill('ann@example.com');
  await page.getByRole('button', { name: 'Email me a sign-in code' }).click();
  await expect(page.getByLabel('Sign-in code')).toBeVisible();
  await page.getByRole('button', { name: 'A figure with no description' }).click();
  await expect(page.locator('#result-heading')).toHaveText('Example: A figure with no description');
  expect(urls.some((u) => u.includes('auth.hintwise.org/functions/v1/sign-in-link'))).toBe(true);
  expect(allowedOrOwn(own, hosts)).toEqual([]);
  expect(urls.filter((u) => u.includes('onrender.com'))).toEqual([]);
});

test('signed in: the upload screen, a check and the account panel request only the listed hosts, the capture service only under its mount', async ({ page, baseURL }) => {
  const own = new URL(baseURL!).host;
  await signIn(page);
  const { hosts, urls } = await record(page, own);
  await page.goto('/');
  await page.locator('input[type="file"]').setInputFiles({ name: 'basic.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\n') });
  await expect(page.locator('.result .viewer')).toHaveText('pdf.js 6.5.438 in Chromium 158.0.8127.36');
  await page.getByRole('button', { name: /ann@example\.com/ }).click();
  await page.locator('#signin summary', { hasText: 'Delete my account' }).click();
  await expect(page.getByText('Type DELETE to confirm')).toBeVisible();
  expect(allowedOrOwn(own, hosts)).toEqual([]);
  const hub = urls.filter((u) => u.includes('onrender.com'));
  expect(hub.length).toBeGreaterThan(0);
  for (const u of hub) expect(u).toMatch(/ https:\/\/backend-hub-wk2e\.onrender\.com\/heard-as-check\/api\//);
});
