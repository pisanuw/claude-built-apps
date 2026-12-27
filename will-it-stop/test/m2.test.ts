// @vitest-environment jsdom
/**
 * Milestone 2 on the Today page under jsdom, with the real bank of 300: AC-25 (the set by the date, the countdown,
 * a set begun before 00:00 UTC, "New programs are ready") and R1a.2-2 (a tab on yesterday's set never writes over
 * today's record). e2e/m2.spec.ts plays the same on Playwright's page clock.
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadBank } from '../src/core/bank';
import { countdownWords, crowdWords } from '../src/core/messages';
import { dayEnd, dayNumber, todaysFive } from '../src/core/day';
import { DAY_KEY, freshDay, storedDay, writeDay, type DayRecord, type KV } from '../src/lib/day-store';
import { readCounted, SAID_KEY, type Crowd, type Tally } from '../src/lib/crowd';
import { CROWD_MS, mountApp, type AppOptions } from '../src/ui/app';
import type { Schedule } from '../src/ui/run';

const html = readFileSync('index.html', 'utf8');
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
const bank = loadBank();
const at = (iso: string) => Date.parse(iso);

const memory = (): KV & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return { map, get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v) };
};
const stored = (s: KV): DayRecord => JSON.parse(s.get(DAY_KEY)!);

/** A clock the test moves, and a countdown timer it fires by hand. */
function clockAt(iso: string) {
  let t = at(iso);
  const jobs: { fn: () => void; ms: number; live: boolean }[] = [];
  const clock: Schedule = (fn, ms) => {
    const job = { fn, ms, live: true };
    jobs.push(job);
    return () => (job.live = false);
  };
  return {
    now: () => t,
    clock,
    set: (iso2: string) => (t = at(iso2)),
    pending: () => jobs.filter((j) => j.live),
    /** Moves the clock by the next job's delay and fires it. */
    fire() {
      const job = jobs.find((j) => j.live)!;
      job.live = false;
      t += job.ms;
      job.fn();
    },
  };
}

const $ = (sel: string) => document.querySelector<HTMLElement>(sel);
const text = (sel: string) => $(sel)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
const button = (name: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === name);
const press = (name: string) => button(name)!.click();

function start(c: ReturnType<typeof clockAt>, opts: AppOptions = {}) {
  document.body.innerHTML = body;
  const store = (opts.store as ReturnType<typeof memory>) ?? memory();
  const app = mountApp(document.getElementById('app')!, { now: c.now, clock: c.clock, store, reducedMotion: () => true, ...opts });
  return { app, store };
}

/** Bets the current program "It stops" with "Just run it"; then "Next program" unless it was the fifth. */
function play(n: number) {
  for (let k = 0; k < n; k++) {
    press('It stops');
    press('Just run it');
    if (button('Next program')) press('Next program');
  }
}

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('AC-25 the set of the date', () => {
  it.each([
    ['2026-12-26T23:59:00Z', 1],
    ['2026-12-27T00:00:00Z', 2],
    ['2026-12-27T23:59:00Z', 2],
    ['2026-12-28T00:00:00Z', 3],
    ['2027-02-23T23:59:00Z', 60],
    ['2027-02-24T00:00:00Z', 61],
    ['2027-02-24T23:59:00Z', 61],
  ])('at %s the page plays set %i', (iso, n) => {
    const c = clockAt(iso);
    const { store } = start(c);
    expect(dayNumber(c.now())).toBe(n);
    expect(stored(store)).toMatchObject({ day: n, ids: todaysFive(bank, n).map((p) => p.id) });
  });

  it('set 61 is set 1 again, and set 4 the first generated one', () => {
    expect(todaysFive(bank, 61).map((p) => p.id)).toEqual(todaysFive(bank, 1).map((p) => p.id));
    expect(todaysFive(bank, 4).map((p) => p.id)).toEqual([16, 73, 130, 187, 244]);
  });

  it('a day already begun keeps its five ids from storage even if the bank gives other ones', () => {
    const c = clockAt('2026-12-30T10:00:00Z');
    const store = memory();
    const mine = [18, 75, 132, 189, 246]; // day 6's ids, stored as day 5's
    store.set(DAY_KEY, JSON.stringify(freshDay(5, mine)));
    start(c, { store });
    expect(todaysFive(bank, 5).map((p) => p.id)).not.toEqual(mine);
    expect(stored(store).ids).toEqual(mine);
    expect(text('.card li')).toBe(`Start: ${bank.find((p) => p.id === 18)!.program.start.map((v, i) => `${['red', 'blue', 'gold'][i]} ${v}`).join(', ')}.`);
  });
});

describe('AC-25 the day card: the countdown, then "New programs are ready"', () => {
  it('shows the set number and "New programs in H h M min", whole minutes rounded up, kept up to date each minute', () => {
    const c = clockAt('2026-12-27T21:54:30Z');
    start(c);
    play(5);
    expect(text('.day-number')).toBe('Set #2');
    expect(text('.countdown')).toBe('New programs in 2 h 6 min');
    // The next change is 30 s away; the line changes in place (no redraw: the focus stays).
    const focused = document.activeElement;
    expect(c.pending().map((j) => j.ms)).toEqual([30_000]);
    c.fire();
    expect(text('.countdown')).toBe('New programs in 2 h 5 min');
    expect(document.activeElement).toBe(focused);
    expect(c.pending().map((j) => j.ms)).toEqual([60_000]);
  });

  it('at 00:00 UTC the countdown gives way to "New programs are ready"; the button starts the new set', () => {
    const c = clockAt('2026-12-26T23:59:00Z');
    const { store } = start(c);
    play(5);
    expect(text('.countdown')).toBe('New programs in 0 h 1 min');
    c.fire();
    expect($('.countdown')).toBeNull();
    expect(button('New programs are ready')).toBeDefined();
    // Nothing changes until the player asks: the old day card and record stay.
    expect(stored(store).day).toBe(1);
    expect(text('.day-number')).toBe('Set #1');
    press('New programs are ready');
    expect(text('#program-heading')).toBe('Program 1 of 5');
    expect(document.activeElement).toBe($('#program-heading'));
    expect(text('.balance')).toBe('100');
    expect(stored(store)).toMatchObject({ day: 2, ids: todaysFive(bank, 2).map((p) => p.id), bets: [], at: 0 });
    expect(c.pending()).toEqual([]);
  });

  it('a set begun before 00:00 UTC is finished under its own day number: "Next program" does not switch sets', () => {
    const c = clockAt('2026-12-26T23:58:00Z');
    const { store } = start(c);
    play(2);
    c.set('2026-12-27T00:05:00Z');
    expect(text('#program-heading')).toBe('Program 3 of 5');
    play(3);
    expect(stored(store)).toMatchObject({ day: 1, ids: [1, 4, 7, 10, 13], at: 5 });
    expect(stored(store).bets).toHaveLength(5);
    // Its day card offers the new set at once, with no countdown.
    expect(text('.day-number')).toBe('Set #1');
    expect($('.countdown')).toBeNull();
    expect(button('New programs are ready')).toBeDefined();
    expect(c.pending()).toEqual([]);
  });

  it('the new set appears at the next load, also in the middle of yesterday\'s set', () => {
    const c = clockAt('2026-12-26T23:58:00Z');
    const { store } = start(c);
    play(2);
    c.set('2026-12-27T00:05:00Z');
    start(c, { store });
    expect(text('#program-heading')).toBe('Program 1 of 5');
    expect(stored(store)).toMatchObject({ day: 2, ids: [2, 5, 8, 11, 14], bets: [] });
  });

  it('the countdown stops with the page, and when the day card goes', () => {
    const c = clockAt('2026-12-26T20:00:00Z');
    const { app } = start(c);
    play(5);
    expect(c.pending()).toHaveLength(1);
    press(button('Program 1: you said "It stops", right, +10')!.textContent!);
    expect(c.pending()).toHaveLength(0);
    press('Back to the day card');
    expect(c.pending()).toHaveLength(1);
    app.stop();
    expect(c.pending()).toHaveLength(0);
  });

  it('countdownWords: hours and minutes, rounded up to the next minute', () => {
    expect(countdownWords(60_000)).toBe('New programs in 0 h 1 min');
    expect(countdownWords(1)).toBe('New programs in 0 h 1 min');
    expect(countdownWords(3_600_000)).toBe('New programs in 1 h 0 min');
    expect(countdownWords(dayEnd(1) - at('2026-12-26T00:00:00Z'))).toBe('New programs in 24 h 0 min');
  });
});

describe('R1a.2-2 across 00:00 UTC, a tab on yesterday\'s set never writes over today\'s record', () => {
  function twoTabs(store: KV, a: ReturnType<typeof clockAt>, b: ReturnType<typeof clockAt>) {
    document.body.innerHTML = '<div id="tab-a"><main id="main"></main></div><div id="tab-b"><main id="main"></main></div>';
    const roots = { a: document.getElementById('tab-a')!, b: document.getElementById('tab-b')! };
    const apps = {
      a: mountApp(roots.a, { now: a.now, clock: a.clock, store, reducedMotion: () => true }),
      b: mountApp(roots.b, { now: b.now, clock: b.clock, store, reducedMotion: () => true }),
    };
    const tab = (k: 'a' | 'b') => ({
      text: (sel: string) => roots[k].querySelector(sel)?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
      press: (name: string) => [...roots[k].querySelectorAll('button')].find((x) => x.textContent === name)!.click(),
      has: (name: string) => [...roots[k].querySelectorAll('button')].some((x) => x.textContent === name),
    });
    const event = () => window.dispatchEvent(new StorageEvent('storage', { key: DAY_KEY }));
    return { apps, a: tab('a'), b: tab('b'), event, stop: () => (apps.a.stop(), apps.b.stop()) };
  }

  it('the reviewer\'s case: A (opened at 23:50) stays on day 1 and plays on in memory; B (00:10) keeps day 2, and its bet survives a reload', () => {
    const store = memory();
    const a = clockAt('2026-12-26T23:50:00Z');
    document.body.innerHTML = '<div id="tab-a"><main id="main"></main></div><div id="tab-b"><main id="main"></main></div>';
    const roots = { a: document.getElementById('tab-a')!, b: document.getElementById('tab-b')! };
    const appA = mountApp(roots.a, { now: a.now, clock: a.clock, store, reducedMotion: () => true });
    const pressIn = (root: HTMLElement, name: string) => [...root.querySelectorAll('button')].find((x) => x.textContent === name)!.click();
    const textIn = (root: HTMLElement, sel: string) => root.querySelector(sel)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
    pressIn(roots.a, 'It stops');
    pressIn(roots.a, 'Just run it');
    pressIn(roots.a, 'Next program');
    expect(stored(store)).toMatchObject({ day: 1, at: 1 });
    // 00:10: tab B opens on day 2 and bets its program 1.
    a.set('2026-12-27T00:10:00Z');
    const b = clockAt('2026-12-27T00:10:00Z');
    const appB = mountApp(roots.b, { now: b.now, clock: b.clock, store, reducedMotion: () => true });
    pressIn(roots.b, 'It never stops');
    pressIn(roots.b, 'Just run it');
    window.dispatchEvent(new StorageEvent('storage', { key: DAY_KEY }));
    const today = stored(store);
    expect(today).toMatchObject({ day: 2, ids: [2, 5, 8, 11, 14] });
    expect(today.bets.map((x) => x.side)).toEqual(['forever']);
    // A, still on day 1, bets its program 2: shown in A, not written over B's record.
    expect(textIn(roots.a, '#program-heading')).toBe('Program 2 of 5');
    pressIn(roots.a, 'It stops');
    pressIn(roots.a, 'Just run it');
    expect(textIn(roots.a, '.result h3')).not.toBeNull();
    expect(stored(store)).toEqual(today);
    // A finishes its set under day 1; its day card offers the new set.
    for (let k = 0; k < 3; k++) {
      pressIn(roots.a, 'Next program');
      pressIn(roots.a, 'It stops');
      pressIn(roots.a, 'Just run it');
    }
    expect(textIn(roots.a, '.day-number')).toBe('Set #1');
    expect([...roots.a.querySelectorAll('button')].some((x) => x.textContent === 'New programs are ready')).toBe(true);
    expect(stored(store)).toEqual(today);
    // B reloads: its bet on program 1 is still there, and the side buttons are gone.
    appB.stop();
    const appB2 = mountApp(roots.b, { now: b.now, clock: b.clock, store, reducedMotion: () => true });
    expect(textIn(roots.b, '#program-heading')).toBe('Program 1 of 5');
    expect(textIn(roots.b, '.result h3')).toBe('You were right'); // puzzle 2 goes round in circles
    expect([...roots.b.querySelectorAll('button')].some((x) => x.textContent === 'It stops')).toBe(false);
    // A's "New programs are ready" joins day 2 where B is, keeping B's bet (R2.1-1).
    pressIn(roots.a, 'New programs are ready');
    expect(stored(store)).toEqual(today);
    expect(textIn(roots.a, '.result h3')).toBe('You were right');
    appA.stop();
    appB2.stop();
  });

  it('nearest case: two tabs on the same day still follow each other (D-17)', () => {
    const store = memory();
    const a = clockAt('2026-12-27T10:00:00Z');
    const b = clockAt('2026-12-27T10:00:00Z');
    const t = twoTabs(store, a, b);
    t.a.press('It stops');
    t.a.press('Just run it');
    t.a.press('Next program');
    t.event();
    expect(t.b.text('#program-heading')).toBe('Program 2 of 5');
    t.stop();
  });

  it('writeDay: refused only over a later day; storedDay reads any day, or null (an explicit clock: day 3, R2.2-2)', () => {
    const store = memory();
    const day3 = at('2026-12-28T12:00:00Z');
    expect(storedDay(store)).toBeNull();
    expect(writeDay(store, freshDay(2, [1, 2, 3, 4, 5]), day3)).toBe(true);
    expect(storedDay(store)).toBe(2);
    expect(writeDay(store, freshDay(1, [1, 2, 3, 4, 5]), day3)).toBe(false);
    expect(storedDay(store)).toBe(2);
    expect(writeDay(store, { ...freshDay(2, [1, 2, 3, 4, 5]), at: 0 }, day3)).toBe(true);
    expect(writeDay(store, freshDay(3, [1, 2, 3, 4, 5]), day3)).toBe(true);
    store.set(DAY_KEY, '{not json');
    expect(storedDay(store)).toBeNull();
    expect(writeDay(store, freshDay(1, [1, 2, 3, 4, 5]), day3)).toBe(true);
    store.set(DAY_KEY, JSON.stringify({ v: 2, owner: 'guest', day: 9 }));
    expect(storedDay(store)).toBeNull();
  });
});

describe('AC-26 "Share my score"', () => {
  const SCORE = 'Will It Stop? #1\n\u25A0\u25A1\u25A0\u25A1\u25A0 110 chips\nhttps://will-it-stop.hintwise.org';
  /** Day 1 played "It stops" five times: puzzles 1, 7 and 13 stop (right), 4 and 10 never do (wrong). */
  function finished(nav: AppOptions['nav']) {
    const c = clockAt('2026-12-26T12:00:00Z');
    start(c, { nav });
    play(5);
    expect(text('.day-chips')).toBe('Chips: 110');
  }
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it('the clipboard gets exactly three lines, and the page says "Copied"', async () => {
    const copied: string[] = [];
    finished({ clipboard: { writeText: async (t) => void copied.push(t) } });
    press('Share my score');
    await flush();
    expect(copied).toEqual([SCORE]);
    expect(SCORE.split('\n')).toHaveLength(3);
    expect(text('.share-status')).toBe('Copied');
  });

  it('no side or verdict is in it', () => {
    expect(SCORE.toLowerCase()).not.toMatch(/stops|never|circle|repeat|right|wrong|forever/);
  });

  it('the share sheet where the browser has one; no clipboard and no "Copied" then', async () => {
    const shared: string[] = [];
    const copied: string[] = [];
    finished({ share: async (d) => void shared.push(d.text!), canShare: () => true, clipboard: { writeText: async (t) => void copied.push(t) } });
    press('Share my score');
    await flush();
    expect(shared).toEqual([SCORE]);
    expect(copied).toEqual([]);
    expect(text('.share-status')).toBe('');
  });

  it('a sheet the player closes ends it; a sheet that fails, or one that cannot take text, falls back to the clipboard', async () => {
    const copied: string[] = [];
    const clipboard = { writeText: async (t: string) => void copied.push(t) };
    finished({ share: async () => Promise.reject(Object.assign(new Error('closed'), { name: 'AbortError' })), clipboard });
    press('Share my score');
    await flush();
    expect(copied).toEqual([]);
    expect(text('.share-status')).toBe('');
    finished({ share: async () => Promise.reject(new Error('not allowed')), clipboard });
    press('Share my score');
    await flush();
    expect(copied).toEqual([SCORE]);
    expect(text('.share-status')).toBe('Copied');
    finished({ share: async () => undefined, canShare: () => false, clipboard });
    press('Share my score');
    await flush();
    expect(copied).toEqual([SCORE, SCORE]);
  });

  it('a clipboard that fails, or none, shows the three lines to copy by hand; pressing again clears the old ones', async () => {
    finished({ clipboard: { writeText: async () => Promise.reject(new Error('denied')) } });
    press('Share my score');
    await flush();
    expect(text('.share-status')).toBe('The score could not be copied. Here it is to copy yourself:');
    expect($('.share-text')!.textContent).toBe(SCORE);
    press('Share my score');
    await flush();
    expect(document.querySelectorAll('.share-text')).toHaveLength(1);
    finished({});
    press('Share my score');
    await flush();
    expect($('.share-text')!.textContent).toBe(SCORE);
  });

  it('by default it uses the browser\'s navigator (jsdom has neither sheet nor clipboard)', async () => {
    finished(undefined);
    press('Share my score');
    await flush();
    expect(text('.share-status')).toBe('The score could not be copied. Here it is to copy yourself:');
  });
});

describe('AC-27 to AC-29 the crowd line', () => {
  /** A crowd that records each call and answers from `counts` (or as `mode` says). */
  function fakeCrowd(counts: Record<number, Tally> = {}) {
    const calls: string[] = [];
    let mode: 'answer' | 'fail' | 'hang' = 'answer';
    const answer = (id: number) => {
      if (mode === 'fail') return Promise.reject(new Error('down'));
      if (mode === 'hang') return new Promise<Tally>(() => undefined);
      return Promise.resolve({ ...(counts[id] ?? { stops: 0, forever: 0 }) });
    };
    const crowd: Crowd = {
      record: (id, side) => {
        calls.push(`record_bet ${id} ${side}`);
        if (mode === 'answer') counts[id] = { ...(counts[id] ?? { stops: 0, forever: 0 }), [side]: (counts[id]?.[side] ?? 0) + 1 };
        return answer(id);
      },
      tally: (id) => {
        calls.push(`puzzle_tally ${id}`);
        return answer(id);
      },
    };
    return { crowd, calls, setMode: (m: typeof mode) => (mode = m) };
  }
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const noon = () => clockAt('2026-12-26T12:00:00Z');
  /** A crowd timer the test fires by hand. */
  function timer() {
    const jobs: { fn: () => void; ms: number; live: boolean }[] = [];
    const crowdTimer: Schedule = (fn, ms) => {
      const job = { fn, ms, live: true };
      jobs.push(job);
      return () => (job.live = false);
    };
    return { crowdTimer, live: () => jobs.filter((j) => j.live), fire: () => jobs.filter((j) => j.live).forEach((j) => ((j.live = false), j.fn())) };
  }

  it('before the bet no count is shown or asked for; at the result, "Counting the other bets..." then the count', async () => {
    const f = fakeCrowd();
    start(noon(), { crowd: f.crowd });
    expect($('.crowd')).toBeNull();
    press('Show the first turn');
    press('It stops');
    expect(f.calls).toEqual([]);
    expect($('.crowd')).toBeNull(); // the bonus step
    press('Just run it');
    expect(text('.crowd')).toBe('Counting the other bets...');
    await flush();
    expect(f.calls).toEqual(['record_bet 1 stops']);
    expect(text('.crowd')).toBe('You are among the first to bet on this one.');
  });

  it.each([
    [{ stops: 80, forever: 49 }, '62% of 130 bets said it stops.'],
    [{ stops: 0, forever: 9 }, '10% of 10 bets said it stops.'],
    [{ stops: 7, forever: 1 }, 'You are among the first to bet on this one.'],
    [{ stops: 1999, forever: 0 }, '100% of 2,000 bets said it stops.'],
  ])('with %j before this bet ("It stops"): "%s"', async (before, line) => {
    const f = fakeCrowd({ 1: before });
    start(noon(), { crowd: f.crowd });
    press('It stops');
    press('Just run it');
    await flush();
    expect(text('.crowd')).toBe(line);
  });

  it('crowdWords: rounded, the own bet included in the counts given, under 10 the first-bettors line', () => {
    expect(crowdWords(81, 49)).toBe('62% of 130 bets said it stops.');
    expect(crowdWords(5, 4)).toBe('You are among the first to bet on this one.');
    expect(crowdWords(5, 5)).toBe('50% of 10 bets said it stops.');
    expect(crowdWords(1, 199)).toBe('1% of 200 bets said it stops.');
    expect(crowdWords(1, 299)).toBe('0% of 300 bets said it stops.');
  });

  it('AC-28: bet, reopened and reloaded, record_bet is called once for the program; later views call puzzle_tally', async () => {
    const f = fakeCrowd();
    const c = noon();
    const { store } = start(c, { crowd: f.crowd });
    play(5);
    await flush();
    expect(f.calls).toEqual(['record_bet 1 stops', 'record_bet 4 stops', 'record_bet 7 stops', 'record_bet 10 stops', 'record_bet 13 stops']);
    press('Program 1: you said "It stops", right, +10');
    await flush();
    expect(f.calls.slice(5)).toEqual([]); // the same page has its answer
    start(c, { store, crowd: f.crowd }); // a reload
    press('Program 1: you said "It stops", right, +10');
    await flush();
    expect(f.calls.slice(5)).toEqual(['puzzle_tally 1']);
    expect(text('.crowd')).toBe('You are among the first to bet on this one.');
    expect(f.calls.filter((x) => x.startsWith('record_bet 1 '))).toHaveLength(1);
  });

  it('AC-28: another tab showing the same result sends nothing, and shows the answer the betting tab got (R2.2-1)', async () => {
    const f = fakeCrowd();
    const store = memory();
    document.body.innerHTML = '<div id="tab-a"><main id="main"></main></div><div id="tab-b"><main id="main"></main></div>';
    const o = { now: noon().now, store, crowd: f.crowd, reducedMotion: () => true };
    const a = mountApp(document.getElementById('tab-a')!, o);
    const b = mountApp(document.getElementById('tab-b')!, o);
    const pressIn = (id: string, name: string) => [...document.querySelectorAll<HTMLButtonElement>(`#${id} button`)].find((x) => x.textContent === name)!.click();
    pressIn('tab-a', 'It stops');
    pressIn('tab-a', 'Just run it');
    window.dispatchEvent(new StorageEvent('storage', { key: DAY_KEY }));
    expect(document.querySelector('#tab-b .crowd')!.textContent).toBe('Counting the other bets...');
    await flush();
    window.dispatchEvent(new StorageEvent('storage', { key: SAID_KEY }));
    expect(f.calls).toEqual(['record_bet 1 stops']);
    expect(document.querySelector('#tab-b .crowd')!.textContent).toBe('You are among the first to bet on this one.');
    a.stop();
    b.stop();
  });

  it('AC-29: a call that fails says so, and the result, the chips and "Next program" work as normal; the next load counts it', async () => {
    const f = fakeCrowd();
    f.setMode('fail');
    const c = noon();
    const { store } = start(c, { crowd: f.crowd });
    press('It stops');
    press('Just run it');
    expect(text('.crowd')).toBe('Counting the other bets...');
    await flush();
    expect(text('.crowd')).toBe('The crowd count could not be reached.');
    expect(text('.result h3')).toBe('You were right');
    expect(text('.balance')).toBe('110');
    expect(readCounted(store).has(1)).toBe(false);
    expect(document.activeElement).toBe($('.result h3'));
    // The next load (still on program 1's result) tries again with record_bet: the failed one did not count.
    f.setMode('answer');
    start(c, { store, crowd: f.crowd });
    await flush();
    expect(f.calls).toEqual(['record_bet 1 stops', 'record_bet 1 stops']);
    expect(text('.crowd')).toBe('You are among the first to bet on this one.');
    expect(readCounted(store).has(1)).toBe(true);
    press('Next program');
    expect(text('#program-heading')).toBe('Program 2 of 5');
  });

  it('AC-29, the nearest case: a failed puzzle_tally leaves the program counted (its bet was added before)', async () => {
    const f = fakeCrowd();
    const c = noon();
    const { store } = start(c, { crowd: f.crowd });
    press('It stops');
    press('Just run it');
    await flush();
    f.setMode('fail');
    start(c, { store, crowd: f.crowd });
    await flush();
    expect(f.calls).toEqual(['record_bet 1 stops', 'puzzle_tally 1']);
    expect(text('.crowd')).toBe('The crowd count could not be reached.');
    expect(readCounted(store).has(1)).toBe(true);
  });

  it('AC-29: a call with no answer in 5 seconds says the count could not be reached, and a late answer changes nothing', async () => {
    let late: (t: Tally) => void = () => undefined;
    const t = timer();
    const crowd: Crowd = { record: () => new Promise<Tally>((r) => (late = r)), tally: () => Promise.reject(new Error('unused')) };
    const { store } = start(noon(), { crowd, crowdTimer: t.crowdTimer });
    press('It stops');
    press('Just run it');
    expect(text('.crowd')).toBe('Counting the other bets...');
    expect(t.live().map((j) => j.ms)).toEqual([CROWD_MS]);
    expect(CROWD_MS).toBe(5000);
    t.fire();
    late({ stops: 50, forever: 50 });
    await flush();
    expect(text('.crowd')).toBe('The crowd count could not be reached.');
    expect(readCounted(store).has(1)).toBe(false);
    expect(text('.balance')).toBe('110');
    expect(button('Next program')).toBeDefined();
  });

  it('a count that answers in time clears its time limit; a redraw keeps the line without asking again', async () => {
    const f = fakeCrowd();
    const t = timer();
    start(noon(), { crowd: f.crowd, crowdTimer: t.crowdTimer });
    press('It stops');
    press('Just run it');
    await flush();
    expect(t.live()).toEqual([]);
    press('Check it yourself');
    expect(text('.crowd')).toBe('You are among the first to bet on this one.');
    expect(f.calls).toHaveLength(1);
  });

  it('the default crowd counts in memory, and the default timer is setTimeout', async () => {
    start(noon());
    press('It stops');
    press('Just run it');
    await flush();
    expect(text('.crowd')).toBe('You are among the first to bet on this one.');
  });
});
