// @vitest-environment jsdom
/**
 * The top-tier recheck of milestones 4 to 6 (review-m4-m6-toprecheck.md): RTR-1 and RTR-2. Another tab's sign-in
 * reaches this tab as a change of the stored session and as the library's event, in either order. The fake link keeps
 * the two apart (`storeOnly`, `tellOnly`) and sends each call with the token src/lib/session-tokens.ts would choose for
 * the person the call names (D-81), so these tests check that the page names the right person in every call: the
 * load, the visit, My data, the admin's screen, remove, "Download my data" and "Delete my data in this app". The token
 * choice itself, with the real client and a real Postgres, is tested in test/patterns-api.test.ts.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ADMINS_ONLY, DATA_FILE } from '../src/ui/account-screens';
import { mountApp, type App } from '../src/ui/app';
import { ANN, BOB, fakeAccount } from './m4-account';

const html = readFileSync('index.html', 'utf8');
const body = () => html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
let app: App;
let acc: ReturnType<typeof fakeAccount>;

const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const $$ = <T extends Element = HTMLElement>(sel: string) => [...document.querySelectorAll(sel)] as T[];
const byName = (name: string) => [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === name) as HTMLButtonElement;
/** The list's forms, sorted (the list itself is ordered by drift). */
const entries = () => $$('.tried-list li').map((li) => li.dataset.form).sort();
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
const later = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
};
const calls = (method: string) => acc.calls.filter((c) => c.startsWith(`${method} `)).map((c) => c.replace(ANN.id, 'ann').replace(BOB.id, 'bob'));

let listeners: EventListenerOrEventListenerObject[] = [];
const addListener = window.addEventListener.bind(window);
const dropListener = window.removeEventListener.bind(window);

/** Ann (an admin) has AAB and ABB and a visit; Bob has AAB and B and a visit. Ann's tab is open and signed in. */
async function annsTab(route = '#/') {
  acc.admins.add(ANN.id);
  const at = (d: string) => new Date(`2026-12-${d}T00:00:00Z`).toISOString();
  acc.db.set(ANN.id, { patterns: new Map([['AAB', at('01')], ['ABB', at('02')]]), visit: { first_seen: at('01'), last_seen: at('02') } });
  acc.db.set(BOB.id, { patterns: new Map([['AAB', at('03')], ['B', at('04')]]), visit: { first_seen: at('03'), last_seen: at('04') } });
  acc.startAs(ANN);
  document.body.innerHTML = body();
  app = mountApp(document.getElementById('app')!, { yieldToPaint: () => Promise.resolve(), account: acc.link });
  await settle();
  await app.route(route);
  await settle();
  acc.calls.length = 0;
}
/** The files "Download my data" saves, as their text. */
const files = () => {
  const created: Blob[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  URL.createObjectURL = vi.fn((b: Blob) => (created.push(b), 'blob:x'));
  URL.revokeObjectURL = vi.fn();
  return {
    texts: () =>
      Promise.all(
        created.map(
          (b) =>
            new Promise<string>((done) => {
              const r = new FileReader();
              r.onload = () => done(String(r.result));
              r.readAsText(b);
            }),
        ),
      ),
  };
};
const patternsIn = (text: string) => (JSON.parse(text) as { patterns: { pattern: string }[] }).patterns.map((p) => p.pattern);

beforeEach(() => {
  vi.spyOn(window, 'addEventListener').mockImplementation(((type: string, fn: EventListenerOrEventListenerObject, o?: AddEventListenerOptions) => {
    if (type === 'storage') listeners.push(fn);
    addListener(type, fn, o);
  }) as never);
  window.scrollTo = () => undefined;
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/');
  acc = fakeAccount();
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const fn of listeners) dropListener('storage', fn);
  listeners = [];
});

describe('RTR-1 the tab that did not act asks for the person it was told about', () => {
  it("the named case, T-B (the event first): Ann's tab hears Bob while its storage still holds Ann's session: the visit and the list are Bob's", async () => {
    await annsTab();
    expect(entries()).toEqual(['AAB', 'ABB']);
    acc.tellOnly(BOB);
    await settle();
    await later();
    expect(calls('touchVisit')).toEqual(['touchVisit bob']);
    expect(calls('load')).toEqual(['load bob']);
    expect(entries()).toEqual(['AAB', 'B']);
    expect($('.goal-count').textContent).toMatch(/^\d of 6 solved/);
  });

  it('the other order: the storage first, then the event: the same, Bob\'s list', async () => {
    await annsTab();
    acc.storeOnly(BOB);
    await settle();
    // Nothing is asked until the event comes; the page still shows Ann's.
    expect(acc.calls).toEqual([]);
    acc.tellOnly(BOB);
    await settle();
    await later();
    expect(calls('load')).toEqual(['load bob']);
    expect(entries()).toEqual(['AAB', 'B']);
  });

  it('another form, T-A: a signed-out tab hears Ann while its storage is still empty: her list loads, not "could not be loaded"', async () => {
    acc.db.set(ANN.id, { patterns: new Map([['AAB', '2026-12-01T00:00:00Z']]), visit: null });
    document.body.innerHTML = body();
    app = mountApp(document.getElementById('app')!, { yieldToPaint: () => Promise.resolve(), account: acc.link });
    await settle();
    acc.tellOnly(ANN);
    await settle();
    await later();
    expect(calls('touchVisit')).toEqual(['touchVisit ann']);
    expect(calls('load')).toEqual(['load ann']);
    expect(entries()).toEqual(['AAB']);
    expect($('.account-note').textContent).toBe('');
  });

  it("T-D, My data shown: the event first: Bob's count and dates, read as Bob; the storage first, a later drawing for Ann still reads Ann's", async () => {
    await annsTab('#/data');
    expect($('.data-summary').textContent).toMatch(/^You have 2 patterns saved\. First used signed in: 2026-12-01/);
    acc.tellOnly(BOB);
    await settle();
    await later();
    expect($('.data').textContent).toContain('Signed in as bob@example.com');
    expect($('.data-summary').textContent).toMatch(/^You have 2 patterns saved\. First used signed in: 2026-12-03/);
    expect(calls('myData')).toEqual(['myData bob']);
  });

  it("T-E, the admin's screen shown: the event first: Bob's check goes as Bob and he gets \"This page is for HintWise admins\"; the nearest case: Ann's own drawing with Bob in storage is still Ann's list", async () => {
    await annsTab('#/admin');
    expect($('.admin-table')).not.toBeNull();
    acc.storeOnly(BOB);
    await app.route('#/');
    await app.route('#/admin');
    await settle();
    expect(calls('isAdmin')).toEqual(['isAdmin ann']);
    expect($('.admin-table').textContent).toContain('bob@example.com');
    acc.tellOnly(BOB);
    await settle();
    await later();
    expect(calls('isAdmin')).toEqual(['isAdmin ann', 'isAdmin bob']);
    expect($('.admin-line').textContent).toBe(ADMINS_ONLY);
    expect($('.admin-table')).toBeNull();
  });
});

describe('RTR-2 remove, "Download my data" and "Delete my data in this app" act for the page\'s person', () => {
  it("the named case, T-C (the storage first): Bob's session lands in Ann's tab unheard: Remove AAB removes Ann's, and Bob's AAB stays", async () => {
    await annsTab();
    acc.storeOnly(BOB);
    byName('Remove AAB').click();
    await settle();
    expect(calls('remove')).toEqual(['remove ann']);
    expect(acc.saved(ANN)).toEqual(['ABB']);
    expect(acc.saved(BOB)).toEqual(['AAB', 'B']);
    expect(entries()).toEqual(['ABB']);
  });

  it("the event first: the page is Bob's, Remove B removes Bob's", async () => {
    await annsTab();
    acc.tellOnly(BOB);
    await settle();
    await later();
    byName('Remove B').click();
    await settle();
    expect(calls('remove')).toEqual(['remove bob']);
    expect(acc.saved(BOB)).toEqual(['AAB']);
    expect(acc.saved(ANN)).toEqual(['AAB', 'ABB']);
  });

  it("Download my data, both orders: with Bob in storage only, Ann's file; once the page hears Bob, Bob's file", async () => {
    const saved = files();
    await annsTab('#/data');
    acc.storeOnly(BOB);
    byName('Download my data').click();
    await settle();
    await later();
    expect($('.data-status').textContent).toBe(`Saved ${DATA_FILE}.`);
    acc.tellOnly(BOB);
    await settle();
    await later();
    byName('Download my data').click();
    await settle();
    await later();
    const [ann, bob] = await saved.texts();
    expect(patternsIn(ann)).toEqual(['AAB', 'ABB']);
    expect(patternsIn(bob)).toEqual(['AAB', 'B']);
  });

  it("Delete my data in this app, the storage first: Ann's are deleted, Bob's stay", async () => {
    await annsTab('#/data');
    acc.storeOnly(BOB);
    byName('Delete my data in this app').click();
    byName('Yes, delete').click();
    await settle();
    await later();
    expect(calls('deleteMyData')).toEqual(['deleteMyData ann']);
    expect(acc.saved(ANN)).toEqual([]);
    expect(acc.saved(BOB)).toEqual(['AAB', 'B']);
    expect($('.data-status').textContent).toBe('Deleted 2 patterns. Your list is empty.');
  });

  it("Delete my data in this app, the event first: Bob's are deleted, Ann's stay", async () => {
    await annsTab('#/data');
    acc.tellOnly(BOB);
    await settle();
    await later();
    byName('Delete my data in this app').click();
    byName('Yes, delete').click();
    await settle();
    await later();
    expect(calls('deleteMyData')).toEqual(['deleteMyData bob']);
    expect(acc.saved(BOB)).toEqual([]);
    expect(acc.saved(ANN)).toEqual(['AAB', 'ABB']);
  });

  it('another form: no token is the person\'s (storage Bob\'s, Ann\'s event session gone): remove, Download and delete are refused unsent and say so; nothing of anyone is touched', async () => {
    const saved = files();
    await annsTab('#/data');
    acc.storeOnly(BOB);
    acc.dropCarried();
    byName('Download my data').click();
    await settle();
    await later();
    expect($('.data-summary').textContent).toBe('Your data could not be loaded. Try again');
    byName('Delete my data in this app').click();
    byName('Yes, delete').click();
    await settle();
    await later();
    expect(acc.saved(ANN)).toEqual(['AAB', 'ABB']);
    expect(acc.saved(BOB)).toEqual(['AAB', 'B']);
    await app.route('#/');
    byName('Remove AAB').click();
    await settle();
    expect(acc.saved(ANN)).toEqual(['AAB', 'ABB']);
    expect(acc.saved(BOB)).toEqual(['AAB', 'B']);
    expect(entries()).toEqual(['AAB', 'ABB']);
    expect(await saved.texts()).toEqual([]);
    expect(acc.calls.every((c) => c.endsWith(' anon'))).toBe(true);
  });
});
