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

function jwt(exp: number, user: typeof USER): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, role: 'authenticated', aud: 'authenticated', exp, email: user.email })}.c2ln`;
}

/** The client's stored session for `user`, as text. */
export function sessionText(user: typeof USER = USER): string {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return JSON.stringify({ access_token: jwt(exp, user), token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'refresh', user });
}

/** Stores a session before the page loads (the client's storage key for auth.hintwise.org). */
export async function signIn(page: Page, user: typeof USER = USER): Promise<void> {
  await page.addInitScript((s) => localStorage.setItem('sb-auth-auth-token', s), sessionText(user));
}

export const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, DELETE, PATCH' };

/** auth.hintwise.org as the page uses it: the user, the profile call, anything else answered empty. */
export async function auth(route: Route): Promise<void> {
  const u = new URL(route.request().url());
  if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
  if (u.pathname.startsWith('/auth/v1/user')) return route.fulfill({ json: USER, headers: CORS });
  return route.fulfill({ status: 200, json: null, headers: CORS });
}

/** A second person, for the change-of-person steps (AC-58). */
export const BOB = { ...USER, id: '00000000-0000-4000-8000-0000000000bb', email: 'bob@example.com', user_metadata: { full_name: 'Bob Example' } };

/** The person a bearer token names (the stubs' tokens are unsigned), else USER. */
export function personOf(authorization: string | undefined): typeof USER {
  const m = /^Bearer [^.]+\.([^.]+)\./i.exec(authorization ?? '');
  try {
    const sub = m ? (JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')) as { sub?: string }).sub : undefined;
    return sub === BOB.id ? BOB : USER;
  } catch {
    return USER;
  }
}

/**
 * auth.hintwise.org's sign-in pieces for Google's round trip (AC-55): `/auth/v1/authorize` sends the browser back to
 * its `redirect_to` with `?code=fake`, as Google's sign-in ends; the PKCE exchange answers a session for `who`; the
 * user is the token's person; sign-out answers nothing. False when the request is none of these.
 */
export async function authRoundTrip(route: Route, who: typeof USER = USER): Promise<boolean> {
  const req = route.request();
  const u = new URL(req.url());
  if (req.method() === 'OPTIONS') {
    await route.fulfill({ status: 204, headers: CORS });
    return true;
  }
  if (u.pathname === '/auth/v1/authorize') {
    await route.fulfill({ status: 302, headers: { location: `${u.searchParams.get('redirect_to')}?code=fake` } });
    return true;
  }
  if (u.pathname === '/auth/v1/token') {
    await route.fulfill({ json: JSON.parse(sessionText(who)), headers: CORS });
    return true;
  }
  if (u.pathname.startsWith('/auth/v1/user')) {
    await route.fulfill({ json: personOf(await req.headerValue('authorization') ?? undefined), headers: CORS });
    return true;
  }
  if (u.pathname.startsWith('/auth/v1/logout')) {
    await route.fulfill({ status: 204, headers: CORS });
    return true;
  }
  return false;
}
