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

/** A second person, for the steps with two (AC-34). */
export const BOB = { ...USER, id: '00000000-0000-4000-8000-0000000000bb', email: 'bob@example.com', user_metadata: { full_name: 'Bob Example' } };

function jwt(exp: number, user: typeof USER): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, role: 'authenticated', aud: 'authenticated', exp, email: user.email })}.c2ln`;
}

/** Stores a session for `user` (USER unless named) before the page loads (the client's storage key for auth.hintwise.org). */
export async function signIn(page: Page, user: typeof USER = USER): Promise<void> {
  await page.addInitScript((s) => localStorage.setItem('sb-auth-auth-token', s), sessionText(user));
}

/** The client's stored session for `user`, as text (for a step that signs in a second person on the same page). */
export function sessionText(user: typeof USER = USER): string {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return JSON.stringify({ access_token: jwt(exp, user), token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'refresh', user });
}
export const SESSION_KEY = 'sb-auth-auth-token';

export const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, DELETE, PATCH' };

/**
 * auth.hintwise.org as the page uses it: the sign-in link function (a code is sent, and any code typed is right),
 * Auth's verify, which turns the code's token hash into a session for USER, the user and the profile call.
 */
export async function auth(route: Route): Promise<void> {
  const u = new URL(route.request().url());
  if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
  if (u.pathname.endsWith('/functions/v1/sign-in-link')) {
    const body = JSON.parse(route.request().postData() ?? '{}') as { action?: string };
    if (body.action === 'verify') return route.fulfill({ json: { status: 'verified', tokenHash: 'hash-of-the-code' }, headers: CORS });
    return route.fulfill({ json: { status: 'sent', withCode: true }, headers: CORS });
  }
  if (u.pathname === '/auth/v1/verify') return route.fulfill({ json: JSON.parse(sessionText(USER)), headers: CORS });
  if (u.pathname.startsWith('/auth/v1/user')) return route.fulfill({ json: USER, headers: CORS });
  return route.fulfill({ status: 200, json: null, headers: CORS });
}
