// @vitest-environment jsdom
/**
 * Milestone 2, review round 1 (build/review-m2-r1.md) and the AC-28 failure of acceptance/m2.md:
 * - the two-tab double `record_bet`, in a model of how Chromium hands one tab's writes to another (in order, each
 *   with its storage event), and the order of the writes that keeps it from happening;
 * - R2.1-1: "New programs are ready" joins a day another tab has begun (the Reviewer's P1, kept);
 * - R2.1-3: a settled bet is counted when it is settled (P4, kept);
 * - R2.1-4: a stored record of a day still to come is written over (P3, kept);
 * - R2.1-5: what "New programs are ready" resets.
 */
import { describe, expect, it } from 'vitest';
import { COUNTED_KEY, readCounted, SAID_KEY, type Crowd, type Tally } from '../src/lib/crowd';
import { DAY_KEY, freshDay, writeDay, type DayRecord, type KV } from '../src/lib/day-store';
import { mountApp } from '../src/ui/app';
import type { Schedule } from '../src/ui/run';

const memory = (): KV & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return { map, get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v) };
};
const stored = (s: KV): DayRecord => JSON.parse(s.get(DAY_KEY)!);
const clockAt = (iso: string) => {
  let t = Date.parse(iso);
  return { now: () => t, set: (x: string) => (t = Date.parse(x)) };
};
const noClock: Schedule = () => () => undefined;
const flush = () => new Promise((r) => setTimeout(r, 0));

function tabs() {
  document.body.innerHTML = '<div id="tab-a"><main id="main"></main></div><div id="tab-b"><main id="main"></main></div>';
  const roots = { a: document.getElementById('tab-a')!, b: document.getElementById('tab-b')! };
  const press = (k: 'a' | 'b', name: string) => [...roots[k].querySelectorAll('button')].find((x) => x.textContent === name)!.click();
  const has = (k: 'a' | 'b', name: string) => [...roots[k].querySelectorAll('button')].some((x) => x.textContent === name);
  const text = (k: 'a' | 'b', sel: string) => roots[k].querySelector(sel)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
  const event = () => window.dispatchEvent(new StorageEvent('storage', { key: DAY_KEY }));
  return { roots, press, has, text, event };
}

function recordingCrowd() {
  const calls: string[] = [];
  const crowd: Crowd = {
    record: async (id, side) => (calls.push(`record_bet ${id} ${side}`), { stops: 1, forever: 0 }),
    tally: async (id) => (calls.push(`puzzle_tally ${id}`), { stops: 1, forever: 0 }),
  };
  return { calls, crowd };
}

/**
 * Tab A writes to the browser's storage; tab B sees each of A's writes only when that write's storage event is
 * delivered, in the order they were made (as Chromium does). B's own writes are its own at once.
 */
function lagging() {
  const real = new Map<string, string>();
  const queue: [string, string][] = [];
  const viewB = new Map<string, string>();
  const a: KV = { get: (k) => real.get(k) ?? null, set: (k, v) => (real.set(k, v), queue.push([k, v])) };
  const b: KV = { get: (k) => viewB.get(k) ?? null, set: (k, v) => (real.set(k, v), viewB.set(k, v)) };
  /** Delivers A's writes to B one by one, each followed by its storage event. */
  const deliver = () => {
    while (queue.length) {
      const [k, v] = queue.shift()!;
      viewB.set(k, v);
      window.dispatchEvent(new StorageEvent('storage', { key: k }));
    }
  };
  // B opens after A, on what storage then holds.
  const openB = () => queue.splice(0).forEach(([k, v]) => viewB.set(k, v));
  return { a, b, real, deliver, openB };
}

describe('AC-28: two tabs, reduced motion: one record_bet for one bet', () => {
  it('B follows A\'s settled bet and sends nothing: the counted mark reaches B before the write that shows the result, and A\'s answer after', async () => {
    const f = recordingCrowd();
    const s = lagging();
    const t = tabs();
    const o = { now: clockAt('2026-12-26T12:00:00Z').now, clock: noClock, crowd: f.crowd, reducedMotion: () => true };
    const appA = mountApp(t.roots.a, { ...o, store: s.a });
    s.openB();
    const appB = mountApp(t.roots.b, { ...o, store: s.b });
    for (let k = 0; k < 3; k++) {
      t.press('a', 'It stops');
      t.press('a', 'Just run it');
      s.deliver();
      expect(t.text('b', '.result h3')).not.toBeNull();
      expect(t.text('b', '.crowd')).toBe('Counting the other bets...');
      await flush();
      s.deliver(); // A's answer
      expect(t.text('b', '.crowd')).toBe(t.text('a', '.crowd'));
      t.press('a', 'Next program');
      s.deliver();
    }
    expect(f.calls).toEqual(['record_bet 1 stops', 'record_bet 4 stops', 'record_bet 7 stops']);
    appA.stop();
    appB.stop();
  });

  it('the order of the writes: the counted mark first, then the settled bet', () => {
    const writes: string[] = [];
    const base = memory();
    const store: KV = { get: base.get, set: (k, v) => (writes.push(k), base.set(k, v)) };
    document.body.innerHTML = '<div id="app"><main id="main"></main></div>';
    const press = (name: string) => [...document.querySelectorAll('button')].find((x) => x.textContent === name)!.click();
    const app = mountApp(document.getElementById('app')!, { now: clockAt('2026-12-26T12:00:00Z').now, clock: noClock, store, crowd: recordingCrowd().crowd, reducedMotion: () => true });
    press('It stops');
    writes.length = 0;
    press('Just run it');
    expect(writes).toEqual([COUNTED_KEY, SAID_KEY, DAY_KEY]);
    app.stop();
  });

  it('the same for "Just run it" on another tab\'s open bet, on program 1 and on program 2', () => {
    const writes: string[] = [];
    const base = memory();
    const store: KV = { get: base.get, set: (k, v) => (writes.push(k), base.set(k, v)) };
    const t = tabs();
    const o = { now: clockAt('2026-12-26T12:00:00Z').now, clock: noClock, store, crowd: recordingCrowd().crowd, reducedMotion: () => true };
    const appA = mountApp(t.roots.a, o);
    const appB = mountApp(t.roots.b, o);
    t.press('a', 'It stops');
    t.event();
    writes.length = 0;
    t.press('b', 'Just run it');
    expect(writes).toEqual([COUNTED_KEY, SAID_KEY, DAY_KEY]);
    t.event();
    t.press('a', 'Next program');
    t.event();
    t.press('b', 'It never stops'); // B's open bet on program 2
    t.event();
    writes.length = 0;
    // A shows B's open bet locked, with "Just run it", which settles it here.
    t.press('a', 'Just run it');
    expect(writes).toEqual([COUNTED_KEY, SAID_KEY, DAY_KEY]);
    appA.stop();
    appB.stop();
  });
});

describe('R2.1-3: a settled bet is counted when it is settled, whether or not its result is drawn', () => {
  it('the Reviewer\'s P4: the fifth bet settled, the tab closed during its run, then a reload: five record_bet calls', async () => {
    const f = recordingCrowd();
    const store = memory();
    const c = clockAt('2026-12-27T12:00:00Z');
    const held: (() => void)[] = [];
    const schedule: Schedule = (fn) => (held.push(fn), () => undefined); // the run never advances
    document.body.innerHTML = '<div id="app"><main id="main"></main></div>';
    const press = (name: string) => [...document.querySelectorAll('button')].find((x) => x.textContent === name)!.click();
    const app1 = mountApp(document.getElementById('app')!, { now: c.now, clock: noClock, store, crowd: f.crowd, reducedMotion: () => true });
    for (let k = 0; k < 4; k++) {
      press('It stops');
      press('Just run it');
      press('Next program');
    }
    app1.stop();
    document.body.innerHTML = '<div id="app"><main id="main"></main></div>';
    const app2 = mountApp(document.getElementById('app')!, { now: c.now, clock: noClock, store, crowd: f.crowd, schedule, reducedMotion: () => false });
    press('It stops');
    press('Just run it');
    app2.stop();
    await flush();
    document.body.innerHTML = '<div id="app"><main id="main"></main></div>';
    const app3 = mountApp(document.getElementById('app')!, { now: c.now, clock: noClock, store, crowd: f.crowd, reducedMotion: () => true });
    await flush();
    expect(document.querySelector('.day-card')).not.toBeNull();
    expect(f.calls).toEqual(['record_bet 2 stops', 'record_bet 5 stops', 'record_bet 8 stops', 'record_bet 11 stops', 'record_bet 14 stops']);
    expect([...readCounted(store)]).toEqual([2, 5, 8, 11, 14]);
    app3.stop();
  });

  it('other form: the fifth bet left at its bonus step, then a reload (settled at load as "Just run it"): counted then', async () => {
    const f = recordingCrowd();
    const store = memory();
    const c = clockAt('2026-12-27T12:00:00Z');
    document.body.innerHTML = '<div id="app"><main id="main"></main></div>';
    const press = (name: string) => [...document.querySelectorAll('button')].find((x) => x.textContent === name)!.click();
    const app1 = mountApp(document.getElementById('app')!, { now: c.now, clock: noClock, store, crowd: f.crowd, reducedMotion: () => true });
    for (let k = 0; k < 4; k++) {
      press('It stops');
      press('Just run it');
      press('Next program');
    }
    press('It never stops'); // the fifth bet, open at its bonus step
    app1.stop();
    await flush();
    expect(f.calls).toHaveLength(4);
    document.body.innerHTML = '<div id="app"><main id="main"></main></div>';
    const app2 = mountApp(document.getElementById('app')!, { now: c.now, clock: noClock, store, crowd: f.crowd, reducedMotion: () => true });
    await flush();
    expect(f.calls[4]).toBe('record_bet 14 forever');
    expect(f.calls).toHaveLength(5);
    app2.stop();
  });

  it('a reload during program 2\'s run: the bet was counted at its settle, so the result after the reload only reads', async () => {
    const f = recordingCrowd();
    const store = memory();
    const c = clockAt('2026-12-27T12:00:00Z');
    const schedule: Schedule = () => () => undefined;
    document.body.innerHTML = '<div id="app"><main id="main"></main></div>';
    const press = (name: string) => [...document.querySelectorAll('button')].find((x) => x.textContent === name)!.click();
    const app1 = mountApp(document.getElementById('app')!, { now: c.now, clock: noClock, store, crowd: f.crowd, schedule, reducedMotion: () => false });
    press('It stops');
    press('Just run it');
    expect(document.querySelector('.crowd')).toBeNull(); // the run: no line yet
    app1.stop();
    await flush();
    document.body.innerHTML = '<div id="app"><main id="main"></main></div>';
    const app2 = mountApp(document.getElementById('app')!, { now: c.now, clock: noClock, store, crowd: f.crowd, reducedMotion: () => true });
    await flush();
    expect(f.calls).toEqual(['record_bet 2 stops', 'puzzle_tally 2']);
    app2.stop();
  });
});

describe('R2.1-1: "New programs are ready" joins a day another tab has begun', () => {
  function finishDayOne(t: ReturnType<typeof tabs>, store: KV, a: ReturnType<typeof clockAt>, k: 'a' | 'b' = 'a') {
    const app = mountApp(t.roots[k], { now: a.now, clock: noClock, store, reducedMotion: () => true });
    for (let n = 0; n < 5; n++) {
      t.press(k, 'It stops');
      t.press(k, 'Just run it');
      if (t.has(k, 'Next program')) t.press(k, 'Next program');
    }
    return app;
  }
  /** The day card drawn before 00:00 shows the countdown; reopening a line and going back draws it again. */
  const redrawDayCard = (t: ReturnType<typeof tabs>, k: 'a' | 'b') => {
    t.press(k, [...t.roots[k].querySelectorAll('button')].find((x) => x.textContent?.startsWith('Program 1:'))!.textContent!);
    t.press(k, 'Back to the day card');
  };

  it('the Reviewer\'s P1: A finishes day 1 at 23:50; B opens at 00:10 and bets two programs; A presses the button; B reloads', () => {
    const store = memory();
    const t = tabs();
    const a = clockAt('2026-12-26T23:50:00Z');
    const appA = finishDayOne(t, store, a);
    a.set('2026-12-27T00:10:00Z');
    const b = clockAt('2026-12-27T00:10:00Z');
    const appB = mountApp(t.roots.b, { now: b.now, clock: noClock, store, reducedMotion: () => true });
    t.press('b', 'It never stops');
    t.press('b', 'Just run it');
    t.press('b', 'Next program');
    t.press('b', 'It stops');
    t.press('b', 'Just run it');
    t.event();
    const today = stored(store);
    expect(today.bets).toHaveLength(2);
    redrawDayCard(t, 'a');
    t.press('a', 'New programs are ready');
    t.event();
    expect(stored(store)).toEqual(today);
    // A joins today's record where it is: program 2's result, no side buttons, focus on the program heading.
    expect(t.text('a', '#program-heading')).toBe('Program 2 of 5');
    expect(t.has('a', 'It stops')).toBe(false);
    expect(document.activeElement).toBe(t.roots.a.querySelector('#program-heading'));
    appB.stop();
    const appB2 = mountApp(t.roots.b, { now: b.now, clock: noClock, store, reducedMotion: () => true });
    expect(t.text('b', '#program-heading')).toBe('Program 2 of 5');
    expect(t.has('b', 'It stops')).toBe(false);
    expect(t.text('b', '.balance')).toBe('120');
    appA.stop();
    appB2.stop();
  });

  it('both tabs on yesterday\'s set: B presses first and bets; A\'s press then joins B\'s bets instead of wiping them', () => {
    const store = memory();
    const t = tabs();
    const a = clockAt('2026-12-26T23:50:00Z');
    const appA = finishDayOne(t, store, a);
    const b = clockAt('2026-12-26T23:50:00Z');
    const appB = mountApp(t.roots.b, { now: b.now, clock: noClock, store, reducedMotion: () => true });
    a.set('2026-12-27T00:10:00Z');
    b.set('2026-12-27T00:10:00Z');
    redrawDayCard(t, 'b');
    t.press('b', 'New programs are ready');
    t.press('b', 'It never stops');
    t.press('b', 'Just run it');
    const today = stored(store);
    expect(today).toMatchObject({ day: 2 });
    expect(today.bets).toHaveLength(1);
    redrawDayCard(t, 'a');
    t.press('a', 'New programs are ready');
    expect(stored(store)).toEqual(today);
    expect(t.text('a', '.result h3')).toBe('You were right');
    appA.stop();
    appB.stop();
  });

  it('another tab\'s open bet on today\'s set stays open: the joining tab shows it locked and does not settle it', () => {
    const store = memory();
    const t = tabs();
    const a = clockAt('2026-12-26T23:50:00Z');
    const appA = finishDayOne(t, store, a);
    a.set('2026-12-27T00:10:00Z');
    const b = clockAt('2026-12-27T00:10:00Z');
    const appB = mountApp(t.roots.b, { now: b.now, clock: noClock, store, reducedMotion: () => true });
    t.press('b', 'It stops'); // open, at its bonus step
    redrawDayCard(t, 'a');
    t.press('a', 'New programs are ready');
    expect(stored(store).bets[0].open).toBe(true);
    expect(t.text('a', '#other-open-heading')).toBe('You bet 10 chips that it stops.');
    expect(t.has('b', 'Just run it')).toBe(true);
    appA.stop();
    appB.stop();
  });

  it('nearest case (the Reviewer\'s): pressed when no tab has begun today, the button writes a fresh day 2', () => {
    const store = memory();
    const t = tabs();
    const a = clockAt('2026-12-26T23:50:00Z');
    const appA = finishDayOne(t, store, a);
    a.set('2026-12-27T00:10:00Z');
    redrawDayCard(t, 'a');
    t.press('a', 'New programs are ready');
    expect(stored(store)).toMatchObject({ day: 2, bets: [], at: 0 });
    appA.stop();
  });

  it('a day joined after all five were bet opens on its day card, with the focus there', () => {
    const store = memory();
    const t = tabs();
    const a = clockAt('2026-12-26T23:50:00Z');
    const appA = finishDayOne(t, store, a);
    a.set('2026-12-27T00:10:00Z');
    const b = clockAt('2026-12-27T00:10:00Z');
    const appB = finishDayOne(t, store, b, 'b');
    redrawDayCard(t, 'a');
    t.press('a', 'New programs are ready');
    expect(t.text('a', '.day-number')).toBe('Set #2');
    expect(document.activeElement).toBe(t.roots.a.querySelector('#day-heading'));
    appA.stop();
    appB.stop();
  });
});

describe('R2.1-4: a stored record of a day still to come is written over', () => {
  it('the Reviewer\'s P3: day 9 stored, the clock on day 4: two bets, then a reload keeps them', () => {
    const store = memory();
    store.set(DAY_KEY, JSON.stringify({ v: 1, owner: 'guest', day: 9, ids: [24, 81, 138, 195, 252], bets: [], at: 0 }));
    const c = clockAt('2026-12-29T12:00:00Z'); // day 4
    document.body.innerHTML = '<div id="app"><main id="main"></main></div>';
    const press = (name: string) => [...document.querySelectorAll('button')].find((x) => x.textContent === name)!.click();
    const app1 = mountApp(document.getElementById('app')!, { now: c.now, clock: noClock, store, reducedMotion: () => true });
    press('It stops');
    press('Just run it');
    press('Next program');
    press('It stops');
    press('Just run it');
    app1.stop();
    document.body.innerHTML = '<div id="app"><main id="main"></main></div>';
    const app2 = mountApp(document.getElementById('app')!, { now: c.now, clock: noClock, store, reducedMotion: () => true });
    expect(stored(store).day).toBe(4);
    expect(document.querySelector('#program-heading')?.textContent).toBe('Program 2 of 5');
    app2.stop();
  });

  it('writeDay: a damaged later record (day 99999, or unreadable as a record) is written over; a real later day is not', () => {
    const today = Date.parse('2026-12-29T12:00:00Z'); // day 4
    const store = memory();
    store.set(DAY_KEY, JSON.stringify({ v: 1, owner: 'guest', day: 99999 }));
    expect(writeDay(store, freshDay(4, [1, 2, 3, 4, 5]), today)).toBe(true);
    store.set(DAY_KEY, JSON.stringify({ v: 1, owner: 'guest', day: 4, ids: 'no', bets: [], at: 0 }));
    expect(writeDay(store, freshDay(3, [1, 2, 3, 4, 5]), today)).toBe(true);
    // Nearest case: day 4 really began (by this clock) and is stored: a day-3 tab does not write over it.
    writeDay(store, freshDay(4, [1, 2, 3, 4, 5]), today);
    expect(writeDay(store, freshDay(3, [1, 2, 3, 4, 5]), today)).toBe(false);
    expect(stored(store).day).toBe(4);
    // A clock one day behind sees day 4 as still to come.
    expect(writeDay(store, freshDay(3, [1, 2, 3, 4, 5]), Date.parse('2026-12-28T12:00:00Z'))).toBe(true);
  });
});

describe('R2.1-5: what "New programs are ready" resets', () => {
  it('the stake goes back to 10; another tab\'s bet gives no notice; today\'s fifth result shows the jars at the start', () => {
    const store = memory();
    const t = tabs();
    const a = clockAt('2026-12-26T23:50:00Z');
    const runs: (() => void)[] = [];
    const schedule: Schedule = (fn) => (runs.push(fn), () => undefined);
    let motion = false;
    const appA = mountApp(t.roots.a, { now: a.now, clock: noClock, store, schedule, reducedMotion: () => !motion });
    const stake = (v: number) => {
      const r = t.roots.a.querySelector<HTMLInputElement>(`input[name="stake"][value="${v}"]`)!;
      r.checked = true;
      r.dispatchEvent(new Event('change'));
    };
    for (let n = 0; n < 4; n++) {
      t.press('a', 'It stops');
      t.press('a', 'Just run it');
      t.press('a', 'Next program');
    }
    // The fifth: stake 50, and its run left to end (the jars after the run, for program index 4).
    stake(50);
    motion = true;
    t.press('a', 'It stops');
    t.press('a', 'Just run it');
    while (runs.length) runs.shift()!();
    expect(t.roots.a.querySelector('.jars')!.getAttribute('aria-label')).toBe('The jars after the run');
    motion = false;
    a.set('2026-12-27T00:10:00Z');
    t.press('a', [...t.roots.a.querySelectorAll('button')].find((x) => x.textContent?.startsWith('Program 1:'))!.textContent!);
    t.press('a', 'Back to the day card');
    t.press('a', 'New programs are ready');
    // 1. The stake is 10 again.
    expect(t.roots.a.querySelector<HTMLInputElement>('input[name="stake"]:checked')!.value).toBe('10');
    // 2. Another tab bets today's program 1: no notice in A (A placed no bet today).
    const b = clockAt('2026-12-27T00:10:00Z');
    const appB = mountApp(t.roots.b, { now: b.now, clock: noClock, store, reducedMotion: () => true });
    t.press('b', 'It stops');
    t.press('b', 'Just run it');
    t.event();
    expect(t.text('a', '.notice')).toBeNull();
    // 3. Today's fifth result (with no run here) shows the jars at the start, not yesterday's fifth run.
    for (let n = 0; n < 3; n++) {
      t.press('b', 'Next program');
      t.press('b', 'It stops');
      t.press('b', 'Just run it');
    }
    t.event();
    t.press('a', 'Next program');
    t.press('a', 'It stops');
    t.press('a', 'Just run it');
    expect(t.text('a', '#program-heading')).toBe('Program 5 of 5');
    expect(t.roots.a.querySelector('.jars')!.getAttribute('aria-label')).toBe('The jars at the start');
    appA.stop();
    appB.stop();
  });
});

describe('the crowd with a late answer, as CR-3 words AC-28 and AC-29', () => {
  it('a record_bet with no answer in 5 s unmarks the program, and a late answer is ignored (the next view after a reload sends it again)', async () => {
    let late: ((t: Tally) => void) | null = null;
    const crowd: Crowd = { record: () => new Promise<Tally>((r) => (late = r)), tally: () => Promise.reject(new Error('unused')) };
    const jobs: (() => void)[] = [];
    const crowdTimer: Schedule = (fn) => (jobs.push(fn), () => undefined);
    const store = memory();
    document.body.innerHTML = '<div id="app"><main id="main"></main></div>';
    const press = (name: string) => [...document.querySelectorAll('button')].find((x) => x.textContent === name)!.click();
    const app = mountApp(document.getElementById('app')!, { now: clockAt('2026-12-27T12:00:00Z').now, clock: noClock, store, crowd, crowdTimer, reducedMotion: () => true });
    press('It stops');
    press('Just run it');
    jobs.forEach((f) => f());
    late!({ stops: 1, forever: 0 });
    await flush();
    expect(document.querySelector('.crowd')!.textContent).toBe('The crowd count could not be reached.');
    expect(readCounted(store).has(2)).toBe(false);
    app.stop();
  });
});
