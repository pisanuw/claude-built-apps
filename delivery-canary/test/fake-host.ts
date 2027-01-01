/**
 * A stand-in for the hosts the signed-in page calls: the Data API (rows kept per person, as row level security keeps
 * them), the sign-in service's token refresh, and this app's own functions under /api/. It notes for every request
 * whose token it carried, and runs a hook after a request's answer is made and before the page hears it. The page's
 * own src/main.ts and supabase-js run over it, so the same tests can be run on the code before a change.
 */
import { evaluate, toReport } from '../src/core/findings';
import { analyseEmail } from '../src/core/email';
import { emptyResult } from '../src/core/linkcheck';
import { sampleEmail } from '../src/core/sample';
import type { CheckReport } from '../src/core/types';

export const ANN = '00000000-0000-4000-8000-0000000000aa';
export const BOB = '00000000-0000-4000-8000-0000000000bb';
export const SCHEMA = 'app_delivery_canary';
export const TABLES = ['shops', 'checks', 'order_scans', 'seed_inboxes', 'shop_connections', 'canary_orders', 'canary_schedules'] as const;
export type Table = (typeof TABLES)[number];
export type Row = Record<string, unknown> & { user_id: string };

export const nameOf = (id: string | null) => (id === ANN ? 'Ann' : id === BOB ? 'Bob' : 'nobody');
const b64url = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
export const jwtFor = (id: string) => `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({ sub: id, role: 'authenticated', name: 'ÿÿ>>??' })}.c2ln`;
export function subjectOf(authorization: string | null): string | null {
  try {
    return (JSON.parse(Buffer.from((authorization ?? '').split('.')[1], 'base64url').toString()) as { sub?: string }).sub ?? null;
  } catch {
    return null;
  }
}
/** A session as supabase-js stores it. */
export const sessionOf = (id: string, seconds = 3600, token = jwtFor(id)) => ({
  access_token: token,
  token_type: 'bearer',
  expires_in: seconds,
  expires_at: Math.floor(Date.now() / 1000) + seconds,
  refresh_token: `refresh-${nameOf(id)}`,
  user: { id, email: `${nameOf(id).toLowerCase()}@example.com`, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-12-01T00:00:00Z' },
});

export const RAW = sampleEmail('https://files.juniperstitch.example/d/abc/pattern.pdf');
export const shopId = (id: string) => `11111111-1111-4111-8111-1111111111${id.slice(-2)}`;
export const VARIANT = 'gid://shopify/ProductVariant/42';
const json = (body: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const linkResult = (url: string) => ({ ...emptyResult(url), status: 200, contentType: 'application/pdf', fileName: 'pattern.pdf', size: 685, sha256: 'a'.repeat(64) });

async function reportOf(subject: string): Promise<CheckReport> {
  const analysis = { ...(await analyseEmail(RAW)), subject };
  const input = { analysis, placement: 'inbox' as const, link: linkResult('https://files.juniperstitch.example/d/abc/pattern.pdf'), linkSkipped: '', baseline: null, seed: null };
  return toReport(input, evaluate(input));
}

export class FakeHost {
  readonly rows: Record<Table, Row[]> = { shops: [], checks: [], order_scans: [], seed_inboxes: [], shop_connections: [], canary_orders: [], canary_schedules: [] };
  /** Every request as "METHOD path as Ann", in order. */
  readonly sent: string[] = [];
  /** Requests still out. */
  open = 0;
  /** Runs after the answer to request number `n` (from 0) is made, before the page has it. */
  after: ((n: number, request: string) => void | Promise<void>) | null = null;
  /** The request number whose answer is a failure of the server. */
  breaks = -1;
  /** The next answer of /api/health waits for this. */
  health: Promise<void> | null = null;
  /** The session a refresh is answered with. */
  refresh: (() => unknown) | null = null;
  /** The next seed inbox check finds the email. */
  found = false;
  /** How long ago the next canary says it was placed. */
  placedAgoMs = 50_000;
  private made = 0;

  /** A person with one of everything; `without` leaves tables empty. */
  async person(id: string, without: Table[] = []): Promise<void> {
    const n = nameOf(id);
    const add = (t: Table, r: Record<string, unknown>) => {
      if (!without.includes(t)) this.rows[t].push({ user_id: id, ...r });
    };
    const shop = shopId(id);
    const at = '2026-11-01T00:00:00+00:00';
    const x = id.slice(-2);
    add('shops', { id: shop, name: `${n} shop`, delivery_app: 'unknown', baseline: null, created_at: at, updated_at: at });
    add('checks', { id: `22222222-2222-4222-8222-2222222222${x}`, shop_id: shop, created_at: '2026-11-02T09:00:00+00:00', verdict: 'pass', placement: 'inbox', subject: `${n} check`, report: await reportOf(`${n} check`) });
    add('order_scans', {
      id: `33333333-3333-4333-8333-3333333333${x}`,
      shop_id: shop,
      created_at: '2026-11-03T09:00:00+00:00',
      updated_at: '2026-11-03T09:00:00+00:00',
      file_sha256: `${x}`.repeat(32),
      file_name: `${n} orders.csv`,
      grace_minutes: 60,
      orders_total: 1,
      flagged: 0,
      summary: { scannedAt: '2026-11-03T09:00:00.000Z', asOf: '', firstOrderAt: '', lastOrderAt: '', graceMinutes: 60, counts: { orders: 1, digital: 1, delivered: 1, late: 0, waiting: 0, notPaid: 0, refunded: 0, cancelled: 0, physical: 0, undated: 0 }, late: [], lateNotKept: 0, notes: [], compared: null, droppedPersonal: [] },
    });
    add('seed_inboxes', { shop_id: shop, address: `${n.toLowerCase()}.canary@gmail.com`, sender: `orders@${n.toLowerCase()}.example`, subject_hint: '', has_secret: true, last_checked_at: '2026-11-04T09:00:00+00:00', last_outcome: 'not-found' });
    add('shop_connections', { shop_id: shop, shop_domain: `${n.toLowerCase()}.myshopify.com`, client_id: `client-of-${n}`, scopes: 'read_orders,read_products,write_draft_orders', shop_name: `${n} shop`, canary_email: without.includes('seed_inboxes') ? '' : `${n.toLowerCase()}.canary@gmail.com`, updated_at: at });
    add('canary_orders', { id: `44444444-4444-4444-8444-4444444444${x}`, shop_id: shop, created_at: '2026-11-05T09:00:00+00:00', variant_id: VARIANT, variant_title: `${n} pattern`, status: 'placed', order_name: `#${n}1`, placed_at: '2026-11-05T09:00:00+00:00', arrived_at: null, transit_seconds: null, placement: null, seed_where: null, check_id: null, error: '', source: 'page' });
    add('canary_schedules', { shop_id: shop, enabled: true, cadence: 'daily', weekday: 1, hour: 7, variant_id: VARIANT, variant_title: `${n} pattern`, alerts: true, digest: false, next_run_at: '2026-11-06T07:00:00+00:00', last_run_at: null, last_outcome: '', last_digest_at: null, updated_at: at });
  }

  /** What a person has, as text, for comparing before and after. */
  kept(id: string): string {
    return JSON.stringify(TABLES.map((t) => [t, this.rows[t].filter((r) => r.user_id === id)]));
  }

  readonly fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, 'https://delivery-canary.test');
    const headers = new Headers(init?.headers);
    if (u.pathname === '/auth/v1/token') return json(this.refresh?.() ?? null);
    if (u.pathname === '/api/health') {
      const wait = this.health;
      this.health = null;
      await wait;
      return json({ ok: true, seedKeep: true });
    }
    const data = u.pathname.startsWith('/rest/v1/') && (headers.get('content-profile') ?? headers.get('accept-profile')) === SCHEMA;
    // The template's own calls (the profile, the sign-in service) are not this app's.
    if (!data && !u.pathname.startsWith('/api/')) return json(null);
    const who = subjectOf(headers.get('authorization'));
    const method = init?.method ?? 'GET';
    const n = this.sent.push(`${method} ${u.pathname.replace('/rest/v1/', '')} as ${nameOf(who)}`) - 1;
    this.open += 1;
    try {
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {};
      const res = who === null ? json({ message: 'no person' }, 401) : n === this.breaks ? json({ message: 'broken', error: 'broken' }, 500) : data ? this.table(u, method, headers, body, who) : this.api(u.pathname.slice('/api/'.length), body, who);
      // The page never has an answer in the same turn as its request.
      await Promise.resolve();
      await this.after?.(n, this.sent[n]);
      return res;
    } finally {
      this.open -= 1;
    }
  }) as typeof fetch;

  private table(u: URL, method: string, headers: Headers, body: Record<string, unknown>, who: string): Response {
    const t = u.pathname.slice('/rest/v1/'.length) as Table;
    const own = (r: Row) => r.user_id === who && [...u.searchParams].every(([k, v]) => (v.startsWith('eq.') ? String(r[k]) === v.slice(3) : v.startsWith('neq.') ? String(r[k]) !== v.slice(4) : true));
    let hits = this.rows[t].filter(own);
    if (method === 'DELETE') {
      this.rows[t] = this.rows[t].filter((r) => !own(r));
      if (t === 'shop_connections') this.rows.canary_schedules = this.rows.canary_schedules.filter((r) => r.user_id !== who);
      return json(null, 204);
    }
    if (method === 'PATCH') {
      for (const r of hits) Object.assign(r, body);
      return json(null, 204);
    }
    if (method === 'POST') {
      const keys = (u.searchParams.get('on_conflict') ?? 'id').split(',');
      const old = this.rows[t].find((r) => keys.every((k) => r[k] === body[k]));
      if (old && old.user_id !== who) return json({ code: '42501', message: 'new row violates row-level security policy' }, 403);
      const row: Row = old ? Object.assign(old, body) : { id: `55555555-5555-4555-8555-${String(++this.made).padStart(12, '0')}`, created_at: new Date().toISOString(), ...body, user_id: who };
      if (!old) this.rows[t].push(row);
      hits = [row];
    }
    const [col, dir] = (u.searchParams.get('order') ?? '').split('.');
    if (col) hits = [...hits].sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : 1) * (dir === 'desc' ? -1 : 1));
    hits = hits.slice(0, Number(u.searchParams.get('limit') ?? 1000));
    const one = headers.get('accept')?.includes('vnd.pgrst.object');
    if (one && hits.length !== 1) return json({ code: 'PGRST116', message: 'not one row', details: `The result contains ${hits.length} rows` }, 406);
    return json(structuredClone(one ? hits[0] : hits));
  }

  private api(route: string, b: Record<string, unknown>, who: string): Response {
    if (route === 'link-check') return json(linkResult(String(b.url)));
    const shop = String(b.shopId);
    if (!this.rows.shops.some((s) => s.id === shop && s.user_id === who)) return json({ error: 'This shop is not yours.', outcome: 'no-shop' }, 404);
    const put = (t: Table, r: Record<string, unknown>) => {
      this.rows[t] = this.rows[t].filter((x) => x.shop_id !== shop);
      this.rows[t].push({ user_id: who, shop_id: shop, ...r });
    };
    const seed = this.rows.seed_inboxes.find((r) => r.shop_id === shop);
    switch (route) {
      case 'shopify/connect':
        put('shop_connections', { shop_domain: b.domain, client_id: b.clientId, scopes: 'read_orders,read_products,write_draft_orders', shop_name: 'Connected shop', canary_email: seed?.address ?? '', updated_at: '2026-11-07T00:00:00+00:00' });
        return json({ connected: true, shopName: 'Connected shop', domain: b.domain, scopes: ['read_orders'], products: true, canaryEmail: seed?.address ?? '' });
      case 'shopify/products':
        return json({ variants: [{ id: 'gid://shopify/ProductVariant/77', title: `Found for ${nameOf(who)}`, price: '4.00', status: 'active' }] });
      case 'shopify/orders':
        return json({ orders: [{ name: `#${nameOf(who)}-late`, createdAt: '2026-11-04T08:00:00.000Z', paidAt: '2026-11-04T08:00:00.000Z', fulfilledAt: '', cancelledAt: '', financial: 'paid', fulfillment: 'unfulfilled', lines: [{ name: 'Fox pattern', sku: '', quantity: 1, requiresShipping: false, fulfillment: 'unfulfilled' }] }], partial: false, days: 30 });
      case 'shopify/canary': {
        const placedAt = new Date(Date.now() - this.placedAgoMs).toISOString();
        const id = `66666666-6666-4666-8666-${String(++this.made).padStart(12, '0')}`;
        this.rows.canary_orders.push({ user_id: who, id, shop_id: shop, created_at: placedAt, variant_id: b.variantId, variant_title: b.variantTitle, status: 'placed', order_name: '#New', placed_at: placedAt, arrived_at: null, transit_seconds: null, placement: null, seed_where: null, check_id: null, error: '', source: 'page' });
        return json({ canaryId: id, orderName: '#New', placedAt, variantTitle: b.variantTitle, seedAddress: seed?.address ?? '' });
      }
      case 'schedule': {
        const r = { enabled: b.enabled, cadence: b.cadence, weekday: b.weekday, hour: b.hour, variant_id: b.variantId, variant_title: b.variantTitle, alerts: b.alerts, digest: b.digest, next_run_at: null, last_run_at: null, last_outcome: '', last_digest_at: null, updated_at: '2026-11-08T00:00:00+00:00' };
        put('canary_schedules', r);
        return json({ schedule: { shop_id: shop, ...r } });
      }
      case 'seed-check':
        put('seed_inboxes', { address: b.address, sender: b.sender, subject_hint: b.subject, has_secret: b.remember, last_checked_at: '2026-11-09T00:00:00+00:00', last_outcome: this.found ? 'found' : 'not-found' });
        return json(this.found ? { found: true, where: 'promotions', placement: 'promotions', receivedAt: new Date().toISOString(), labels: [], truncated: false, raw: Buffer.from(RAW).toString('base64'), kept: b.remember, saved: true } : { found: false, kept: b.remember, saved: true });
      default:
        return json({ error: 'no route' }, 404);
    }
  }
}
