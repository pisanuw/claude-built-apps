import type { Page, Route } from '@playwright/test';
import { capture, CORS, HEALTH, USER } from './stubs';

/**
 * Fakes for the built page with the production values (the live-build
 * project), used by the walkthrough (AC-78) and the states and polish steps
 * (AC-72 to AC-74): auth.hintwise.org's Auth and Data API in memory, kept
 * per person by the token's subject as row level security does, and the
 * capture mount, answering each upload with the next recorded capture.
 */
export const HUB = 'https://backend-hub-wk2e.onrender.com/heard-as-check';
export const ANN = USER;
export const BOB = { ...USER, id: '00000000-0000-4000-8000-0000000000bb', email: 'bob@example.com' };
const PEOPLE = [ANN, BOB];

export function jwt(sub: string, email: string): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, role: 'authenticated', aud: 'authenticated', exp, email })}.c2ln`;
}
const subOf = (auth: string | undefined) => {
  const part = auth?.replace(/^Bearer /, '').split('.')[1];
  try {
    return (JSON.parse(Buffer.from(part ?? '', 'base64url').toString()) as { sub?: string }).sub ?? null;
  } catch {
    return null;
  }
};

type Row = Record<string, unknown>;
/** A failure the next matching request gets: an HTTP status with PostgREST's body, or a network error. */
export interface Failure {
  table: string;
  method?: string;
  status?: number;
  body?: Row;
  network?: boolean;
  /** How many requests fail (default all from now on). */
  times?: number;
}

const HEADERS = { ...CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };

/** One PostgREST filter value against a row's value: eq., neq., gt., in.(…), is.null, not.is.null. */
function matches(v: unknown, f: string): boolean {
  if (f.startsWith('eq.')) return String(v) === f.slice(3);
  if (f.startsWith('neq.')) return String(v) !== f.slice(4);
  if (f.startsWith('gt.')) return Number(v) > Number(f.slice(3));
  if (f.startsWith('in.(')) return f.slice(4, -1).split(',').map((x) => x.replace(/^"|"$/g, '')).includes(String(v));
  if (f === 'is.null') return v === null || v === undefined;
  if (f === 'not.is.null') return v !== null && v !== undefined;
  return true;
}
const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns']);

export function fakeSupabase(seed: Partial<Record<'documents' | 'runs' | 'api_keys', Row[]>> = {}) {
  const rows: Record<string, Row[]> = { documents: [...(seed.documents ?? [])], runs: [...(seed.runs ?? [])], api_keys: [...(seed.api_keys ?? [])] };
  const seen: { method: string; table: string; user: string | null; url: string }[] = [];
  const failures: Failure[] = [];
  let n = 1000;
  let seq = Math.max(0, ...rows.runs.map((r) => Number(r.seq ?? 0)));

  const filtered = (table: string, user: string | null, u: URL) => {
    const filters = [...u.searchParams.entries()].filter(([k]) => !RESERVED.has(k));
    let out = rows[table].filter((r) => r.user_id === user && filters.every(([k, f]) => matches(r[k], f)));
    const order = u.searchParams.get('order');
    if (order) {
      const [col, dir] = order.split('.');
      out = [...out].sort((a, b) => (String(a[col]).localeCompare(String(b[col]), undefined, { numeric: true }) * (dir === 'desc' ? -1 : 1)));
    }
    const offset = Number(u.searchParams.get('offset') ?? 0);
    const limit = u.searchParams.has('limit') ? Number(u.searchParams.get('limit')) : Infinity;
    return out.slice(offset, offset + limit);
  };
  // What the browser may read: never a key's hash (0001's column grant).
  const shown = (r: Row) => {
    const out = { ...r };
    delete out.key_hash;
    return out;
  };

  const handle = async (route: Route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: HEADERS });
    if (u.pathname.endsWith('/functions/v1/sign-in-link')) {
      const body = JSON.parse(req.postData() ?? '{}') as { action?: string; email?: string };
      return route.fulfill({ json: body.action === 'verify' ? { status: 'verified', tokenHash: `th-${body.email}` } : { status: 'sent', withCode: true }, headers: HEADERS });
    }
    if (u.pathname === '/auth/v1/verify') {
      const body = JSON.parse(req.postData() ?? '{}') as { token_hash?: string };
      const who = PEOPLE.find((p) => `th-${p.email}` === body.token_hash) ?? BOB;
      const exp = Math.floor(Date.now() / 1000) + 3600;
      return route.fulfill({ json: { access_token: jwt(who.id, who.email), token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: `refresh-${who.id}`, user: who }, headers: HEADERS });
    }
    if (u.pathname === '/auth/v1/logout') return route.fulfill({ status: 204, headers: HEADERS });
    if (u.pathname.startsWith('/auth/v1/user')) {
      const sub = subOf(req.headers().authorization);
      return route.fulfill({ json: PEOPLE.find((p) => p.id === sub) ?? ANN, headers: HEADERS });
    }
    const m = /^\/rest\/v1\/(rpc\/set_baseline|documents|runs|api_keys)$/.exec(u.pathname);
    if (!m) return route.fulfill({ status: 200, json: null, headers: HEADERS });
    const table = m[1];
    const user = subOf(req.headers().authorization);
    seen.push({ method: req.method(), table, user, url: req.url() });
    const fail = failures.find((f) => f.table === table && (!f.method || f.method === req.method()) && (f.times ?? 1) > 0);
    if (fail) {
      if (fail.times !== undefined) fail.times--;
      if (fail.network) return route.abort('failed');
      // PostgREST's 503 carries Retry-After, which supabase-js honours when it tries a read again (3 times).
      return route.fulfill({ status: fail.status ?? 500, json: fail.body ?? { code: 'XX000', message: 'fake failure' }, headers: fail.status === 503 ? { ...HEADERS, 'retry-after': '0' } : HEADERS });
    }
    const single = (req.headers().accept ?? '').includes('vnd.pgrst.object');
    const answer = (status: number, list: Row[]) => {
      if (single) {
        if (list.length !== 1) return route.fulfill({ status: 406, json: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' }, headers: HEADERS });
        return route.fulfill({ status, json: shown(list[0]), headers: HEADERS });
      }
      return route.fulfill({ status, json: list.map(shown), headers: HEADERS });
    };
    if (table === 'rpc/set_baseline') {
      const { p_run_id } = JSON.parse(req.postData() ?? '{}') as { p_run_id?: string };
      const run = rows.runs.find((r) => r.id === p_run_id && r.user_id === user);
      if (!run) return route.fulfill({ status: 400, json: { code: 'P0002', message: 'run not found', hint: 'run-not-found' }, headers: HEADERS });
      for (const r of rows.runs) if (r.document_id === run.document_id) r.is_baseline = r === run;
      return route.fulfill({ status: 204, headers: HEADERS });
    }
    if (req.method() === 'GET') return answer(200, filtered(table, user, u));
    if (req.method() === 'POST') {
      const body = JSON.parse(req.postData() ?? '{}') as Row;
      if (table === 'documents' && rows.documents.some((d) => d.user_id === user && d.name === body.name)) {
        return route.fulfill({ status: 409, json: { code: '23505', message: 'duplicate key value violates unique constraint' }, headers: HEADERS });
      }
      const now = new Date(Date.now() + n).toISOString();
      const row: Row = { id: `${table}-${++n}`, created_at: now, ...body, user_id: user };
      if (table === 'documents') row.keep_text ??= false;
      if (table === 'api_keys') Object.assign(row, { last_used_at: null, revoked_at: null });
      if (table === 'runs') {
        row.seq = ++seq;
        row.source ??= 'web';
        // A document's first run is its baseline (0001's trigger).
        row.is_baseline = !rows.runs.some((r) => r.document_id === body.document_id);
        row.transcript ??= null;
      }
      rows[table].push(row);
      return answer(201, [row]);
    }
    if (req.method() === 'PATCH') {
      const body = JSON.parse(req.postData() ?? '{}') as Row;
      const hit = filtered(table, user, u);
      for (const r of hit) Object.assign(r, body);
      if (table === 'documents' && body.keep_text === false) for (const r of rows.runs) if (hit.some((d) => d.id === r.document_id)) r.transcript = null;
      return answer(200, hit);
    }
    if (req.method() === 'DELETE') {
      if (![...u.searchParams.keys()].some((k) => !RESERVED.has(k))) return route.fulfill({ status: 400, json: { code: '21000', message: 'DELETE requires a WHERE clause' }, headers: HEADERS });
      const hit = new Set(filtered(table, user, u));
      rows[table] = rows[table].filter((r) => !hit.has(r));
      // The cascade: a document's runs go with it.
      if (table === 'documents') rows.runs = rows.runs.filter((r) => ![...hit].some((d) => d.id === r.document_id));
      return route.fulfill({ status: 204, headers: HEADERS });
    }
    return route.fulfill({ status: 204, headers: HEADERS });
  };
  return { rows, seen, failures, handle };
}

/** The capture mount: health, and each upload answered with the next recorded capture of `queue`. */
export function fakeHub(queue: string[] = []) {
  const results = new Map<string, string>();
  let k = 0;
  const uploads: { auth: string | undefined }[] = [];
  const health = { body: HEALTH as Record<string, unknown>, status: 200, network: false };
  const submit: { status: number; body: Record<string, unknown> | null; network: boolean } = { status: 202, body: null, network: false };
  const handle = async (route: Route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: HEADERS });
    if (path.endsWith('/api/health')) {
      if (health.network) return route.abort('failed');
      return route.fulfill({ status: health.status, json: health.body, headers: HEADERS });
    }
    if (path.endsWith('/api/jobs') && req.method() === 'POST') {
      uploads.push({ auth: req.headers().authorization });
      if (submit.network) return route.abort('failed');
      if (submit.status !== 202) return route.fulfill({ status: submit.status, json: submit.body ?? {}, headers: HEADERS });
      const id = `${(++k).toString(16).padStart(32, '0')}`;
      results.set(id, capture(queue.shift() ?? 'good-table'));
      return route.fulfill({ status: 202, json: { id, status: 'running' }, headers: HEADERS });
    }
    const job = /\/api\/jobs\/([0-9a-f]{32})(\/result)?$/.exec(path);
    if (job && req.method() === 'DELETE') return route.fulfill({ status: 204, headers: HEADERS });
    if (job && job[2]) return route.fulfill({ body: results.get(job[1]) ?? '{}', contentType: 'application/json', headers: HEADERS });
    if (job) return route.fulfill({ json: { id: job[1], status: 'done', stage: null, failure: null }, headers: HEADERS });
    return route.fulfill({ status: 404, json: {}, headers: HEADERS });
  };
  return { handle, uploads, health, submit, queue };
}

/** Routes both fakes for a page. */
export async function useFakes(page: Page, db = fakeSupabase(), hub = fakeHub()) {
  await page.route('https://auth.hintwise.org/**', db.handle);
  await page.route(`${HUB}/**`, hub.handle);
  return { db, hub };
}

/** Signs in through the "Email code" panel, with the fake's emailed code. */
export async function emailCodeSignIn(page: Page, email: string) {
  await page.getByRole('button', { name: 'Email code' }).click();
  await page.getByRole('textbox', { name: 'Email for a sign-in code' }).fill(email);
  await page.getByRole('button', { name: 'Email me a sign-in code' }).click();
  await page.getByText(`We sent a 6-digit code to ${email}`).waitFor();
  await page.getByLabel('Sign-in code').fill('123456');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: new RegExp(email.replace(/[.@]/g, '\\$&')) }).waitFor();
}

/** A PDF to upload (the fake hub does not read it). */
export const pdf = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\n%fake\n') });
