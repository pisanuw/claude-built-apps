// @vitest-environment jsdom
/**
 * AC-60 (CR-2): the old IANA names some browsers list are offered, preselected, written and shown under their current
 * names. (a) to (c) on the list and the device's zone with Intl replaced; (d) and (e) through the page and the real
 * Data API calls over migration 0001 (test/pglite-rest.ts). (f) is Playwright's (e2e/m2.spec.ts).
 */
import { createClient } from '@supabase/supabase-js';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TEXT } from '../src/core/messages';
import { browserZone, currentZoneName, formatInZone, sortedZones, zoneAliases, zoneList } from '../src/core/zones';
import { SupabaseApi, type Api } from '../src/lib/api';
import { CLIENT_OPTIONS } from '../src/lib/supabase';
import { mountApp, type Person } from '../src/ui/app';
import { S, uid } from './db';
import { PgRest, tokenFor } from './pglite-rest';
import { pinClock } from './clock-shift';

// Review R5.1-4: this file's dates are written as of December 2026 (a schedule around the change of the clocks in
// March 2027, a puzzle that has not opened, one closed in December), so its clock, and the stand-in database's, is
// pinned there; the dates stay as written whenever it runs. The other files run with TPS_CLOCK_AT moved freely.
pinClock('2026-12-17T12:00:00Z');

vi.setConfig({ testTimeout: 60_000 });

const OLD = ['Africa/Abidjan', 'Asia/Calcutta', 'Asia/Katmandu', 'Asia/Rangoon', 'Asia/Saigon', 'Europe/Kiev', 'Europe/Madrid', 'UTC'];
const CURRENT = ['Africa/Abidjan', 'Asia/Kolkata', 'Asia/Kathmandu', 'Asia/Yangon', 'Asia/Ho_Chi_Minh', 'Europe/Kyiv', 'Europe/Madrid', 'UTC'];
/** The same zones in order (review R2.2-6): a mapped name sits at its own place, not at its old name's. */
const SORTED = ['Africa/Abidjan', 'Asia/Ho_Chi_Minh', 'Asia/Kathmandu', 'Asia/Kolkata', 'Asia/Yangon', 'Europe/Kyiv', 'Europe/Madrid', 'UTC'];
const intl = Intl as unknown as { supportedValuesOf: (k: string) => string[] };
const realSupported = intl.supportedValuesOf;
const realResolved = Intl.DateTimeFormat.prototype.resolvedOptions;

function withList(list: string[]) {
  intl.supportedValuesOf = () => [...list];
}
function withDevice(tz: string) {
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
    return { ...realResolved.call(this), timeZone: tz };
  });
}

let rest: PgRest;
beforeAll(async () => {
  rest = await PgRest.start();
}, 60_000);
let destroy: (() => void) | null = null;
afterEach(() => {
  intl.supportedValuesOf = realSupported;
  vi.restoreAllMocks();
  destroy?.();
  destroy = null;
  document.body.replaceChildren();
  history.replaceState(null, '', '/');
});

let next = 0xc000;
const apiOf = (p: Person): Api =>
  new SupabaseApi(
    createClient('https://auth.hintwise.org', 'anon-key', {
      ...CLIENT_OPTIONS,
      auth: { ...CLIENT_OPTIONS.auth, persistSession: false, autoRefreshToken: false, storageKey: `tps-zone-${p.id}` },
      global: { fetch: rest.fetch(), headers: { Authorization: `Bearer ${tokenFor(p.id)}` } },
    }),
  );
async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 40_000; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 0));
  }
  throw new Error(`timed out waiting for ${what}`);
}
const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const optionsOf = (id: string) => [...byId<HTMLSelectElement>(id).options].map((o) => o.value);

async function person(): Promise<Person> {
  const p = { id: uid(next++), email: `z${next}@example.com` };
  await rest.addUser(p.id, p.email);
  return p;
}
function mount(p: Person) {
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  // The page's own defaults: zoneList() and browserZone(), so the replaced Intl is what it reads.
  destroy = mountApp(root, { onPerson: (cb) => cb(p), apiFor: apiOf, mountSignIn: null }).destroy;
}

describe('AC-60 (a) to (c): the alias map, the list and the device zone', () => {
  it('(a) lists every alias mapped, and Intl accepts each old and each current name', () => {
    expect(Object.keys(zoneAliases).length).toBeGreaterThanOrEqual(5);
    for (const [k, v] of [['Europe/Kiev', 'Europe/Kyiv'], ['Asia/Calcutta', 'Asia/Kolkata'], ['Asia/Saigon', 'Asia/Ho_Chi_Minh'], ['Asia/Katmandu', 'Asia/Kathmandu'], ['Asia/Rangoon', 'Asia/Yangon']]) expect(zoneAliases[k]).toBe(v);
    for (const [k, v] of Object.entries(zoneAliases)) {
      expect(() => new Intl.DateTimeFormat('en', { timeZone: k }), k).not.toThrow();
      expect(() => new Intl.DateTimeFormat('en', { timeZone: v }), v).not.toThrow();
      expect(zoneAliases[v], `${v} is itself current`).toBeUndefined();
    }
    expect(currentZoneName('Europe/Madrid')).toBe('Europe/Madrid');
    expect(currentZoneName('Not/AZone')).toBe('Not/AZone');
    expect(currentZoneName('toString')).toBe('toString');
  });

  it('(b) the list offers every zone once under its current name, with old names, current names or both', () => {
    for (const list of [OLD, CURRENT, [...OLD, ...CURRENT]]) {
      withList(list);
      const zones = zoneList();
      expect(zones).toEqual(SORTED);
      expect(new Set(zones)).toEqual(new Set(CURRENT));
      expect(zones).not.toContain('Europe/Kiev');
    }
  });

  it("R2.2-6: Node's own list (CLDR's old names, as Chromium's) comes out in order, each zone once", () => {
    const zones = zoneList();
    expect(zones).toEqual([...zones].sort());
    expect(zones).toContain('Asia/Kolkata');
    expect(zones).not.toContain('Asia/Calcutta');
    expect(zones.indexOf('Asia/Kolkata')).toBeGreaterThan(zones.indexOf('Asia/Kathmandu'));
    expect(sortedZones(['Europe/Madrid', 'Europe/Kiev', 'Europe/Kyiv'])).toEqual(['Europe/Kyiv', 'Europe/Madrid']);
  });

  it('R2.2-7: an engine that does not know the current name keeps the old one it knows; one that knows it maps', () => {
    const notKyiv = (tz: string) => tz !== 'Europe/Kyiv';
    expect(currentZoneName('Europe/Kiev', notKyiv)).toBe('Europe/Kiev');
    expect(currentZoneName('Asia/Calcutta', notKyiv)).toBe('Asia/Kolkata');
    expect(currentZoneName('Europe/Kiev', () => true)).toBe('Europe/Kyiv');
    expect(currentZoneName('Europe/Madrid', () => false)).toBe('Europe/Madrid');
  });

  it("(c) the device's own zone is preselected under its current name; a zone with no alias as it is", () => {
    withDevice('Europe/Kiev');
    expect(browserZone()).toBe('Europe/Kyiv');
    vi.restoreAllMocks();
    withDevice('Europe/Madrid');
    expect(browserZone()).toBe('Europe/Madrid');
  });

  it('(e) a time in a zone stored under its old name reads with the current name and the same instant', () => {
    expect(formatInZone('2027-01-11T03:30:00Z', 'Asia/Calcutta')).toBe('Mon 11 Jan, 09:00 (Asia/Kolkata)');
    expect(formatInZone('2027-01-11T03:30:00Z', 'Asia/Kolkata')).toBe('Mon 11 Jan, 09:00 (Asia/Kolkata)');
  });
});

describe('AC-60 (b) to (e) through the page', () => {
  it('(b, c, d) the make-group select: current names only, Kyiv preselected on a Kiev device, and create_group carries "Europe/Kyiv"', async () => {
    for (const list of [OLD, CURRENT]) {
      withList(list);
      withDevice('Europe/Kiev');
      const a = await person();
      mount(a);
      await until(() => !!byId('make-zone'), 'the make form');
      expect(optionsOf('make-zone')).toEqual(SORTED);
      expect(byId<HTMLSelectElement>('make-zone').value).toBe('Europe/Kyiv');
      byId<HTMLInputElement>('make-name').value = 'Kyiv club';
      byId<HTMLInputElement>('make-age').checked = true;
      byId<HTMLFormElement>('make-name').form!.requestSubmit();
      await until(() => !!byId('join-code-value'), 'the group page');
      const [g] = await rest.db.query<{ tz: string }>(`select tz from ${S}.groups where user_id = $1`, [a.id]).then((r) => r.rows);
      expect(g.tz).toBe('Europe/Kyiv');
      destroy?.();
      vi.restoreAllMocks();
      history.replaceState(null, '', '/');
    }
  });

  it('(e, d) a group stored as "Asia/Calcutta": shown as Asia/Kolkata on every page, the setup select holds it, the stored name is not rewritten by showing or by a save that keeps the zone, and a new zone is written under its current name', async () => {
    withList(OLD);
    const a = await person();
    const b = await person();
    const g = await apiOf(a).createGroup('Calcutta club', 'Asia/Calcutta', true);
    if (!g.ok) throw new Error(g.code);
    await rest.db.query(`update ${S}.season_puzzles set open_at = '2027-01-11T03:30:00Z', close_at = '2027-01-12T03:30:00Z' where id = $1`, [g.season_puzzle_id]);
    await apiOf(b).joinGroup(g.join_code, 'Bea', true);
    mount(a);
    const text = () => document.querySelector('main')?.textContent ?? '';
    location.hash = `#/g/${g.group_id}`;
    await until(() => text().includes('You run this group.'), 'the group page');
    expect(text()).toContain('Opens Mon 11 Jan, 09:00 (Asia/Kolkata)');
    expect(text()).not.toContain('Calcutta)');
    location.hash = `#/g/${g.group_id}/season/${g.season_id}`;
    await until(() => !!document.querySelector('main ol.puzzles'), 'the season page');
    expect(text()).toContain('(Asia/Kolkata)');
    location.hash = `#/g/${g.group_id}/season/${g.season_id}/setup`;
    await until(() => !!byId('setup-save'), 'the setup page');
    expect(byId<HTMLSelectElement>('setup-zone').value).toBe('Asia/Kolkata');
    expect(optionsOf('setup-zone')).not.toContain('Asia/Calcutta');
    expect(byId('setup-zone-hint').textContent).toBe('Asia/Kolkata, UTC+5:30');
    expect(byId<HTMLInputElement>('times-open-1').value).toBe('2027-01-11T09:00');
    expect(document.querySelector('label[for="times-open-1"]')?.textContent).toBe('Opens (Asia/Kolkata)');
    // A save that keeps the zone: the stored name stays, and the times stay (the same zone under either name).
    (byId<HTMLInputElement>('setup-ai-allowed')).checked = true;
    byId<HTMLFormElement>('setup-form').requestSubmit();
    await until(() => byId('setup-status')?.textContent === TEXT.saved, 'saved');
    const stored = async () => (await rest.db.query<{ tz: string }>(`select tz from ${S}.groups where id = $1`, [g.group_id])).rows[0].tz;
    expect(await stored()).toBe('Asia/Calcutta');
    const [row] = (await rest.db.query<{ open_at: Date }>(`select open_at from ${S}.season_puzzles where id = $1`, [g.season_puzzle_id])).rows;
    expect(row.open_at.toISOString()).toBe('2027-01-11T03:30:00.000Z');
    // A new zone is written under its current name.
    const zone = byId<HTMLSelectElement>('setup-zone');
    zone.value = 'Asia/Kathmandu';
    zone.dispatchEvent(new Event('change', { bubbles: true }));
    byId<HTMLFormElement>('setup-form').requestSubmit();
    await until(() => byId('setup-status')?.textContent === TEXT.saved, 'saved with a new zone');
    expect(await stored()).toBe('Asia/Kathmandu');
    // The player's puzzle page.
    mount(b);
    location.hash = `#/g/${g.group_id}/season/${g.season_id}/p/1`;
    await until(() => text().includes('This puzzle opens on') || text().includes('Open until'), 'the puzzle page');
    expect(text()).toContain('(Asia/Kathmandu)');
  });
});
