// @vitest-environment jsdom
/**
 * Milestone 2, review round 2 (build/review-m2-r2.md), carried to milestone 3: the Reviewer's probes Q1 to Q3, kept
 * as tests, and the cases around them.
 * Q1 (R2.2-1): the tab that follows a bet shows the answer the betting tab got, with the player's own bet in it
 *     (AC-27), instead of a puzzle_tally sent before the server counted it. (Q1 delivers A's answer to B, as a
 *     browser does once A writes it; the probe as written stopped before that write reached B.)
 * Q2 (R2.2-2 (a)): the write order at load (the mark, then the day record).
 * Q3 (R2.1-4, another form): the tab that began a day still to come is still open when the clock is corrected.
 */
import { describe, expect, it } from 'vitest';
import { COUNTED_KEY, readSaid, SAID_KEY, writeSaid, type Crowd, type Tally } from '../src/lib/crowd';
import { DAY_KEY, freshDay, writeDay, type KV } from '../src/lib/day-store';
import { mountApp } from '../src/ui/app';
import type { Schedule } from '../src/ui/run';

const noClock: Schedule = () => () => undefined;
const now = () => Date.parse('2026-12-26T12:00:00Z');
const flush = () => new Promise((r) => setTimeout(r, 0));

function tabs() {
  document.body.innerHTML = '<div id="tab-a"><main id="main"></main></div><div id="tab-b"><main id="main"></main></div>';
  const roots = { a: document.getElementById('tab-a')!, b: document.getElementById('tab-b')! };
  const press = (k: 'a' | 'b', name: string) => [...roots[k].querySelectorAll('button')].find((x) => x.textContent === name)!.click();
  const text = (k: 'a' | 'b', sel: string) => roots[k].querySelector(sel)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
  return { roots, press, text };
}

/** As in test/m2-r1.test.ts: B sees A's writes one by one, in order, each with its storage event. */
function lagging() {
  const real = new Map<string, string>();
  const queue: [string, string][] = [];
  const viewB = new Map<string, string>();
  const a: KV = { get: (k) => real.get(k) ?? null, set: (k, v) => (real.set(k, v), queue.push([k, v])) };
  const b: KV = { get: (k) => viewB.get(k) ?? null, set: (k, v) => (real.set(k, v), viewB.set(k, v)) };
  const deliver = () => {
    while (queue.length) {
      const [k, v] = queue.shift()!;
      viewB.set(k, v);
      window.dispatchEvent(new StorageEvent('storage', { key: k }));
    }
  };
  const openB = () => queue.splice(0).forEach(([k, v]) => viewB.set(k, v));
  return { a, b, deliver, openB };
}

/** A server whose record_bet is counted only when `commit()` is called (a write that takes longer than a read). */
function slowWriteServer(seed: Tally) {
  let t = { ...seed };
  const pending: (() => void)[] = [];
  const crowd: Crowd = {
    record: (_id, side) =>
      new Promise((res) => pending.push(() => ((t = { ...t, [side]: t[side] + 1 }), res({ ...t })))),
    tally: async () => ({ ...t }),
  };
  return { crowd, commit: () => pending.splice(0).forEach((f) => f()) };
}

describe('Q1 (R2.2-1) AC-27 in the tab that follows: the player\'s own bet included', () => {
  it('A bets on puzzle 1 (80/49 before); B follows and asks puzzle_tally before record_bet is counted', async () => {
    const srv = slowWriteServer({ stops: 80, forever: 49 });
    const s = lagging();
    const t = tabs();
    const o = { now, clock: noClock, crowd: srv.crowd, reducedMotion: () => true };
    const appA = mountApp(t.roots.a, { ...o, store: s.a });
    s.openB();
    const appB = mountApp(t.roots.b, { ...o, store: s.b });
    t.press('a', 'It stops');
    t.press('a', 'Just run it');
    s.deliver();
    await flush();
    srv.commit();
    await flush();
    s.deliver(); // A's answer reaches B
    expect(t.text('a', '.crowd')).toBe('62% of 130 bets said it stops.');
    expect(t.text('b', '.crowd')).toBe('62% of 130 bets said it stops.');
    appA.stop();
    appB.stop();
  });
});

describe('Q2 (R2.2-2) the write order at load', () => {
  it('a bet left open and settled at load: the counted mark is written before the day record', async () => {
    const map = new Map<string, string>();
    const writes: string[] = [];
    const store: KV = { get: (k) => map.get(k) ?? null, set: (k, v) => (writes.push(k), void map.set(k, v)) };
    const crowd: Crowd = { record: async () => ({ stops: 1, forever: 0 }), tally: async () => ({ stops: 1, forever: 0 }) };
    document.body.innerHTML = '<div id="app"><main id="main"></main></div>';
    const press = (name: string) => [...document.querySelectorAll('button')].find((x) => x.textContent === name)!.click();
    const app1 = mountApp(document.getElementById('app')!, { now, clock: noClock, store, crowd, reducedMotion: () => true });
    press('It stops'); // open at the bonus step
    app1.stop();
    writes.length = 0;
    document.body.innerHTML = '<div id="app"><main id="main"></main></div>';
    const app2 = mountApp(document.getElementById('app')!, { now, clock: noClock, store, crowd, reducedMotion: () => true });
    await flush();
    // The mark and the call marked as out (R3.1-3), then the day record; the answer to record_bet comes after (R2.2-1).
    expect(writes).toEqual([COUNTED_KEY, SAID_KEY, DAY_KEY, SAID_KEY]);
    app2.stop();
  });
});

describe('Q3 (R2.1-4, other form) the tab that began the day still to come is still open', () => {
  it('X begins day 5 with the clock ahead; the clock is corrected to day 4; Y bets two of day 4; X bets once; Y reloads', () => {
    const map = new Map<string, string>();
    const store: KV = { get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v) };
    let t = Date.parse('2026-12-30T00:30:00Z'); // day 5, the device clock 1 h ahead
    const clock = () => t;
    const tb = tabs();
    const o = { now: clock, clock: noClock, store, reducedMotion: () => true };
    const appX = mountApp(tb.roots.a, o);
    tb.press('a', 'It stops');
    tb.press('a', 'Just run it');
    tb.press('a', 'Next program');
    expect(JSON.parse(map.get(DAY_KEY)!).day).toBe(5);
    t = Date.parse('2026-12-29T23:35:00Z'); // corrected: day 4
    const appY = mountApp(tb.roots.b, o);
    for (let k = 0; k < 2; k++) {
      tb.press('b', 'It never stops');
      tb.press('b', 'Just run it');
      tb.press('b', 'Next program');
    }
    expect(JSON.parse(map.get(DAY_KEY)!)).toMatchObject({ day: 4, at: 2 });
    window.dispatchEvent(new StorageEvent('storage', { key: DAY_KEY }));
    // X, still open on day 5, bets its program 2.
    tb.press('a', 'It stops');
    window.dispatchEvent(new StorageEvent('storage', { key: DAY_KEY }));
    const after = JSON.parse(map.get(DAY_KEY)!);
    appY.stop();
    document.getElementById('tab-b')!.innerHTML = '<main id="main"></main>';
    const appY2 = mountApp(tb.roots.b, o);
    const heading = tb.text('b', '#program-heading');
    appX.stop();
    appY2.stop();
    // At 254e874: stored day 5, and Y after its reload on "Program 1 of 5" with its two bets gone.
    expect({ day: after.day, heading }).toEqual({ day: 4, heading: 'Program 3 of 5' });
  });
});

describe('R2.2-1: the line in a tab that follows another tab\'s bet', () => {
  /** Two tabs on one synchronous store; the test dispatches the storage events. */
  function shared(crowd: Crowd, crowdTimer: Schedule = noClock) {
    const map = new Map<string, string>();
    const store: KV = { get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v) };
    const t = tabs();
    const o = { now, clock: noClock, store, crowd, crowdTimer, reducedMotion: () => true };
    const apps = [mountApp(t.roots.a, o), mountApp(t.roots.b, o)];
    const event = (key: string) => window.dispatchEvent(new StorageEvent('storage', { key }));
    return { t, store, event, stop: () => apps.forEach((x) => x.stop()) };
  }
  function calls() {
    const list: string[] = [];
    let record: () => Promise<Tally> = async () => ({ stops: 80, forever: 50 });
    const crowd: Crowd = {
      record: (id) => (list.push(`record_bet ${id}`), record()),
      tally: async (id) => (list.push(`puzzle_tally ${id}`), { stops: 80, forever: 49 }),
    };
    return { list, crowd, set: (f: () => Promise<Tally>) => (record = f) };
  }

  it('no answer from the betting tab within 5 s (it was closed, say): this tab asks puzzle_tally itself', async () => {
    const c = calls();
    c.set(() => new Promise<Tally>(() => undefined));
    const jobs: { fn: () => void; ms: number }[] = [];
    const timer: Schedule = (fn, ms) => (jobs.push({ fn, ms }), () => undefined);
    const s = shared(c.crowd, timer);
    s.t.press('a', 'It stops');
    s.t.press('a', 'Just run it');
    s.event(DAY_KEY);
    expect(s.t.text('b', '.crowd')).toBe('Counting the other bets...');
    // A's call limit, and B's wait: both 5 s.
    expect(jobs.map((j) => j.ms)).toEqual([5000, 5000]);
    jobs[1].fn();
    await flush();
    expect(c.list).toEqual(['record_bet 1', 'puzzle_tally 1']);
    expect(s.t.text('b', '.crowd')).toBe('62% of 129 bets said it stops.');
    s.stop();
  });

  it('the betting tab\'s call failed: this tab asks puzzle_tally', async () => {
    const c = calls();
    c.set(() => Promise.reject(new Error('down')));
    const s = shared(c.crowd);
    s.t.press('a', 'It stops');
    s.t.press('a', 'Just run it');
    s.event(DAY_KEY);
    await flush();
    s.event(SAID_KEY);
    await flush();
    expect(c.list).toEqual(['record_bet 1', 'puzzle_tally 1']);
    expect(s.t.text('a', '.crowd')).toBe('The crowd count could not be reached.');
    expect(s.t.text('b', '.crowd')).toBe('62% of 129 bets said it stops.');
    s.stop();
  });

  it('an answer already stored for the program: that call was counted, so this tab asks puzzle_tally at once (R3.1-3); another program\'s answer does not end a wait', async () => {
    const c = calls();
    const s = shared(c.crowd);
    s.t.press('a', 'It stops');
    s.t.press('a', 'Just run it');
    await flush(); // A's answer is written before B draws
    s.event(DAY_KEY);
    await flush();
    expect(c.list).toEqual(['record_bet 1', 'puzzle_tally 1']);
    expect(s.t.text('b', '.crowd')).toBe('62% of 129 bets said it stops.');
    // Program 2: A's call is out (pending); another program's answer leaves B waiting.
    s.t.press('a', 'Next program');
    s.event(DAY_KEY);
    c.set(() => new Promise<Tally>(() => undefined));
    s.t.press('a', 'It stops');
    s.t.press('a', 'Just run it');
    s.event(DAY_KEY);
    writeSaid(s.store, 99, { at: now(), stops: 1, forever: 1 }, 1);
    s.event(SAID_KEY);
    await flush();
    expect(s.t.text('b', '.crowd')).toBe('Counting the other bets...');
    expect(c.list).toEqual(['record_bet 1', 'puzzle_tally 1', 'record_bet 4']);
    s.stop();
  });

  it('nearest case: a program counted before the page opened is read with puzzle_tally at once (a later view)', async () => {
    const c = calls();
    const map = new Map<string, string>([[COUNTED_KEY, '[1]']]);
    const store: KV = { get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v) };
    map.set(DAY_KEY, JSON.stringify({ v: 1, owner: 'guest', day: 1, ids: [1, 4, 7, 10, 13], bets: [{ id: 1, side: 'stops', stake: 10, correct: true, bonus: null, bonusCorrect: null, chipsDelta: 10, at: '' }], at: 0 }));
    document.body.innerHTML = '<div id="app"><main id="main"></main></div>';
    const app = mountApp(document.getElementById('app')!, { now, clock: noClock, store, crowd: c.crowd, reducedMotion: () => true });
    await flush();
    expect(c.list).toEqual(['puzzle_tally 1']);
    app.stop();
  });

  it('readSaid and writeSaid: by program, newest last, the newest 20 kept, and anything unreadable dropped', () => {
    const map = new Map<string, string>();
    const store: KV = { get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v) };
    expect(readSaid(store)).toEqual(new Map());
    writeSaid(store, 3, { at: 1, pending: true }, 7);
    writeSaid(store, 4, { at: 2, stops: 2, forever: 1 }, 8);
    expect([...readSaid(store)]).toEqual([
      [3, { at: 1, pending: true }],
      [4, { at: 2, stops: 2, forever: 1 }],
    ]);
    writeSaid(store, 3, { at: 3, failed: true }, 9);
    expect([...readSaid(store)]).toEqual([
      [4, { at: 2, stops: 2, forever: 1 }],
      [3, { at: 3, failed: true }],
    ]);
    expect(JSON.parse(map.get(SAID_KEY)!).n).toBe(9);
    for (let id = 100; id < 125; id++) writeSaid(store, id, { at: id, pending: true }, id);
    expect([...readSaid(store).keys()]).toEqual(Array.from({ length: 20 }, (_, k) => 105 + k));
    for (const bad of ['{x', 'null', '{"list":1}', '{"n":1}']) {
      map.set(SAID_KEY, bad);
      expect(readSaid(store), bad).toEqual(new Map());
    }
    map.set(SAID_KEY, JSON.stringify({ n: 1, list: [[1, { at: 1, stops: -1, forever: 0 }], ['2', { at: 1, pending: true }], [3, { pending: true }], [4], 5, [6, { at: 1, failed: true }], [6, { at: 2, pending: true }]] }));
    expect([...readSaid(store)]).toEqual([[6, { at: 2, pending: true }]]);
  });
});

describe('R2.2-2 (c): a page clock far from the real date', () => {
  it('June 2027: bets are written and survive a reload (the page passes its own clock to writeDay)', () => {
    const map = new Map<string, string>();
    const store: KV = { get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v) };
    const june = () => Date.parse('2027-06-15T12:00:00Z');
    document.body.innerHTML = '<div id="app"><main id="main"></main></div>';
    const press = (name: string) => [...document.querySelectorAll('button')].find((x) => x.textContent === name)!.click();
    const app1 = mountApp(document.getElementById('app')!, { now: june, clock: noClock, store, reducedMotion: () => true });
    press('It stops');
    press('Just run it');
    press('Next program');
    app1.stop();
    document.body.innerHTML = '<div id="app"><main id="main"></main></div>';
    const app2 = mountApp(document.getElementById('app')!, { now: june, clock: noClock, store, reducedMotion: () => true });
    expect(JSON.parse(map.get(DAY_KEY)!)).toMatchObject({ day: 172, at: 1 });
    expect(document.querySelector('#program-heading')!.textContent).toBe('Program 2 of 5');
    app2.stop();
  });
});

describe('R2.1-4: the tab of a day still to come writes nothing', () => {
  it('writeDay never writes a record of a day that has not begun by the clock; a day that has begun is written', () => {
    const map = new Map<string, string>();
    const store: KV = { get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v) };
    const day4 = Date.parse('2026-12-29T12:00:00Z');
    expect(writeDay(store, freshDay(5, [1, 2, 3, 4, 5]), day4)).toBe(false);
    expect(map.size).toBe(0);
    expect(writeDay(store, freshDay(4, [1, 2, 3, 4, 5]), day4)).toBe(true);
  });
});
