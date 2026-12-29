/**
 * The stand-ins the walkthroughs share (from milestone 5's spec): the Data API and the sign-in service for the signed-in
 * person (or none), answered per page from rows kept in the test, and a session stored as supabase-js stores it.
 */
import type { Page, Route } from '@playwright/test';
import { CROWD_URL } from './fixtures';

export const A = { id: '11111111-1111-4111-8111-111111111111', email: 'ann@example.com', token: 'e2e-token-ann' };
export const B = { id: '22222222-2222-4222-8222-222222222222', email: 'bo@example.com', token: 'e2e-token-bo' };
/** Whose token a request carries (the Data API knows the person only by it). */
const whose = (auth: string | undefined) => (auth === `Bearer ${A.token}` ? A.id : auth === `Bearer ${B.token}` ? B.id : null);

export interface Row {
  id: string;
  user_id: string;
  day: string;
  puzzle_id: number;
  mode: 'daily' | 'more';
  side: 'stops' | 'forever';
  stake: number;
  bonus: string | null;
  correct: boolean;
  bonus_correct: boolean | null;
  chips_delta: number;
  created_at: string;
}

/** A stand-in for the Data API and the sign-in service, for one signed-in person (or none), capped at `cap` rows. */
export async function fakeApi(page: Page, opts: { cap?: number; rows?: Row[] } = {}) {
  const api = { rows: opts.rows ?? [], cap: opts.cap ?? 1000, session: null as string | null, calls: [] as { method: string; path: string; search: string; body: unknown; profile?: string; auth?: string }[] };
  let n = 0;
  const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route(`${CROWD_URL}/**`, async (route) => {
    const r = route.request();
    const u = new URL(r.url());
    const body = r.postData() ? JSON.parse(r.postData()!) : null;
    const h = r.headers();
    api.calls.push({ method: r.method(), path: u.pathname, search: u.search, body, profile: h['content-profile'] ?? h['accept-profile'], auth: h['authorization'] });
    if (u.pathname === '/auth/v1/logout') {
      api.session = null;
      return route.fulfill({ status: 204, body: '' });
    }
    if (u.pathname.startsWith('/auth/')) return json(route, 200, { id: A.id, email: A.email, aud: 'authenticated', role: 'authenticated' });
    if (u.pathname === '/rest/v1/rpc/record_bet' || u.pathname === '/rest/v1/rpc/puzzle_tally') return json(route, 200, [{ stops: 1, forever: 1 }]);
    if (u.pathname.startsWith('/rest/v1/rpc/admin_')) return json(route, 403, { code: '42501', message: 'not_admin' });
    if (u.pathname.startsWith('/rest/v1/rpc/')) return json(route, 200, null);
    if (u.pathname === '/rest/v1/people') return json(route, 200, [{ first_seen: '2026-12-20T10:00:00+00:00', last_seen: '2026-12-26T10:00:00+00:00' }]);
    if (u.pathname !== '/rest/v1/results') return json(route, 404, { message: 'not here' });
    const user = whose(h['authorization']);
    if (!user) return json(route, 401, { code: 'PGRST301', message: 'JWT invalid' });
    if (r.method() === 'POST') {
      if (body.user_id !== user) return json(route, 403, { code: '42501', message: 'new row violates row-level security policy' });
      if (api.rows.some((o) => o.user_id === user && o.mode === body.mode && o.puzzle_id === body.puzzle_id && (body.mode === 'more' || o.day === body.day)))
        return json(route, 409, { code: '23505', message: 'duplicate key value violates unique constraint "results_once"' });
      api.rows.push({ ...body, id: `r${n}`, created_at: new Date(Date.UTC(2026, 11, 26, 12) + n++ * 1000).toISOString() });
      return route.fulfill({ status: 201, body: '' });
    }
    const filters = [...u.searchParams.entries()].filter(([k, v]) => !['select', 'order', 'offset', 'limit'].includes(k) && v.startsWith('eq.'));
    const mine = api.rows.filter((o) => o.user_id === user && filters.every(([k, v]) => String((o as unknown as Record<string, unknown>)[k]) === v.slice(3)));
    if (r.method() === 'DELETE') {
      api.rows = api.rows.filter((o) => !mine.includes(o));
      return route.fulfill({ status: 204, body: '' });
    }
    mine.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
    const offset = Number(u.searchParams.get('offset') ?? 0);
    const limit = Math.min(Number(u.searchParams.get('limit') ?? api.cap), api.cap);
    return json(route, 200, mine.slice(offset, offset + limit).map(({ user_id: _u, ...rest }) => rest));
  });
  return api;
}

/** What Google gives a Supabase sign-in, as supabase-js stores it with the session (R5.1-5: the note names it). */
const GOOGLE_METADATA = (a: { email: string }) => ({
  iss: 'https://accounts.google.com',
  sub: '104857600000000000000',
  provider_id: '104857600000000000000',
  name: 'Ann Example',
  full_name: 'Ann Example',
  email: a.email,
  email_verified: true,
  picture: 'https://lh3.googleusercontent.com/a/example',
  avatar_url: 'https://lh3.googleusercontent.com/a/example',
});

/** A signed-in session, stored where supabase-js keeps it for this build's address (sb-<first label>-auth-token). */
export async function signedIn(page: Page, who: typeof A = A) {
  await page.addInitScript((a) => {
    if (sessionStorage.getItem('wis-e2e-signed-out')) return;
    const exp = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem(
      'sb-crowd-auth-token',
      JSON.stringify({
        access_token: a.token,
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: exp,
        refresh_token: 'e2e-refresh',
        user: { id: a.id, email: a.email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: a.meta, created_at: '2026-12-01T00:00:00Z' },
      }),
    );
  }, { ...who, meta: GOOGLE_METADATA(who) });
}


/** The admin functions answer as for an admin: `people` people (the first with a long name and address) and 30 tallies. */
export async function asAdmin(page: Page, people = 12) {
  const users = Array.from({ length: people }, (_, k) => ({
    user_id: `0000000${k}-0000-4000-8000-000000000000`,
    email: k === 0 ? 'a.very.long.address.of.a.person@a-long-university-department.example.edu' : `person${k}@example.com`,
    display_name: k === 0 ? 'Bartholomew Featherstonehaugh-Cholmondeley' : k % 3 ? `Person ${k}` : null,
    first_seen: '2026-12-20T10:00:00+00:00',
    last_seen: '2026-12-27T10:00:00+00:00',
    days_played: k,
    bets: 5 * k,
  }));
  const tallies = Array.from({ length: 30 }, (_, k) => ({ puzzle_id: k + 1, stops: 3 + k, forever: 20 - (k % 15) }));
  // Added after fakeApi's handler, so it answers first (Playwright tries the newest route first).
  await page.route(`${CROWD_URL}/rest/v1/rpc/admin_*`, (route) => {
    const fn = new URL(route.request().url()).pathname.split('/').pop();
    const body = fn === 'admin_stats' ? { people, new_7_days: 3, saved_bets: 250, crowd_bets: 1234 } : fn === 'admin_users' ? users : tallies;
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
}

/** A saved "More programs" row of person A (program 100 + n). */
export const savedMore = (n: number): Row => ({ id: `s${n}`, user_id: A.id, day: '2026-12-25', puzzle_id: 100 + n, mode: 'more', side: 'stops', stake: 0, bonus: null, correct: n % 2 === 0, bonus_correct: null, chips_delta: 0, created_at: `2026-12-25T10:00:${String(n).padStart(2, '0')}.000Z` });
