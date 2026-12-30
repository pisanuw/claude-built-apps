/** Progress on this device (AC-7, AC-14): reading what is stored, the state a level opens in, and the home marks. */
import { describe, expect, it } from 'vitest';
import { emptyProgress, firstOf, firstUnsolved, markTracked, openState, parseProgress, standingOf, withFirst, withLevelState, withSetting, type Progress } from '../src/core/progress';
import { LEVELS, WORLDS, solutionOf } from '../src/levels';
import { localStore, STORAGE_KEY } from '../src/lib/store';

const L1 = LEVELS[0];
const best1 = solutionOf(L1).optimum.answer;

describe('parseProgress', () => {
  it('starts afresh with nothing stored, and says so when what is stored cannot be read', () => {
    expect(parseProgress(null)).toEqual({ progress: emptyProgress(), unreadable: false });
    for (const bad of ['{', '"x"', 'null', '{"v":2,"levels":{},"tracked":[]}', '{"v":1,"levels":null,"tracked":[]}', '{"v":1,"levels":{}}'])
      expect(parseProgress(bad)).toEqual({ progress: emptyProgress(), unreadable: true });
  });

  it('keeps well-formed entries and drops broken ones', () => {
    const text = JSON.stringify({
      v: 1,
      levels: {
        'w1-01': { key: L1.key, breaks: [5, 9], moves: 4, history: [[5], 'x'], best: { key: L1.key, answer: [5], total: 3 } },
        'w1-02': { key: 'k', breaks: 'nope', moves: 1 },
        'w1-03': { key: 'k', breaks: [1], moves: -1 },
        'w1-04': { key: 'k', breaks: [1], moves: 2, best: { key: 'k', answer: 'x', total: 1 } },
      },
      tracked: ['level_start:w1-01', 7],
    });
    const { progress } = parseProgress(text);
    expect(Object.keys(progress.levels)).toEqual(['w1-01', 'w1-04']);
    expect(progress.levels['w1-01'].history).toEqual([[5]]);
    expect(progress.levels['w1-04'].best).toBeUndefined();
    expect(progress.tracked).toEqual(['level_start:w1-01']);
  });
});

describe('openState and standingOf (AC-14)', () => {
  it('opens with the stored breaks and moves, and drops breaks that no longer fit the level', () => {
    expect(openState(L1, undefined)).toEqual({ breaks: [], moves: 0, history: [] });
    expect(openState(L1, { key: L1.key, breaks: [5, 9], moves: 7, history: [[5]] })).toEqual({ breaks: [5, 9], moves: 7, history: [[5]] });
    expect(openState(L1, { key: 'w1-01.00000000', breaks: [5, 9], moves: 7, history: [[5]] })).toEqual({ breaks: [5, 9], moves: 7, history: [] });
    expect(openState(L1, { key: 'w1-01.00000000', breaks: [5, 99], moves: 7, history: [] })).toEqual({ breaks: [], moves: 7, history: [] });
  });

  it('shows a best under the current key with its mark, rescores one under an old key, or says the level has changed', () => {
    expect(standingOf(L1, undefined)).toEqual({ kind: 'none' });
    const sol = solutionOf(L1);
    expect(standingOf(L1, { key: L1.key, breaks: [], moves: 1, history: [], best: { key: L1.key, answer: best1, total: sol.optimum.total } })).toEqual({ kind: 'solved', total: sol.optimum.total, mark: 'optimal' });
    // an old key whose answer is still allowed: scored again on the current level (the stored total is not trusted)
    expect(standingOf(L1, { key: 'w1-01.00000000', breaks: [], moves: 1, history: [], best: { key: 'w1-01.00000000', answer: sol.greedyAnswer, total: 1 } })).toEqual({ kind: 'solved', total: sol.greedyTotal, mark: 'set' });
    // an old key whose answer is not allowed here any more
    expect(standingOf(L1, { key: 'w1-01.00000000', breaks: [], moves: 1, history: [], best: { key: 'w1-01.00000000', answer: [1], total: 0 } })).toEqual({ kind: 'changed' });
    expect(standingOf(L1, { key: 'w1-01.00000000', breaks: [], moves: 1, history: [], best: { key: 'w1-01.00000000', answer: [500], total: 0 } })).toEqual({ kind: 'changed' });
  });

  it('keeps the best setting, replaces a worse or stale one, and finds the first unsolved level', () => {
    const sol = solutionOf(L1);
    let p: Progress = emptyProgress();
    expect(firstUnsolved(WORLDS, p)?.id).toBe('w1-01');
    p = withSetting(p, L1, sol.greedyAnswer, sol.greedyTotal);
    expect(p.levels['w1-01'].best?.total).toBe(sol.greedyTotal);
    p = withSetting(p, L1, best1, sol.optimum.total);
    expect(p.levels['w1-01'].best?.total).toBe(sol.optimum.total);
    p = withSetting(p, L1, sol.greedyAnswer, sol.greedyTotal);
    expect(p.levels['w1-01'].best?.answer).toEqual(best1);
    expect(firstUnsolved(WORLDS, p)?.id).toBe('w1-02');
    p = withLevelState(p, L1, { breaks: [3], moves: 9, history: [[]] });
    expect(p.levels['w1-01']).toMatchObject({ breaks: [3], moves: 9, best: { answer: best1 } });
    const stale: Progress = { ...p, levels: { ...p.levels, 'w1-01': { ...p.levels['w1-01'], best: { key: 'old', answer: [1], total: 0 } } } };
    expect(withSetting(stale, L1, sol.greedyAnswer, sol.greedyTotal).levels['w1-01'].best?.key).toBe(L1.key);
    let all = p;
    for (const l of LEVELS) all = withSetting(all, l, solutionOf(l).optimum.answer, solutionOf(l).optimum.total);
    expect(firstUnsolved(WORLDS, all)).toBeNull();
  });

  it('tracks an event once', () => {
    const p = markTracked(emptyProgress(), 'level_start:w1-01');
    expect(p?.tracked).toEqual(['level_start:w1-01']);
    expect(markTracked(p as Progress, 'level_start:w1-01')).toBeNull();
  });
});

describe('localStore (AC-7)', () => {
  const fake = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), map: m } as unknown as Storage & { map: Map<string, string> };
  };

  it('saves and loads through localStorage', () => {
    const s = fake();
    const store = localStore(() => s);
    const p = withLevelState(emptyProgress(), L1, { breaks: [5], moves: 2, history: [] });
    store.save(p);
    expect(JSON.parse((s as unknown as { map: Map<string, string> }).map.get(STORAGE_KEY) ?? '')).toEqual(p);
    expect(localStore(() => s).load().progress).toEqual(p);
  });

  it('update applies a change to what is stored now, not to an earlier copy, and null writes nothing (R1a.1-1)', () => {
    const s = fake();
    const one = localStore(() => s);
    const two = localStore(() => s);
    one.load(); // loaded before two writes
    two.update((p) => withLevelState(p, L1, { breaks: [5], moves: 1, history: [] }));
    const after = one.update((p) => ({ ...p, tracked: [...p.tracked, 'level_start:w1-01'] }));
    expect(after.levels['w1-01'].breaks).toEqual([5]);
    expect(two.load().progress).toEqual(after);
    const before = s.getItem(STORAGE_KEY);
    expect(one.update(() => null)).toEqual(after);
    expect(s.getItem(STORAGE_KEY)).toBe(before);
  });

  it('keeps playing in memory when storage throws or is missing', () => {
    const throwing = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } } as unknown as Storage;
    const store = localStore(() => throwing);
    expect(store.load()).toEqual({ progress: emptyProgress(), unreadable: false });
    const p = withLevelState(emptyProgress(), L1, { breaks: [5], moves: 2, history: [] });
    store.save(p);
    expect(store.load().progress).toEqual(p);
    const none = localStore(() => null);
    none.save(p);
    expect(none.load().progress).toEqual(p);
  });
});

describe('the first answer (AC-15)', () => {
  const L = LEVELS[0];
  const pending = { key: L.key, answer: [5, 9, 15, 21, 26], moves: 5, state: 'pending' as const };

  it('is set once per level key, keeps another tab’s first, moves forward from pending and never back', () => {
    // a state from the server never creates a first answer (R1b.1-2): with none stored, nothing changes
    const none = emptyProgress();
    expect(withFirst(none, L, { ...pending, state: 'recorded' })).toBe(none);
    expect(withFirst(none, L, { ...pending, state: 'refused', code: 'limit' })).toBe(none);
    const p1 = withFirst(emptyProgress(), L, pending);
    expect(firstOf(L, p1.levels[L.id])).toEqual(pending);
    expect(withFirst(p1, L, { ...pending, answer: [5, 9] })).toBe(p1); // another answer: the first stays
    expect(withFirst(p1, L, { ...pending, moves: 9 })).toBe(p1);
    const rec = withFirst(p1, L, { ...pending, state: 'recorded' });
    expect(firstOf(L, rec.levels[L.id])?.state).toBe('recorded');
    expect(withFirst(rec, L, pending)).toBe(rec); // never back to pending
    const refused = withFirst(p1, L, { ...pending, state: 'refused', code: 'full' });
    expect(firstOf(L, refused.levels[L.id])).toMatchObject({ state: 'refused', code: 'full' });
    // a level state written later keeps it; one under an old key does not count
    const later = withLevelState(rec, L, { breaks: [3], moves: 9, history: [] });
    expect(firstOf(L, later.levels[L.id])?.state).toBe('recorded');
    expect(firstOf(L, { ...later.levels[L.id], first: { ...pending, key: 'w1-01.00000000' } })).toBeUndefined();
    expect(withSetting(later, L, [5, 9, 15, 21, 26], 85).levels[L.id].first?.state).toBe('recorded');
  });

  it('is read back from storage only in its own shape', () => {
    const text = (first: unknown) => JSON.stringify({ v: 1, levels: { [L.id]: { key: L.key, breaks: [], moves: 0, history: [], first } }, tracked: [] });
    expect(parseProgress(text({ ...pending, code: 'x' })).progress.levels[L.id].first).toEqual({ ...pending, code: 'x' });
    for (const bad of [{ ...pending, state: 'sent' }, { ...pending, answer: 'x' }, { ...pending, moves: 1.5 }, { ...pending, key: 3 }, 'x'])
      expect(parseProgress(text(bad)).progress.levels[L.id].first).toBeUndefined();
  });
});
