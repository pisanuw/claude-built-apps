// @vitest-environment jsdom
/**
 * Milestone 1b, review round 2 (build/review-m1b-r2.md), carried to milestone 2: the Reviewer's probes, kept as
 * tests. P1 is R1b.2-2 (the stake after a late "Just run it"), P4 is R1b.2-4 (the focus paths of D-26), P5 is R1b.2-1
 * (a tab that wakes at its bonus step), P6 is R1b.2-3 (a cancelled run's jars); P2 and P3 are other forms of
 * R1b.1-4 and R1b.1-1. Each P1, P5 and P6 case fails on ccf3c00; P4 fails under each of the two focus mutants.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Puzzle } from '../src/core/bank';
import { DAY_ONE } from '../src/core/day';
import { DAY_KEY, type DayRecord, type KV } from '../src/lib/day-store';
import { mountApp } from '../src/ui/app';
import type { Schedule } from '../src/ui/run';
import { F } from './fixtures';

const html = readFileSync('index.html', 'utf8');
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
const NOON = DAY_ONE + 12 * 3600_000;
const memory = (): KV & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return { map, get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v) };
};
const BANK: Puzzle[] = [
  { id: 101, tier: 1, verdict: 'stops', program: F.F1 },
  { id: 103, tier: 2, verdict: 'circle', program: F.F3 },
  { id: 104, tier: 3, verdict: 'grows', program: F.F4 },
  { id: 105, tier: 4, verdict: 'grows', program: F.F5 },
  { id: 102, tier: 5, verdict: 'stops', program: F.F2 },
];
const stored = (s: KV) => JSON.parse(s.get(DAY_KEY)!) as DayRecord;

function twoTabs() {
  const store = memory();
  document.body.innerHTML = '<div id="tab-a"><main id="main"></main></div><div id="tab-b"><main id="main"></main></div>';
  const roots = { a: document.getElementById('tab-a')!, b: document.getElementById('tab-b')! };
  const o = { now: () => NOON, bank: BANK, reducedMotion: () => true, store };
  const apps = { a: mountApp(roots.a, o), b: mountApp(roots.b, o) };
  const tab = (k: 'a' | 'b') => ({
    text: (sel: string) => roots[k].querySelector(sel)?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
    press: (name: string) => [...roots[k].querySelectorAll('button')].find((b) => b.textContent === name)!.click(),
    has: (name: string) => [...roots[k].querySelectorAll('button')].some((b) => b.textContent === name),
    stake: (v: number) => {
      const r = roots[k].querySelector<HTMLInputElement>(`input[name="stake"][value="${v}"]`)!;
      r.checked = true;
      r.dispatchEvent(new Event('change'));
    },
    checked: () => roots[k].querySelector<HTMLInputElement>('input[name="stake"]:checked')?.value ?? null,
  });
  const event = () => window.dispatchEvent(new StorageEvent('storage', { key: DAY_KEY }));
  return { store, apps, a: tab('a'), b: tab('b'), event, stop: () => (apps.a.stop(), apps.b.stop()) };
}

describe('P1: the stake after "Just run it" on another tab\'s open bet that has already moved on', () => {
  it('named: B chose 50, watched A\'s open bet, A settled and went on (B missed the events); B "Just run it" lands on program 2 with stake 10 (AC-7)', () => {
    const t = twoTabs();
    t.b.stake(50);
    t.a.press('It stops');
    t.event(); // B sees A's open bet, locked
    expect(t.b.text('#other-open-heading')).toBe('You bet 10 chips that it stops.');
    t.a.press('Just run it');
    t.a.press('Next program'); // B misses both events
    t.b.press('Just run it');
    expect(t.b.text('#program-heading')).toBe('Program 2 of 5');
    const checked = t.b.checked();
    t.b.press('It never stops');
    const bet = stored(t.store).bets[1];
    t.stop();
    expect({ checked, stake: bet.stake }).toEqual({ checked: '10', stake: 10 });
  });

  it('nearest case: the same with the events delivered: stake 10', () => {
    const t = twoTabs();
    t.b.stake(50);
    t.a.press('It stops');
    t.event();
    t.a.press('Just run it');
    t.event();
    t.a.press('Next program');
    t.event();
    expect(t.b.text('#program-heading')).toBe('Program 2 of 5');
    expect(t.b.checked()).toBe('10');
    t.stop();
  });

  it('other form: B settles it itself, then "Next program": stake 10', () => {
    const t = twoTabs();
    t.b.stake(50);
    t.a.press('It stops');
    t.event();
    t.b.press('Just run it');
    t.b.press('Next program');
    expect(t.b.checked()).toBe('10');
    t.stop();
  });
});

describe('P2: R1b.1-4 other form: the fifth bet open in a closed tab, B missed the event', () => {
  it('B presses a side on program 5, sees the locked bet, then "Just run it" reaches the day card', () => {
    const t = twoTabs();
    for (let k = 0; k < 4; k++) {
      t.a.press('It stops');
      t.a.press('Just run it');
      t.a.press('Next program');
      t.event();
    }
    t.a.press('It stops');
    t.apps.a.stop();
    expect(t.b.text('#program-heading')).toBe('Program 5 of 5');
    t.b.press('It never stops');
    expect(t.b.text('#other-open-heading')).toBe('You bet 10 chips that it stops.');
    expect(t.b.text('.notice')).toBe('This program was already bet in another tab of this page.');
    t.b.press('Just run it');
    expect(t.b.text('.day-card h2')).toBe("Today's five");
    expect(stored(t.store).bets.length).toBe(5);
    expect(stored(t.store).bets[4].side).toBe('stops');
    t.apps.b.stop();
  });
});

describe('P3: R1b.1-1 other form: skip after every frame was shown, before the finishing tick', () => {
  it('F1: the last frame is not drawn twice and the jars read red 0', () => {
    document.body.innerHTML = body;
    const queue: { fn: () => void; live: boolean }[] = [];
    const schedule: Schedule = (fn) => {
      const j = { fn, live: true };
      queue.push(j);
      return () => (j.live = false);
    };
    const tick = () => {
      const j = queue.find((x) => x.live)!;
      j.live = false;
      j.fn();
    };
    mountApp(document.getElementById('app')!, { now: () => NOON, store: memory(), bank: BANK, schedule, reducedMotion: () => false });
    const press = (n: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === n)!.click();
    press('It stops');
    press('Just run it');
    for (let k = 0; k < 4; k++) tick(); // turns 1..4 shown; the finishing tick is pending
    expect(document.querySelector('.run-turn')!.textContent).toBe('Turn 4');
    press('Skip to the result');
    expect(document.querySelector('.jars')!.textContent!.replace(/\s+/g, ' ').trim()).toBe('red 0');
    expect(document.querySelector('.jars')!.getAttribute('aria-label')).toBe('The jars after the run');
  });
});

describe('P4: focus on the paths D-26 added', () => {
  it('place() after another tab\'s open bet (event missed): focus on the locked heading', () => {
    const t = twoTabs();
    t.a.press('It stops'); // B misses it
    const btn = [...document.querySelectorAll<HTMLButtonElement>('#tab-b button')].find((b) => b.textContent === 'It never stops')!;
    btn.focus();
    btn.click();
    const f = document.activeElement;
    t.stop();
    expect(f?.id).toBe('other-open-heading');
  });
  it('settleOther after the other tab moved on (events missed): focus on the program heading', () => {
    const t = twoTabs();
    t.a.press('It stops');
    t.event();
    t.a.press('Just run it');
    t.a.press('Next program');
    const btn = [...document.querySelectorAll<HTMLButtonElement>('#tab-b button')].find((b) => b.textContent === 'Just run it')!;
    btn.focus();
    btn.click();
    const f = document.activeElement;
    t.stop();
    expect(f?.id).toBe('program-heading');
  });
});

describe('P5: a tab at its bonus step that wakes to one event after the day moved on', () => {
  it('named: A at the bonus step, B reloads (settles), B "Next program" and bets program 2, then A gets one event: A must not show B\'s bet as its own bonus step', () => {
    const t = twoTabs();
    t.a.press('It stops'); // A at its bonus step on program 1
    t.apps.b.stop();
    t.apps.b = mountApp(document.getElementById('tab-b')!, { now: () => NOON, bank: BANK, reducedMotion: () => true, store: t.store }); // B reloads: settles A's bet
    t.b.press('Next program');
    t.b.press('It never stops'); // B's open bet on program 2
    t.event(); // A wakes: one event (or several, each reading the latest record)
    const heading = t.a.text('#program-heading');
    const bonusButtons = t.a.has('It goes round in circles');
    const locked = t.a.text('#other-open-heading');
    // What A's "bonus" would do:
    if (bonusButtons) t.a.press('It goes round in circles');
    const bet = stored(t.store).bets[1];
    t.stop();
    expect({ heading, bonusButtons, locked, bonus: bet.bonus }).toEqual({ heading: 'Program 2 of 5', bonusButtons: false, locked: 'You bet 10 chips that it never stops.', bonus: null });
  });
  it('nearest case (R1b.1-5 (2), events one by one): A shows B\'s bet locked', () => {
    const t = twoTabs();
    t.a.press('It stops');
    t.apps.b.stop();
    t.apps.b = mountApp(document.getElementById('tab-b')!, { now: () => NOON, bank: BANK, reducedMotion: () => true, store: t.store });
    t.event();
    t.b.press('Next program');
    t.event();
    t.b.press('It never stops');
    t.event();
    expect(t.a.has('It goes round in circles')).toBe(false);
    expect(t.a.text('#other-open-heading')).toBe('You bet 10 chips that it never stops.');
    t.stop();
  });
  it('other form: the page restored from the back-forward cache (pageshow, persisted)', () => {
    const t = twoTabs();
    t.a.press('It stops');
    t.apps.b.stop();
    t.apps.b = mountApp(document.getElementById('tab-b')!, { now: () => NOON, bank: BANK, reducedMotion: () => true, store: t.store });
    t.b.press('Next program');
    t.b.press('It never stops');
    const ev = new Event('pageshow') as Event & { persisted: boolean };
    Object.defineProperty(ev, 'persisted', { value: true });
    window.dispatchEvent(ev);
    const bonusButtons = t.a.has('It goes round in circles');
    t.stop();
    expect(bonusButtons).toBe(false);
  });
});

describe('P6: a run cancelled by another tab\'s write keeps its mid-run jars as "after the run"', () => {
  it('same-instant race (D-19): A runs F4 to turn 2, B\'s bet replaces it, B settles: A must not show turn-2 jars as the run\'s end', () => {
    document.body.innerHTML = '<div id="tab-a"><main id="main"></main></div>';
    const store = memory();
    const queue: { fn: () => void; live: boolean }[] = [];
    const schedule: Schedule = (fn) => { const j = { fn, live: true }; queue.push(j); return () => (j.live = false); };
    const tick = () => { const j = queue.find((x) => x.live)!; j.live = false; j.fn(); };
    const root = document.getElementById('tab-a')!;
    const app = mountApp(root, { now: () => NOON, store, bank: BANK, schedule, reducedMotion: () => false });
    const press = (n: string) => [...root.querySelectorAll('button')].find((b) => b.textContent === n)!.click();
    for (let k = 0; k < 2; k++) { press('It stops'); press('Just run it'); press('Skip to the result'); press('Next program'); }
    press('It never stops'); press('Just run it'); // A's bet on F4 (grows), settled; the run starts
    tick(); tick();
    expect(root.querySelector('.run-turn')!.textContent).toBe('Turn 2');
    // B's bet on the same program, written in the same instant over A's (D-19): open, then settled.
    const r = stored(store);
    const theirs = { ...r.bets[2], side: 'stops', correct: false, chipsDelta: -25, stake: 25, at: new Date(NOON + 1).toISOString(), open: true };
    store.set(DAY_KEY, JSON.stringify({ ...r, bets: [...r.bets.slice(0, 2), theirs] }));
    window.dispatchEvent(new StorageEvent('storage', { key: DAY_KEY }));
    const settled = { ...theirs }; delete (settled as { open?: boolean }).open;
    store.set(DAY_KEY, JSON.stringify({ ...r, bets: [...r.bets.slice(0, 2), settled] }));
    window.dispatchEvent(new StorageEvent('storage', { key: DAY_KEY }));
    const label = root.querySelector('.jars')!.getAttribute('aria-label');
    const runEnd = root.querySelector('.run-end')?.textContent ?? null;
    app.stop();
    expect({ label, runEnd }).toEqual({ label: 'The jars at the start', runEnd: null });
  });
});
