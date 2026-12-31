// @vitest-environment jsdom
/**
 * AC-36 live (D-194): the deploy adds `/hw-events.js` after the app's module script, so a level opened as the first
 * page of a visit asks for its `level_start` before `window.hintwise.track` exists. The event waits for the tracker
 * and is marked as sent only when a tracker takes it; a page that never gets a tracker marks nothing and keeps a
 * bounded queue.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LEVELS, solutionOf } from '../src/levels';
import { pageEvents, WAIT_LIMIT, type EventName } from '../src/lib/analytics';
import { personKey, STORAGE_KEY } from '../src/lib/store';
import { FakeServer } from './helpers/account';
import { clickWord, control, FakeStorage, go, mount, type Page } from './helpers/page';

type HW = { hintwise?: unknown };
const W3 = LEVELS[2]; // w1-03
let page: Page | null = null;
let trackFn: ReturnType<typeof vi.fn>;

/** The document as it is while the app's module script runs: parsed, not yet loaded. */
function loading(state: DocumentReadyState = 'interactive'): void {
  Object.defineProperty(document, 'readyState', { configurable: true, get: () => state });
}
const trackerArrives = () => {
  (window as unknown as HW).hintwise = { track: trackFn };
};
const tracked = (s: FakeStorage): string[] => (s.progress()?.tracked ?? []) as string[];

beforeEach(() => {
  window.scrollTo = () => undefined; // jsdom has none; m7's route change scrolls to the top
  trackFn = vi.fn();
  delete (window as unknown as HW).hintwise;
});
afterEach(() => {
  page?.app.destroy();
  page = null;
  delete (document as unknown as { readyState?: unknown }).readyState; // the jsdom getter again
  delete (window as unknown as HW).hintwise;
});

describe('AC-36 live: a level as the first page, the tracker added after the app', () => {
  it('sends level_start when the tracker appears at DOMContentLoaded, marks it only then, and only once', () => {
    loading();
    const storage = new FakeStorage();
    page = mount(`#/level/${W3.id}`, storage);
    expect(document.querySelector('h1')?.textContent).toBe(W3.title);
    expect(tracked(storage)).toEqual([]); // not marked: nothing took it
    trackerArrives(); // the deploy's deferred tag runs after the app's module script
    document.dispatchEvent(new Event('DOMContentLoaded'));
    expect(trackFn.mock.calls).toEqual([['level_start', { level: W3.id }]]);
    expect(tracked(storage)).toEqual([`level_start:${W3.id}`]);
    // the next page load of this browser, the tracker there from the start: not sent again
    page.app.destroy();
    page = mount(`#/level/${W3.id}`, storage);
    window.dispatchEvent(new Event('load'));
    expect(trackFn).toHaveBeenCalledTimes(1);
  });

  it('sends it when an async tracker appears only at the window load', () => {
    loading();
    const storage = new FakeStorage();
    page = mount(`#/level/${W3.id}`, storage);
    document.dispatchEvent(new Event('DOMContentLoaded')); // no tracker yet: still waiting
    expect(trackFn).not.toHaveBeenCalled();
    trackerArrives();
    window.dispatchEvent(new Event('load'));
    expect(trackFn.mock.calls).toEqual([['level_start', { level: W3.id }]]);
    expect(tracked(storage)).toEqual([`level_start:${W3.id}`]);
  });

  it('does not send an event another tab sent while this one waited', () => {
    loading();
    const storage = new FakeStorage();
    page = mount(`#/level/${W3.id}`, storage);
    // another tab, with its tracker, sends the same event meanwhile
    const p = storage.progress() ?? { v: 1, levels: {}, tracked: [] };
    storage.map.set('line-break:progress', JSON.stringify({ ...p, tracked: [`level_start:${W3.id}`] }));
    trackerArrives();
    document.dispatchEvent(new Event('DOMContentLoaded'));
    expect(trackFn).not.toHaveBeenCalled();
  });

  it('with no tracker ever: nothing thrown, nothing marked, nothing kept after the load, nothing queued later', () => {
    loading();
    const storage = new FakeStorage();
    page = mount(`#/level/${W3.id}`, storage);
    solutionOf(W3).optimum.answer.forEach((k) => clickWord(k - 1));
    control('Set it').click(); // level_solved asked for too
    expect(document.querySelector('.reveal h2')?.textContent).toBe('★ Optimal');
    expect(page.ctx.progress().levels[W3.id]?.best?.total).toBe(solutionOf(W3).optimum.total);
    document.dispatchEvent(new Event('DOMContentLoaded'));
    loading('complete');
    window.dispatchEvent(new Event('load'));
    expect(tracked(storage)).toEqual([]);
    // the page has loaded with no tracker: a later event is neither sent nor marked
    control('Try again').click();
    control('Set it').click();
    expect(tracked(storage)).toEqual([]);
    expect(trackFn).not.toHaveBeenCalled();
  });
});

describe('RH.1: one queue a page', () => {
  it('with the tracker late, at most WAIT_LIMIT events wait, whatever asked for them', () => {
    loading();
    const storage = new FakeStorage();
    page = mount(`#/level/${LEVELS[0].id}`, storage);
    for (const level of LEVELS.slice(1)) {
      history.replaceState(null, '', `#/level/${level.id}`);
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    }
    const last = LEVELS[LEVELS.length - 1];
    solutionOf(last).optimum.answer.forEach((k) => clickWord(k - 1));
    control('Set it').click(); // one event more than the limit, when there are WAIT_LIMIT levels
    expect(LEVELS.length + 1).toBeGreaterThan(WAIT_LIMIT);
    trackerArrives();
    document.dispatchEvent(new Event('DOMContentLoaded'));
    expect(trackFn).toHaveBeenCalledTimes(WAIT_LIMIT);
  });
});

/**
 * D-195 (m7's merge of D-194): the copy an event is marked in is the store of the person shown when it was asked for
 * (`cloud.store()` then). If the person shown changed while it waited for the tracker, it is sent for nobody and marked
 * in no copy: not the copy of the person who left (removed, never written back), not the next person's.
 */
describe('D-195: an event that waited is sent only for the person shown when it was asked for', () => {
  const A = { id: '00000000-0000-4000-8000-0000000000aa', email: 'ann@example.com' };
  const B = { id: '00000000-0000-4000-8000-0000000000bb', email: 'bob@example.com' };
  const START = `level_start:${W3.id}`;
  const trackedIn = (s: FakeStorage, key: string): string[] | null => {
    const raw = s.map.get(key);
    return raw === undefined ? null : ((JSON.parse(raw) as { tracked?: string[] }).tracked ?? []);
  };
  /** A page still loading, showing `who` (null: nobody), whose level asked for `level_start` before the tracker. */
  function waitingFor(who: typeof A | null): FakeStorage {
    loading();
    const storage = new FakeStorage();
    page = mount('#/', storage);
    if (who) page.ctx.cloud.setPerson(who);
    go(`#/level/${W3.id}`);
    expect(document.querySelector('h1')?.textContent).toBe(W3.title);
    expect(page.ctx.cloud.person()?.id ?? null).toBe(who?.id ?? null);
    return storage;
  }
  const tagRuns = () => {
    trackerArrives();
    document.dispatchEvent(new Event('DOMContentLoaded'));
  };

  it('the normal case: marked in the copy of the person shown when it was asked for, and sent once', () => {
    const storage = waitingFor(A);
    expect(trackedIn(storage, personKey(A.id))).toEqual([]);
    tagRuns();
    expect(trackFn.mock.calls).toEqual([['level_start', { level: W3.id }]]);
    expect(trackedIn(storage, personKey(A.id))).toEqual([START]);
    expect(trackedIn(storage, STORAGE_KEY) ?? []).toEqual([]);
  });

  it('the normal case signed out: marked in the signed-out copy, and sent once', () => {
    const storage = waitingFor(null);
    tagRuns();
    expect(trackFn.mock.calls).toEqual([['level_start', { level: W3.id }]]);
    expect(trackedIn(storage, STORAGE_KEY)).toEqual([START]);
  });

  it('a sign-out while it waited: nothing sent, nothing marked, and the copy of the person who left is not written back', () => {
    const storage = waitingFor(A);
    page!.ctx.cloud.setPerson(null);
    expect(storage.map.has(personKey(A.id))).toBe(false);
    tagRuns();
    expect(trackFn).not.toHaveBeenCalled();
    expect(storage.map.has(personKey(A.id))).toBe(false);
    expect(trackedIn(storage, STORAGE_KEY) ?? []).toEqual([]);
  });

  it('a sign-in while it waited: nothing sent, nothing marked in the signed-in copy or the signed-out one', () => {
    const storage = waitingFor(null);
    page!.ctx.cloud.setPerson(A);
    tagRuns();
    expect(trackFn).not.toHaveBeenCalled();
    expect(trackedIn(storage, personKey(A.id))).toEqual([]);
    expect(trackedIn(storage, STORAGE_KEY) ?? []).toEqual([]);
  });

  it('another person while it waited: nothing sent, nothing marked for either', () => {
    const storage = waitingFor(A);
    page!.ctx.cloud.setPerson(B);
    tagRuns();
    expect(trackFn).not.toHaveBeenCalled();
    expect(storage.map.has(personKey(A.id))).toBe(false);
    expect(trackedIn(storage, personKey(B.id))).toEqual([]);
  });

  it('signed out, a sign-in and a sign-out while it waited: the signed-out copy is shown again, and still nothing is sent or marked', () => {
    // The signed-out copy is one store for the page's life, so "the same store as when asked" alone would let this through.
    const storage = waitingFor(null);
    const before = page!.ctx.cloud.store();
    page!.ctx.cloud.setPerson(A);
    page!.ctx.cloud.setPerson(null);
    expect(page!.ctx.cloud.store()).toBe(before);
    tagRuns();
    expect(trackFn).not.toHaveBeenCalled();
    expect(trackedIn(storage, STORAGE_KEY) ?? []).toEqual([]);
    expect(storage.map.has(personKey(A.id))).toBe(false);
  });

  it('a sign-out and the same person signing in again while it waited: nothing sent, nothing marked', () => {
    const storage = waitingFor(A);
    page!.ctx.cloud.setPerson(null);
    page!.ctx.cloud.setPerson(A);
    tagRuns();
    expect(trackFn).not.toHaveBeenCalled();
    expect(trackedIn(storage, personKey(A.id))).toEqual([]);
    expect(trackedIn(storage, STORAGE_KEY) ?? []).toEqual([]);
  });

  it('a repeated sign-in event for the person shown is no change: the event is still sent and marked for them', () => {
    const storage = waitingFor(A);
    expect(page!.ctx.cloud.setPerson({ ...A })).toBe(false);
    tagRuns();
    expect(trackFn.mock.calls).toEqual([['level_start', { level: W3.id }]]);
    expect(trackedIn(storage, personKey(A.id))).toEqual([START]);
  });

  it('a signed-in first page: the account sync while it waits is no change of person, so it is sent and marked for them', async () => {
    // R7.M2-1: the Cloud emits 'status' (and 'progress') between the ask and the claim; only 'person' is a change.
    loading();
    const server = new FakeServer();
    let who: string | null = null;
    const storage = new FakeStorage();
    page = mount(`#/level/${W3.id}`, storage, undefined, undefined, { account: server.as(() => who) });
    who = A.id;
    const seen: string[] = [];
    page.ctx.cloud.on((e) => seen.push(e));
    page.ctx.cloud.setPerson(A); // the level is drawn for A and asks for level_start; then the sync starts
    expect(document.querySelector('h1')?.textContent).toBe(W3.title);
    await vi.waitFor(() => expect(server.calls).toContain('load'));
    await vi.waitFor(() => expect(page!.ctx.cloud.status()).toBe('idle'));
    expect(seen.filter((e) => e === 'person')).toEqual(['person']);
    expect(seen).toContain('status'); // the sync spoke while the event waited
    expect(trackFn).not.toHaveBeenCalled();
    tagRuns();
    expect(trackFn.mock.calls).toEqual([['level_start', { level: W3.id }]]);
    expect(trackedIn(storage, personKey(A.id))).toEqual([START]);
  });

  it('an event asked for after the change, with the tracker there, goes to the new person as before', () => {
    const storage = waitingFor(A);
    page!.ctx.cloud.setPerson(B); // the level is drawn again for B; its level_start is the same key as A's waiting one
    tagRuns();
    expect(trackFn).not.toHaveBeenCalled();
    go(`#/level/${LEVELS[3].id}`);
    expect(trackFn.mock.calls).toEqual([['level_start', { level: LEVELS[3].id }]]);
    expect(trackedIn(storage, personKey(B.id))).toEqual([`level_start:${LEVELS[3].id}`]);
  });
});

describe('pageEvents', () => {
  /** A window that is still loading, with listeners the test fires. */
  function fakeWindow() {
    const on: Record<string, (() => void)[]> = {};
    const add = (type: string, fn: () => void) => (on[type] ??= []).push(fn);
    const win = {
      document: { readyState: 'interactive' as DocumentReadyState, addEventListener: add },
      addEventListener: add,
      hintwise: undefined as unknown,
    };
    const fire = (type: string) => (on[type] ?? []).splice(0).forEach((fn) => fn());
    return { win, fire, events: pageEvents(win as unknown as Window), listeners: () => Object.values(on).flat().length };
  }
  const yes = () => true;
  const send = (e: ReturnType<typeof pageEvents>, key: string, name: EventName = 'level_start', claim = yes) => e.send(key, name, { level: key }, claim);

  it('keeps at most WAIT_LIMIT events, each key once, and listens once', () => {
    const { events, listeners } = fakeWindow();
    for (let i = 0; i < 5; i++) send(events, 'level_start:w1-03'); // a level opened again and again
    expect(events.waiting()).toBe(1);
    for (let i = 0; i < 100; i++) send(events, `level_start:${i % 40}`);
    expect(events.waiting()).toBe(WAIT_LIMIT);
    expect(listeners()).toBe(2);
  });

  it('drops what waited at the load with no tracker, and claims none of it', () => {
    const { win, events, fire } = fakeWindow();
    const claim = vi.fn(() => true);
    send(events, 'a', 'level_start', claim);
    fire('DOMContentLoaded');
    expect(events.waiting()).toBe(1);
    fire('load');
    expect(events.waiting()).toBe(0);
    win.document.readyState = 'complete';
    send(events, 'b', 'level_start', claim);
    expect(events.waiting()).toBe(0);
    win.hintwise = { track: trackFn }; // too late for a and b, which were never marked
    send(events, 'c', 'level_start', claim);
    expect(claim).toHaveBeenCalledTimes(1);
    expect(trackFn.mock.calls).toEqual([['level_start', { level: 'c' }]]);
  });

  it('sends what waited first, in order, when an event comes after the tracker but before DOMContentLoaded', () => {
    const { win, events } = fakeWindow();
    send(events, 'a');
    send(events, 'b', 'level_solved');
    win.hintwise = { track: trackFn };
    send(events, 'c', 'world_done');
    expect(trackFn.mock.calls.map((c) => c[0])).toEqual(['level_start', 'level_solved', 'world_done']);
    expect(events.waiting()).toBe(0);
  });

  it('sends nothing when the claim says no (already sent, or no longer this person), and never throws', () => {
    const { win, events, fire } = fakeWindow();
    send(events, 'a', 'level_start', () => false);
    win.hintwise = { track: trackFn };
    fire('DOMContentLoaded');
    send(events, 'b', 'level_start', () => false);
    expect(trackFn).not.toHaveBeenCalled();
    // a tracker or a claim that throws, and a hintwise whose getter throws
    win.hintwise = { track: () => { throw new Error('x'); } };
    expect(() => send(events, 'c')).not.toThrow();
    expect(() => send(events, 'd', 'level_start', () => { throw new Error('y'); })).not.toThrow();
    Object.defineProperty(win, 'hintwise', { get: () => { throw new Error('z'); } });
    expect(() => send(events, 'e')).not.toThrow();
    expect(events.waiting()).toBe(1); // e waits: no tracker could be read
  });

  it('a hintwise without a track function is no tracker', () => {
    const { win, events } = fakeWindow();
    win.hintwise = { track: 'no' };
    const claim = vi.fn(() => true);
    send(events, 'a', 'level_start', claim);
    expect(claim).not.toHaveBeenCalled();
    expect(events.waiting()).toBe(1);
  });
});
