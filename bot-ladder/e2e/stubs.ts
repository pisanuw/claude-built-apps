import type { Page, Route } from '@playwright/test';

/** The signed-in person the stubs answer for (a stored session; sign-in itself cannot finish off hintwise.org). */
export const USER = {
  id: '00000000-0000-4000-8000-0000000000aa',
  email: 'ann@example.com',
  aud: 'authenticated',
  role: 'authenticated',
  app_metadata: { provider: 'google' },
  user_metadata: { full_name: 'Ann Example' },
  created_at: '2026-12-01T00:00:00Z',
};

function jwt(exp: number): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USER.id, role: 'authenticated', aud: 'authenticated', exp, email: USER.email })}.c2ln`;
}

/** Stores a session for USER before the page loads (the client's storage key for auth.hintwise.org). */
export async function signIn(page: Page): Promise<void> {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const session = { access_token: jwt(exp), token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'refresh', user: USER };
  await page.addInitScript((s) => localStorage.setItem('sb-auth-auth-token', s), JSON.stringify(session));
}

export const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, DELETE, PATCH' };

/** auth.hintwise.org as the page uses it: the sign-in link function, the user and the profile call. */
export async function auth(route: Route): Promise<void> {
  const u = new URL(route.request().url());
  if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
  if (u.pathname.endsWith('/functions/v1/sign-in-link')) return route.fulfill({ json: { status: 'sent', withCode: true }, headers: CORS });
  if (u.pathname.startsWith('/auth/v1/user')) return route.fulfill({ json: USER, headers: CORS });
  return route.fulfill({ status: 200, json: null, headers: CORS });
}
