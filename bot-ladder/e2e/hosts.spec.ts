import { expect, test, type Page, type Request } from '@playwright/test';
import { auth, signIn } from './stubs';

/**
 * AC-28: the built page, with the production build values, requests only the
 * hosts of SPEC section 6 while it loads, runs a practice match, opens the
 * sign-in panel and shows the signed-in state. Every request is recorded; the
 * page's own origin is served by `vite preview`, the allowed outside hosts
 * are answered by stubs, and anything else is refused and fails the test.
 */
const ALLOWED = new Set(['auth.hintwise.org', 'challenges.cloudflare.com']);

async function record(page: Page, own: string): Promise<{ hosts: Set<string>; urls: string[] }> {
  const hosts = new Set<string>();
  const urls: string[] = [];
  const note = (r: Request) => {
    const u = new URL(r.url());
    if (u.protocol === 'data:' || u.protocol === 'blob:' || u.protocol === 'about:') return;
    hosts.add(u.host);
    urls.push(`${r.method()} ${u.origin}${u.pathname}`);
  };
  page.on('request', note);
  // The match runs in a Web Worker; its requests (the interpreter's .wasm) are recorded too.
  page.on('worker', (w) => w.url() && hosts.add(new URL(w.url()).host));
  await page.context().route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.host === own) return route.continue();
    if (u.host === 'auth.hintwise.org') return auth(route);
    if (ALLOWED.has(u.host)) return route.fulfill({ status: 200, body: '', contentType: 'text/javascript' });
    return route.abort();
  });
  page.context().on('request', note);
  return { hosts, urls };
}

const outside = (own: string, hosts: Set<string>) => [...hosts].filter((h) => h !== own && !ALLOWED.has(h));

test('signed out: loading, a practice match and the email-code panel request only the listed hosts', async ({ page, baseURL }) => {
  const own = new URL(baseURL!).host;
  const { hosts, urls } = await record(page, own);
  await page.goto('/');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.locator('canvas.viewer-canvas')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Email code' }).click();
  await page.getByRole('textbox', { name: 'Email for a sign-in code' }).fill('ann@example.com');
  await page.getByRole('button', { name: 'Email me a sign-in code' }).click();
  // Exact: the email field's label, "Email for a sign-in code", holds the same words (knowledge/README.md, 2026-12-03).
  await expect(page.getByLabel('Sign-in code', { exact: true })).toBeVisible();
  expect(urls.some((u) => u.endsWith('.wasm') && u.includes(own))).toBe(true);
  expect(urls.some((u) => u.includes('auth.hintwise.org/functions/v1/sign-in-link'))).toBe(true);
  expect(outside(own, hosts)).toEqual([]);
});

test('signed in: the page and its account panel request only the listed hosts', async ({ page, baseURL }) => {
  const own = new URL(baseURL!).host;
  await signIn(page);
  const { hosts } = await record(page, own);
  await page.goto('/');
  await page.locator('#signin .hw-signin-person').click();
  await expect(page.locator('#signin summary', { hasText: 'Delete my account' })).toBeVisible();
  expect(outside(own, hosts)).toEqual([]);
});
