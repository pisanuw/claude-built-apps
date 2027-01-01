/**
 * The real page (src/main.ts over supabase-js) on the stand-in of test/fake-host.ts, and every press on it that sends
 * something for the signed-in person. A test opens Ann's page, presses, and lets Bob sign in at any moment: in another
 * tab without this page hearing of it (`signIn`), or so that the page hears it and becomes his (`hears`).
 */
import { vi } from 'vitest';
import { ANN, BOB, FakeHost, nameOf, RAW, sessionOf, type Table } from './fake-host';

export let host: FakeHost;
/** How long the page waits between two looks at a late session, in ms. */
export const late = { ms: 1 };
let key = '';
let hosts = 0;

/** What another tab leaves in the storage that every tab of the site reads. */
export const signIn = (s: ReturnType<typeof sessionOf> | null) => (s ? localStorage.setItem(key, JSON.stringify(s)) : localStorage.removeItem(key));

export const $ = <T extends HTMLElement = HTMLElement>(sel: string): T => {
  const e = document.querySelector<T>(sel);
  if (!e) throw new Error(`no ${sel}`);
  return e;
};
export const text = (sel: string) => $(sel).textContent ?? '';
export const type = (sel: string, v: string) => {
  const e = $<HTMLInputElement>(sel);
  e.value = v;
  e.dispatchEvent(new Event('input', { bubbles: true }));
};
const submit = (sel: string) => $(sel).dispatchEvent(new Event('submit', { cancelable: true }));
const file = (sel: string, name: string, body: string) => {
  const f = new File([body], name, { lastModified: Date.parse('2026-11-05T00:00:00Z') });
  Object.defineProperty(f, 'arrayBuffer', { value: async () => new TextEncoder().encode(body).buffer, configurable: true });
  Object.defineProperty($(sel), 'files', { value: [f], configurable: true, writable: true });
  return () => void Object.defineProperty($(sel), 'files', { value: [], configurable: true, writable: true });
};

const realSetTimeout = globalThis.setTimeout;
const pause = (ms: number) => new Promise<void>((r) => realSetTimeout(r, ms));
/**
 * Until nothing is out and nothing was sent for `turns` timers in a row. The page asks for a late session 20 times, a
 * timer apart, before it refuses: counted in timers and not in time, a slow machine waits as long as it needs.
 */
export async function quiet(turns = 90): Promise<void> {
  let n = -1;
  for (let still = 0; still < turns; still += 1) {
    if (host.open || host.sent.length !== n) {
      n = host.sent.length;
      still = 0;
    }
    await pause(1);
  }
}

/** The page with `session` in storage, loaded. Ann has nothing in the tables `without`; `first` runs before the page's first request. */
export async function openAs(id: string, without: Table[] = [], session: ReturnType<typeof sessionOf> | null = sessionOf(id), first?: () => void): Promise<void> {
  late.ms = 1;
  host = new FakeHost();
  await host.person(ANN, without);
  await host.person(BOB);
  localStorage.clear();
  const name = `t${++hosts}`;
  key = `sb-${name}-auth-token`;
  vi.stubEnv('VITE_SUPABASE_URL', `https://${name}.example.test`);
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
  vi.stubGlobal('fetch', host.fetch);
  // The page asks 20 times, 50 ms apart, for a late session: `late.ms` apart here.
  vi.stubGlobal('setTimeout', ((f: () => void, ms?: number, ...a: []) => realSetTimeout(f, ms === 50 ? late.ms : ms, ...a)) as typeof setTimeout);
  signIn(session);
  document.body.innerHTML = '<div id="app"></div>';
  vi.resetModules();
  first?.();
  await import('../src/main');
  await quiet();
}

/**
 * The page hears who is signed in now: the tab is shown again and supabase-js reads the stored session, or another tab
 * tells it of a sign-out. Resolves once the page is that person's.
 */
export async function hears(id: string | null): Promise<void> {
  const n = host.sent.length;
  signIn(id ? sessionOf(id) : null);
  if (id) window.dispatchEvent(new Event('visibilitychange'));
  else {
    const tab = new BroadcastChannel(key);
    tab.postMessage({ event: 'SIGNED_OUT', session: null });
    await pause(20);
    tab.close();
  }
  const there = () => (id ? host.sent.slice(n).includes(`GET shops as ${nameOf(id)}`) : text('#save-note').startsWith('Sign in'));
  for (let i = 0; i < 400 && !there(); i++) await pause(5);
  if (!there()) throw new Error(`the page did not hear of ${nameOf(id)}`);
}

/** Everything the page shows and holds: its elements, and what is in its fields. */
export function screen(): string {
  const main = $('main').cloneNode(true) as HTMLElement;
  const fields = [...document.querySelectorAll<HTMLInputElement>('main input, main select, main textarea')].map((e) => `${e.id || e.value}=${e.type === 'radio' || e.type === 'checkbox' ? e.checked : e.value}`);
  // Which option was first drawn as chosen, and where the focus may go, say nothing of a person.
  return `${main.innerHTML.replace(/></g, '>\n<')}\n${fields.join('\n')}`;
}

export interface Flow {
  name: string;
  /** Tables in which Ann has nothing. */
  without?: Table[];
  found?: boolean;
  placedAgoMs?: number;
  /** Typed or opened before the press. */
  before?: () => void | Promise<void>;
  press: () => void;
  /** Where the refusal is said. */
  says: string;
  /** Fields that keep what was typed when the press is refused. */
  keeps?: Record<string, string>;
}

const OLD = '2026-11-05T00:00:00.000Z';
export const ORDERS_CSV = `Name,Financial Status,Paid at,Fulfillment Status,Created at,Lineitem quantity,Lineitem name,Lineitem requires shipping,Lineitem fulfillment status\n#Ann7,paid,${OLD},unfulfilled,${OLD},1,Fox pattern,false,pending\n`;
/** An email with a second link that may be the download, so that the result offers to test it. */
export const TWO_LINKS = RAW.replaceAll('Shop new arrivals', 'Download the chart').replaceAll('https://juniperstitch.example/collections/new', 'https://files.juniperstitch.example/d/abc/chart.pdf');
const connectFields = { '#shopify-domain': 'annie.myshopify.com', '#shopify-client-id': 'client-typed', '#shopify-client-secret': 'shpss_typed_secret' };
const seedFields = { '#seed-address': 'typed@gmail.com', '#seed-sender': 'typed.example', '#seed-subject': 'typed words', '#seed-password': 'abcdefghijklmnop' };
const fill = (fields: Record<string, string>) => () => Object.entries(fields).forEach(([k, v]) => type(k, v));

export const FLOWS: Flow[] = [
  { name: 'save the shop', before: fill({ '#shop-name': 'Ann renamed' }), press: () => $('#save-shop').click(), says: '#shop-status', keeps: { '#shop-name': 'Ann renamed' } },
  { name: 'check a pasted email', before: fill({ '#eml-paste': RAW }), press: () => submit('#check-form'), says: '#check-status', keeps: { '#eml-paste': RAW.replace(/\r\n/g, '\n') } },
  { name: 'check a pasted email, no shop yet', without: ['shops', 'checks', 'order_scans', 'seed_inboxes', 'shop_connections', 'canary_orders', 'canary_schedules'], before: fill({ '#eml-paste': RAW }), press: () => submit('#check-form'), says: '#check-status' },
  { name: 'check an email file', before: () => void file('#eml-file', 'a.eml', RAW), press: () => submit('#check-form'), says: '#check-status' },
  { name: 'save the baseline', before: async () => { type('#eml-paste', RAW); submit('#check-form'); await quiet(); }, press: () => $('#set-baseline').click(), says: '#check-status' },
  { name: 'test another link', before: async () => { type('#eml-paste', TWO_LINKS); submit('#check-form'); await quiet(); }, press: () => $('.others button').click(), says: '#check-status' },
  { name: 'open a check', press: () => $('[data-view]').click(), says: '#check-status' },
  { name: 'delete a check', press: () => $('[data-delete]').click(), says: '#check-status' },
  { name: 'scan an orders file', before: () => void file('#orders-file', 'typed.csv', ORDERS_CSV), press: () => submit('#scan-form'), says: '#orders-status' },
  { name: 'open a scan', press: () => $('[data-view-scan]').click(), says: '#orders-status' },
  { name: 'delete a scan', press: () => $('[data-delete-scan]').click(), says: '#orders-status' },
  { name: 'seed check, password kept', press: () => submit('#seed-form'), says: '#seed-status' },
  { name: 'seed check, email found', found: true, press: () => submit('#seed-form'), says: '#seed-status' },
  { name: 'seed check, password typed, to be kept', before: async () => { fill(seedFields)(); $<HTMLInputElement>('#seed-remember').checked = true; }, press: () => submit('#seed-form'), says: '#seed-status', keeps: seedFields },
  { name: 'seed check, password typed, not kept, no shop yet', without: ['shops', 'checks', 'order_scans', 'seed_inboxes', 'shop_connections', 'canary_orders', 'canary_schedules'], found: true, before: fill(seedFields), press: () => submit('#seed-form'), says: '#seed-status', keeps: seedFields },
  { name: 'forget the seed inbox', press: () => $('#seed-forget').click(), says: '#seed-status' },
  { name: 'connect the shop', without: ['shop_connections'], before: fill(connectFields), press: () => submit('#shopify-form'), says: '#shopify-status', keeps: connectFields },
  { name: 'connect the shop, no shop yet', without: ['shops', 'checks', 'order_scans', 'seed_inboxes', 'shop_connections', 'canary_orders', 'canary_schedules'], before: fill(connectFields), press: () => submit('#shopify-form'), says: '#shopify-status', keeps: connectFields },
  { name: 'find a product', before: async () => { fill({ '#canary-product': 'Fox' })(); await quiet(); }, press: () => $('#canary-find').click(), says: '#shopify-status', keeps: { '#canary-product': 'Fox' } },
  { name: 'place a canary, its email arrives', found: true, press: () => $('#canary-place').click(), says: '#shopify-status' },
  { name: 'place a canary, no email', placedAgoMs: 600_000, press: () => $('#canary-place').click(), says: '#shopify-status' },
  { name: "look for an earlier canary's email", press: () => $('[data-look]').click(), says: '#shopify-status' },
  { name: "look for an earlier canary's email, found", found: true, press: () => $('[data-look]').click(), says: '#shopify-status' },
  { name: 'scan orders from Shopify', press: () => $('#shopify-scan').click(), says: '#shopify-status' },
  { name: 'disconnect the shop', press: () => $('#shopify-disconnect').click(), says: '#shopify-status' },
  { name: 'save the schedule', before: () => void ($<HTMLInputElement>('#sched-digest').checked = true), press: () => submit('#sched-form'), says: '#sched-status' },
];

/** Ann's page, ready for the press of `f`; the number of requests sent until then. */
export async function ready(f: Flow, session?: ReturnType<typeof sessionOf>): Promise<number> {
  await openAs(ANN, f.without, session);
  host.found = f.found ?? false;
  host.placedAgoMs = f.placedAgoMs ?? 50_000;
  await f.before?.();
  return host.sent.length;
}
