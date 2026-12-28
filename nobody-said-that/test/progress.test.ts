/**
 * AC-22's progress, without a page: the stored shape, which records are kept (the better of two, as `record_solve`),
 * the marks of AC-21, the first unsolved case, and the browser store over a shared `localStorage` (two tabs), a
 * damaged key and a blocked one.
 */
import { describe, expect, it, vi } from 'vitest';
import { CASES } from '../src/core/cases';
import { better, firstUnsolved, markOf, mergeProgress, parseProgress, PROGRESS_KEY, serialiseProgress, validSolve, withSolve } from '../src/core/progress';
import { browserStore, localKey } from '../src/ui/progress-store';

const IDS = new Set(CASES.map((c) => c.id));

/** A `Storage` in memory, shared by the "tabs" that use it. */
function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k: string) => data.get(k) ?? null,
    key: (i: number) => [...data.keys()][i] ?? null,
    removeItem: (k: string) => void data.delete(k),
    setItem: (k: string, v: string) => void data.set(k, String(v)),
  };
}

/** A window with the given storage, or one whose storage throws on every use, and its own event listeners. */
function fakeWindow(storage: Storage | 'blocked' | 'read-only'): Window {
  const target = new EventTarget();
  const blocked = () => {
    throw new DOMException('The operation is insecure.', 'SecurityError');
  };
  const win = {
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
  };
  Object.defineProperty(win, 'localStorage', {
    get: () => {
      if (storage === 'blocked') blocked();
      if (storage === 'read-only') return { ...memoryStorage(), getItem: () => null, setItem: () => blocked() };
      return storage;
    },
  });
  return win as unknown as Window;
}

describe('AC-22 the stored progress', () => {
  it('is kept under nobody-said-that.progress as {"solves": {id: {lines, tries}}}, in id order', () => {
    expect(PROGRESS_KEY).toBe('nobody-said-that.progress');
    expect(serialiseProgress({ '07': { lines: 2, tries: 4 }, '01': { lines: 1, tries: 3 } })).toBe('{"solves":{"01":{"lines":1,"tries":3},"07":{"lines":2,"tries":4}}}');
    expect(parseProgress('{"solves":{"01":{"lines":1,"tries":3},"07":{"lines":2,"tries":4}}}', IDS)).toEqual({ '01': { lines: 1, tries: 3 }, '07': { lines: 2, tries: 4 } });
  });

  it('reads a missing, damaged or foreign key as nothing solved, and leaves out each record that is not valid', () => {
    expect(parseProgress(null, IDS)).toEqual({});
    for (const raw of ['', 'not json', '[]', 'null', '7', '"x"', '{}', '{"solves":[]}', '{"solves":null}', '{"solves":"01"}']) expect(parseProgress(raw, IDS), raw).toEqual({});
    const raw = JSON.stringify({
      solves: {
        '01': { lines: 1, tries: 3 },
        '02': { lines: 0, tries: 1 },
        '03': { lines: 17, tries: 1 },
        '04': { lines: 1, tries: 0 },
        '05': { lines: 1, tries: 1000 },
        '06': { lines: 1.5, tries: 2 },
        '07': { lines: '2', tries: 2 },
        '08': { lines: 2 },
        '09': null,
        '99': { lines: 1, tries: 1 },
        '1': { lines: 1, tries: 1 },
        '10': { lines: 16, tries: 999, extra: true },
      },
    });
    expect(parseProgress(raw, IDS)).toEqual({ '01': { lines: 1, tries: 3 }, '10': { lines: 16, tries: 999 } });
  });

  it('a record is valid as record_solve would take it: two digits, lines 1 to 16, tries 1 to 999', () => {
    expect(validSolve('01', { lines: 1, tries: 1 })).toBe(true);
    expect(validSolve('24', { lines: 16, tries: 999 })).toBe(true);
    expect(validSolve('1', { lines: 1, tries: 1 })).toBe(false);
    expect(validSolve('ab', { lines: 1, tries: 1 })).toBe(false);
    expect(validSolve('01', { lines: NaN, tries: 1 })).toBe(false);
    expect(validSolve('01', { lines: 1, tries: Infinity })).toBe(false);
    expect(validSolve('01', 'x')).toBe(false);
  });

  it('keeps the fewest lines, and for as many lines the fewest tries; an equal or worse record changes nothing', () => {
    const p = { '01': { lines: 2, tries: 5 } };
    expect(better({ lines: 1, tries: 9 }, p['01'])).toBe(true);
    expect(better({ lines: 2, tries: 4 }, p['01'])).toBe(true);
    expect(better({ lines: 2, tries: 5 }, p['01'])).toBe(false);
    expect(better({ lines: 2, tries: 6 }, p['01'])).toBe(false);
    expect(better({ lines: 3, tries: 1 }, p['01'])).toBe(false);
    expect(better({ lines: 3, tries: 1 }, undefined)).toBe(true);
    expect(withSolve(p, '01', { lines: 1, tries: 9 })).toEqual({ '01': { lines: 1, tries: 9 } });
    expect(withSolve(p, '01', { lines: 3, tries: 1 })).toBe(p);
    expect(withSolve(p, '01', { lines: 2, tries: 5 })).toBe(p);
    expect(withSolve(p, '02', { lines: 1, tries: 1 })).toEqual({ '01': { lines: 2, tries: 5 }, '02': { lines: 1, tries: 1 } });
    expect(mergeProgress({ '01': { lines: 2, tries: 1 }, '02': { lines: 1, tries: 1 } }, { '01': { lines: 1, tries: 7 }, '03': { lines: 2, tries: 2 } })).toEqual({
      '01': { lines: 1, tries: 7 },
      '02': { lines: 1, tries: 1 },
      '03': { lines: 2, tries: 2 },
    });
  });

  it('marks a case unsolved, "Solved", or "Perfect" when its record crossed out the best number of lines', () => {
    const c = { id: '07', best: 2 };
    expect(markOf({}, c)).toBe('unsolved');
    expect(markOf({ '07': { lines: 3, tries: 1 } }, c)).toBe('solved');
    expect(markOf({ '07': { lines: 2, tries: 40 } }, c)).toBe('perfect');
    expect(markOf({ '01': { lines: 1, tries: 1 } }, c)).toBe('unsolved');
  });

  it('the first unsolved case in id order, or none', () => {
    expect(firstUnsolved(CASES, {})!.id).toBe('01');
    expect(firstUnsolved(CASES, { '01': { lines: 1, tries: 1 }, '03': { lines: 1, tries: 1 } })!.id).toBe('02');
    const all = Object.fromEntries(CASES.map((c) => [c.id, { lines: c.best, tries: 1 }]));
    expect(firstUnsolved(CASES, all)).toBeUndefined();
  });
});

describe('AC-22 the browser store', () => {
  it('reads the storage at every call: what one tab writes, another reads, with no copy kept from page load', () => {
    const shared = memoryStorage();
    const a = browserStore(fakeWindow(shared));
    const b = browserStore(fakeWindow(shared));
    expect(b.read()).toEqual({});
    a.record('01', { lines: 1, tries: 3 });
    expect(b.read()).toEqual({ '01': { lines: 1, tries: 3 } });
    // B's write after A's keeps A's record: each write reads, applies one change and writes.
    b.record('02', { lines: 1, tries: 1 });
    expect(a.read()).toEqual({ '01': { lines: 1, tries: 3 }, '02': { lines: 1, tries: 1 } });
    expect(shared.getItem(PROGRESS_KEY)).toBe('{"solves":{"01":{"lines":1,"tries":3},"02":{"lines":1,"tries":1}}}');
  });

  it('keeps the better record, and does not write when nothing is better', () => {
    const shared = memoryStorage();
    const writes = vi.spyOn(shared, 'setItem');
    const store = browserStore(fakeWindow(shared));
    store.record('07', { lines: 3, tries: 2 });
    store.record('07', { lines: 2, tries: 9 });
    expect(writes).toHaveBeenCalledTimes(2);
    // Not better: no write, so other tabs get no storage event for nothing.
    store.record('07', { lines: 2, tries: 12 });
    store.record('07', { lines: 4, tries: 1 });
    store.record('07', { lines: 2, tries: 9 });
    expect(writes).toHaveBeenCalledTimes(2);
    expect(store.read()).toEqual({ '07': { lines: 2, tries: 9 } });
    // A damaged key: nothing is written over it until there is something to keep.
    shared.setItem(PROGRESS_KEY, 'broken');
    expect(store.read()).toEqual({});
    store.record('01', { lines: 1, tries: 1 });
    expect(shared.getItem(PROGRESS_KEY)).toBe('{"solves":{"01":{"lines":1,"tries":1}}}');
  });

  it('with the storage blocked, keeps solves in the page\'s memory, and never throws', () => {
    const store = browserStore(fakeWindow('blocked'));
    expect(store.read()).toEqual({});
    expect(() => store.record('01', { lines: 2, tries: 3 })).not.toThrow();
    store.record('01', { lines: 1, tries: 5 });
    store.record('01', { lines: 2, tries: 1 });
    expect(store.read()).toEqual({ '01': { lines: 1, tries: 5 } });
  });

  it('with a storage that reads but cannot be written (full), the solve is still shown, from memory', () => {
    const store = browserStore(fakeWindow('read-only'));
    store.record('05', { lines: 1, tries: 2 });
    expect(store.read()).toEqual({ '05': { lines: 1, tries: 2 } });
  });

  it('R5.1-8: with a storage that reads but refuses writes, "Clear progress on this device" still removes the stored key', () => {
    const full = memoryStorage();
    full.setItem(PROGRESS_KEY, '{"solves":{"01":{"lines":1,"tries":1}},"pending":{"user":"00000000-0000-4000-8000-00000000000a","solves":{"02":{"lines":1,"tries":1}}}}');
    full.setItem = () => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    };
    const key = localKey(fakeWindow(full));
    // A write fails: from then on the page keeps the key in memory.
    key.update((k) => ({ ...k, solves: { ...k.solves, '05': { lines: 1, tries: 1 } } }));
    expect(key.read().solves).toHaveProperty('05');
    key.clear();
    expect(full.getItem(PROGRESS_KEY)).toBeNull();
    expect(key.read()).toEqual({ solves: {}, pending: null, declined: {} });
    // The nearest case: a storage that takes writes is cleared too, and stays usable.
    const ok = memoryStorage();
    const okKey = localKey(fakeWindow(ok));
    okKey.update((k) => ({ ...k, solves: { '03': { lines: 1, tries: 1 } } }));
    okKey.clear();
    expect(ok.getItem(PROGRESS_KEY)).toBeNull();
    okKey.update((k) => ({ ...k, solves: { '04': { lines: 1, tries: 1 } } }));
    expect(ok.getItem(PROGRESS_KEY)).toBe('{"solves":{"04":{"lines":1,"tries":1}}}');
    // Another form: a storage blocked for every use clears the page's memory without throwing.
    const blockedKey = localKey(fakeWindow('blocked'));
    blockedKey.update((k) => ({ ...k, solves: { '06': { lines: 1, tries: 1 } } }));
    expect(() => blockedKey.clear()).not.toThrow();
    expect(blockedKey.read().solves).toEqual({});
  });

  it('tells a listener when another tab changes the key, and not for other keys; stops when asked', () => {
    const win = fakeWindow(memoryStorage());
    const store = browserStore(win);
    let calls = 0;
    const stop = store.subscribe(() => calls++);
    const fire = (key: string | null) => win.dispatchEvent(Object.assign(new Event('storage'), { key }));
    fire(PROGRESS_KEY);
    fire('hw-theme');
    fire(null);
    expect(calls).toBe(2);
    stop();
    fire(PROGRESS_KEY);
    expect(calls).toBe(2);
  });
});
