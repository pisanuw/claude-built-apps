// @vitest-environment jsdom
/**
 * R1a.1-1 (AC-7, AC-14, AC-36): several tabs of one browser share the stored progress. Every write reads what is stored
 * now and changes only its own level or event, so a tab opened earlier never writes its old copy over a newer one; a
 * tab that hears the `storage` event draws again. R1a.1-6: world_done after a best under an old key.
 *
 * A "tab" here is a ctx of its own on the one FakeStorage, with its own `main`; the jsdom page of the app is one of them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LEVELS, solutionOf, type Level } from '../src/levels';
import { makeCtx, type Ctx } from '../src/ui/app';
import { mountLevel, type LevelScreen } from '../src/ui/level';
import { localStore, STORAGE_KEY } from '../src/lib/store';
import { all, control, FakeStorage, go, mount, type Page } from './helpers/page';

const [L1, L2] = LEVELS;
const OPT1 = solutionOf(L1).optimum.answer; // [5, 9, 15, 21, 26], total 85
const GREEDY1 = solutionOf(L1).greedyAnswer; // total 179

interface Tab {
  ctx: Ctx;
  main: HTMLElement;
  screen: LevelScreen | null;
}

let storage: FakeStorage;
let trackFn: ReturnType<typeof vi.fn>;
let page: Page | null = null;
const tabs: Tab[] = [];

beforeEach(() => {
  document.body.innerHTML = '';
  storage = new FakeStorage();
  trackFn = vi.fn();
  (window as unknown as { hintwise: unknown }).hintwise = { track: trackFn };
});
afterEach(() => {
  page?.app.destroy();
  page = null;
  for (const t of tabs.splice(0)) t.screen?.destroy();
  delete (window as unknown as { hintwise?: unknown }).hintwise;
});

/** A tab that loads now; `open` mounts a level in it. */
function newTab(): Tab {
  const main = document.createElement('main');
  document.body.append(main);
  const tab: Tab = { ctx: makeCtx(localStore(() => storage as unknown as Storage)), main, screen: null };
  tabs.push(tab);
  return tab;
}
function open(tab: Tab, level: Level): Tab {
  tab.main.replaceChildren();
  tab.screen?.destroy();
  tab.screen = mountLevel(tab.main, level, tab.ctx);
  return tab;
}
const tap = (tab: Tab, i: number) => (tab.main.querySelector(`.play .editor .w[data-i="${i}"]`) as HTMLElement).click();
const breaksIn = (tab: Tab) => all('.play .editor .w.ends', tab.main).map((w) => Number(w.dataset.i) + 1);
const setIt = (tab: Tab, answer: readonly number[]) => {
  for (const k of breaksIn(tab)) if (!answer.includes(k)) tap(tab, k - 1);
  for (const k of answer) if (!breaksIn(tab).includes(k)) tap(tab, k - 1);
  control('Set it', tab.main).click();
};
const stored = () => storage.progress();
const storageEvent = (key: string | null = STORAGE_KEY) => window.dispatchEvent(new StorageEvent('storage', { key }));

describe('R1a.1-1: two tabs on one device', () => {
  it('keeps both levels and every event when each tab changes a different level', () => {
    const a = open(newTab(), L1);
    const b = open(newTab(), L2); // loaded after a's first write, but each writes again later
    setIt(a, OPT1);
    tap(b, 3);
    expect(stored().levels['w1-01']).toMatchObject({ breaks: OPT1, best: { key: L1.key, answer: OPT1, total: 85 } });
    expect(stored().levels['w1-02']).toMatchObject({ breaks: [4], moves: 1 });
    expect([...stored().tracked].sort()).toEqual(['level_solved:w1-01', 'level_start:w1-01', 'level_start:w1-02']);
    expect(trackFn.mock.calls).toEqual([
      ['level_start', { level: 'w1-01' }],
      ['level_start', { level: 'w1-02' }],
      ['level_solved', { level: 'w1-01', optimal: true }],
    ]);
  });

  it("keeps a best set in another tab when a tab opened earlier goes on to a level (the review's steps)", () => {
    page = mount('#/', storage); // tab A: the home screen, loaded first
    const b = open(newTab(), L1); // tab B
    setIt(b, OPT1);
    go('#/level/w1-02'); // tab A opens level 2 from its home list
    expect(stored().levels['w1-01'].best).toEqual({ key: L1.key, answer: OPT1, total: 85 });
    expect([...stored().tracked].sort()).toEqual(['level_solved:w1-01', 'level_start:w1-01', 'level_start:w1-02']);
    // tab B, reloaded at the home screen, still reads level 1 as solved
    page.app.destroy();
    page = mount('#/', storage);
    expect(all('.level-link')[0].textContent).toContain('Optimal · best 85');
    expect(control('Continue').getAttribute('href')).toBe('#/level/w1-02');
  });

  it('keeps the newer state in both orders: the stale tab writing first, and the fresh tab writing first', () => {
    // the stale tab writes first: its write is merged, then the fresh tab's lands on top
    const stale = newTab();
    const fresh = open(newTab(), L1);
    setIt(fresh, OPT1);
    open(stale, L2);
    tap(stale, 2);
    expect(Object.keys(stored().levels).sort()).toEqual(['w1-01', 'w1-02']);
    expect(stored().levels['w1-01'].best.total).toBe(85);
    // and the other order: a stale tab's write after a fresh one's
    const stale2 = newTab();
    tap(fresh, OPT1[0] - 1); // fresh removes a break on w1-01
    open(stale2, L2);
    tap(stale2, 5);
    expect(stored().levels['w1-01'].breaks).toEqual(OPT1.slice(1));
    expect(stored().levels['w1-02'].breaks).toEqual([3, 6]);
  });

  it('keeps the later breaks when two tabs write the same level, and the other tab takes them on the storage event', () => {
    const a = open(newTab(), L1);
    const b = open(newTab(), L1);
    tap(a, 4);
    tap(b, 8);
    expect(stored().levels['w1-01']).toMatchObject({ breaks: [9], moves: 1 });
    a.screen?.sync();
    expect(breaksIn(a)).toEqual([9]);
    tap(a, 14);
    expect(stored().levels['w1-01']).toMatchObject({ breaks: [9, 15], moves: 2, history: [[], [9]] });
    // a sync with nothing new changes nothing on the page
    const row = a.main.querySelector('.play .editor .row');
    a.screen?.sync();
    expect(a.main.querySelector('.play .editor .row')).toBe(row);
  });

  it('keeps the better best when a stale tab sets a worse one, in both orders', () => {
    const a = open(newTab(), L1);
    const b = open(newTab(), L1);
    setIt(a, OPT1);
    setIt(b, GREEDY1);
    expect(stored().levels['w1-01'].best).toEqual({ key: L1.key, answer: OPT1, total: 85 });
    storage.map.clear();
    const c = open(newTab(), L1);
    const d = open(newTab(), L1);
    setIt(c, GREEDY1);
    setIt(d, OPT1);
    expect(stored().levels['w1-01'].best).toEqual({ key: L1.key, answer: OPT1, total: 85 });
  });

  it('keeps the breaks of both tabs across a reload of each, and one tab alone across a reload', () => {
    const a = open(newTab(), L1);
    const b = open(newTab(), L2);
    tap(a, 4);
    tap(b, 6);
    expect(breaksIn(open(newTab(), L1))).toEqual([5]); // tab A reloaded
    expect(breaksIn(open(newTab(), L2))).toEqual([7]); // tab B reloaded
    const alone = open(newTab(), L1);
    tap(alone, 8);
    expect(breaksIn(open(newTab(), L1))).toEqual([5, 9]);
  });

  it('sends each event once per device, whichever tab gets there first', () => {
    open(newTab(), L1);
    open(newTab(), L1);
    const c = newTab();
    c.ctx.trackOnce('level_start:w1-01', 'level_start', { level: 'w1-01' });
    expect(trackFn.mock.calls).toEqual([['level_start', { level: 'w1-01' }]]);
    expect(stored().tracked).toEqual(['level_start:w1-01']);
  });
});

describe('R1a.1-1: the storage event', () => {
  it("draws the home screen again with another tab's best, keeping the focus on the same link", () => {
    page = mount('#/', storage);
    const b = open(newTab(), L1);
    setIt(b, OPT1);
    all('.level-link', page.main)[2].focus();
    expect(all('.level-link', page.main)[0].textContent).toContain('Not set yet'); // not yet heard
    storageEvent();
    expect(all('.level-link', page.main)[0].textContent).toContain('Optimal · best 85');
    expect(document.activeElement).toBe(all('.level-link', page.main)[2]);
    // the second of two links to one level keeps the focus too (Continue and the list both lead to w1-02)
    const twice = all('a[href="#/level/w1-02"]', page.main);
    expect(twice).toHaveLength(2);
    twice[1].focus();
    storageEvent(null); // storage cleared in another tab: the key is null
    expect(document.activeElement).toBe(all('a[href="#/level/w1-02"]', page.main)[1]);
  });

  it('ignores another key, and leaves About and the not-found page as they are', () => {
    page = mount('#/', storage);
    const list = page.main.querySelector('.worlds');
    storageEvent('something-else');
    expect(page.main.querySelector('.worlds')).toBe(list);
    for (const hash of ['#/about', '#/nowhere']) {
      go(hash);
      const screen = page.main.firstElementChild;
      storageEvent();
      expect(page.main.firstElementChild).toBe(screen);
    }
  });

  it('brings an open level up to date, dropping a selection whose break is gone and a pending Clear', () => {
    page = mount('#/level/w1-01', storage);
    const tabA = { ctx: page.ctx, main: page.main, screen: null } as Tab;
    tap(tabA, 4);
    tap(tabA, 8); // selects the break after word 9
    control('Clear', page.main).click();
    expect((page.main.querySelector('.confirm') as HTMLElement).hidden).toBe(false);
    const b = open(newTab(), L1);
    tap(b, 8); // removes the break after word 9 in tab B
    storageEvent();
    expect(breaksIn(tabA)).toEqual([5]);
    expect((page.main.querySelector('.confirm') as HTMLElement).hidden).toBe(true);
    expect((control('Move left', page.main) as HTMLButtonElement).disabled).toBe(true); // nothing selected
    expect(page.main.textContent).toContain('Moves: 3');
  });
});

describe('R1a.1-6: world_done after a best under an old key', () => {
  const sevenSolved = () => {
    const levels: Record<string, unknown> = {};
    for (const l of LEVELS.slice(0, 7)) {
      const s = solutionOf(l);
      levels[l.id] = { key: l.key, breaks: [], moves: 1, history: [], best: { key: l.key, answer: s.greedyAnswer, total: s.greedyTotal } };
    }
    return levels;
  };
  const L8 = LEVELS[7];
  const opt8 = solutionOf(L8).optimum.answer;

  it('sends world_done once when the last level had an old-key best that is no longer allowed', () => {
    const levels = sevenSolved();
    levels['w1-08'] = { key: 'w1-08.00000000', breaks: [], moves: 4, history: [], best: { key: 'w1-08.00000000', answer: [], total: 0 } };
    storage.map.set(STORAGE_KEY, JSON.stringify({ v: 1, levels, tracked: [] }));
    const t = open(newTab(), L8);
    setIt(t, opt8);
    control('Try again', t.main).click();
    control('Set it', t.main).click();
    expect(trackFn.mock.calls.filter((c) => c[0] === 'world_done')).toEqual([['world_done', { world: 1 }]]);
    expect(stored().levels['w1-08'].best).toMatchObject({ key: L8.key, answer: opt8 });
  });

  it('sends it too when the old-key best is still allowed, and on the first solve with no best at all', () => {
    for (const best of [{ key: 'w1-08.00000000', answer: opt8, total: solutionOf(L8).optimum.total }, undefined]) {
      storage.map.clear();
      trackFn.mockClear();
      const levels = sevenSolved();
      if (best) levels['w1-08'] = { key: best.key, breaks: [], moves: 4, history: [], best };
      storage.map.set(STORAGE_KEY, JSON.stringify({ v: 1, levels, tracked: [] }));
      const t = open(newTab(), L8);
      setIt(t, opt8);
      expect(trackFn.mock.calls.filter((c) => c[0] === 'world_done')).toEqual([['world_done', { world: 1 }]]);
    }
  });
});
