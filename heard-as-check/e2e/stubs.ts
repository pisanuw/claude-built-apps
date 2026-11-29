import fs from 'node:fs';
import type { Page, Route } from '@playwright/test';

/** The signed-in person the stubs answer for (a stored session; sign-in itself cannot finish off hintwise.org). */
export const USER = { id: '00000000-0000-4000-8000-0000000000aa', email: 'ann@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-11-27T00:00:00Z' };

function jwt(exp: number): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USER.id, role: 'authenticated', aud: 'authenticated', exp, email: USER.email })}.c2ln`;
}

/** Stores a session for USER before the page loads. */
export async function signIn(page: Page): Promise<void> {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const session = { access_token: jwt(exp), token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'refresh', user: USER };
  await page.addInitScript((s) => localStorage.setItem('sb-auth-auth-token', s), JSON.stringify(session));
}

export const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, DELETE', 'access-control-expose-headers': 'location, retry-after' };

/** auth.hintwise.org as the page uses it: the user and the profile calls. */
export async function auth(route: Route): Promise<void> {
  const u = new URL(route.request().url());
  if (u.pathname.endsWith('/functions/v1/sign-in-link')) return route.fulfill({ json: { status: 'sent', withCode: true }, headers: CORS });
  if (u.pathname.startsWith('/auth/v1/user')) return route.fulfill({ json: USER, headers: CORS });
  return route.fulfill({ status: 200, json: null, headers: { ...CORS, 'access-control-allow-headers': '*' } });
}

/** A recorded capture (test/captures/), as the mount's result. */
export const capture = (name: string) => fs.readFileSync(`test/captures/${name}.json`, 'utf8');

export const HEALTH = { status: 'ok', capture: true, payloadVersion: 1, pdfjs: '6.5.438', chromium: '158.0.8127.36', verapdf: 'veraPDF 1.30.4' };
