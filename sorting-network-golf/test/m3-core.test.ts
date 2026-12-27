// Milestone 3's pure modules: idle comparators (AC-24), Remove and Undo (AC-23),
// bests and the scorecard (AC-25), saved progress (AC-26, AC-27) and Reset (AC-28).
import { describe, expect, it } from 'vitest';
import { HOLES, OPENING_HOLE } from '../src/core/course';
import { Game } from '../src/core/game';
import { idleComparators, runMask, sorts, type Network } from '../src/core/network';
import {
  MAX_STORED_LENGTH,
  ProgressStore,
  STORAGE_KEY,
  decodePairs,
  decodeProgress,
  encodePairs,
  encodeProgress,
  type Progress,
  type StorageLike,
} from '../src/core/progress';
import { scorecard } from '../src/core/scorecard';
import { announcement, comparatorRow, removeLabel, totalsLine } from '../src/core/words';
import { FIXTURES, bubble, pairs, seeded } from './helpers';

const show = (net: Network) => net.map(([a, b]) => `${a + 1}${b + 1}`).join(' ');
const play = (g: Game, text: string) => {
  for (const [a, b] of pairs(text)) g.add(a, b);
};

describe('comparators that do nothing (AC-24)', () => {
  it('for 4 wires, the second of 12 12 is marked', () => {
    expect(idleComparators(pairs('12 12'), 4)).toEqual([false, true]);
  });

  it('in 12 34 13 24 12 23 (sorted, Bogey) the fifth is marked, and removing it leaves the hole sorted at par', () => {
    const net = pairs('12 34 13 24 12 23');
    expect(sorts(net, 4)).toBe(true);
    expect(idleComparators(net, 4)).toEqual([false, false, false, false, true, false]);
    const g = new Game();
    g.setHole(3);
    play(g, '12 34 13 24 12 23');
    expect(g.solved).toBe(true);
    expect(g.remove(4)).toEqual([0, 1]);
    expect(show(g.network)).toBe('12 34 13 24 23');
    expect(g.solved).toBe(true);
    expect(g.network.length).toBe(HOLES[2].par);
  });

  it('no comparator of a fixture network or of bubble sort is marked (section 4: bubble sort on 5 wires has none)', () => {
    for (const [n, text] of Object.entries(FIXTURES)) expect(idleComparators(pairs(text), Number(n)).every((x) => !x)).toBe(true);
    expect(idleComparators(bubble(5), 5).every((x) => !x)).toBe(true);
  });

  it('agrees with the definition on random networks: idle exactly when it swaps on no input after the comparators before it', () => {
    const r = seeded(7);
    for (let t = 0; t < 200; t++) {
      const n = 2 + Math.floor(r() * 5);
      const net = Array.from({ length: Math.floor(r() * 12) }, () => {
        const a = Math.floor(r() * (n - 1));
        return [a, a + 1 + Math.floor(r() * (n - 1 - a))] as const;
      });
      const idle = idleComparators(net, n);
      net.forEach(([a, b], j) => {
        let swaps = false;
        for (let m = 0; m < 1 << n; m++) {
          const v = runMask(net.slice(0, j), m, n);
          if ((v >> (n - 1 - a)) & 1 && !((v >> (n - 1 - b)) & 1)) swaps = true;
        }
        expect(idle[j]).toBe(!swaps);
      });
    }
  });
});

describe('Remove and Undo (AC-23)', () => {
  it('removes any one comparator, the middle included, and re-checks at once', () => {
    const g = new Game();
    g.setHole(3);
    play(g, '12 34 13 24 23');
    expect(g.solved).toBe(true);
    expect(g.remove(2)).toEqual([0, 2]);
    expect(show(g.network)).toBe('12 34 24 23');
    expect(g.solved).toBe(false);
    expect(g.traced).not.toBeNull();
  });

  it('Undo puts a removed comparator back in its place, one change per press', () => {
    const g = new Game();
    g.setHole(3);
    play(g, '12 34 13');
    g.remove(0);
    g.remove(1);
    expect(show(g.network)).toBe('34');
    expect(g.undo()).toEqual({ kind: 'remove', index: 1, comparator: [0, 2] });
    expect(show(g.network)).toBe('34 13');
    expect(g.undo()).toEqual({ kind: 'remove', index: 0, comparator: [0, 1] });
    expect(show(g.network)).toBe('12 34 13');
    // Then the adds, last first.
    g.undo();
    expect(show(g.network)).toBe('12 34');
  });

  it('adds, a Clear and removals mix in one history', () => {
    const g = new Game();
    g.setHole(3);
    play(g, '12 34');
    g.clear();
    play(g, '13');
    g.remove(0);
    expect(show(g.network)).toBe('');
    g.undo();
    expect(show(g.network)).toBe('13');
    g.undo();
    expect(show(g.network)).toBe('');
    g.undo();
    expect(show(g.network)).toBe('12 34');
  });

  it('refuses an index outside the network and clears the choice and the notice', () => {
    const g = new Game();
    g.setHole(3);
    play(g, '12');
    g.press(2);
    expect(g.remove(5)).toBeNull();
    expect(g.remove(-1)).toBeNull();
    expect(g.remove(0.5)).toBeNull();
    expect(g.chosen).toBeNull();
    expect(show(g.network)).toBe('12');
    expect(g.canUndo).toBe(true);
    g.undo();
    expect(g.canUndo).toBe(false);
  });

  it('a hole that sorts may lose a comparator (only adding is refused there)', () => {
    const g = new Game();
    g.setHole(1);
    play(g, '12');
    expect(g.remove(0)).toEqual([0, 1]);
    expect(g.solved).toBe(false);
  });
});

describe('bests (AC-25)', () => {
  it('a hole that sorts keeps the fewest strokes; a longer solve, Clear and Undo do not change it', () => {
    const g = new Game();
    g.setHole(3);
    expect(g.best(3)).toBeNull();
    play(g, `12 ${FIXTURES[4]}`);
    expect(g.best(3)?.length).toBe(6);
    g.clear();
    expect(g.best(3)?.length).toBe(6);
    play(g, FIXTURES[4]);
    expect(g.best(3)?.length).toBe(5);
    g.clear();
    play(g, `12 12 ${FIXTURES[4]}`);
    expect(show(g.best(3)!)).toBe('12 34 13 24 23');
    expect(g.best(4)).toBeNull();
    expect(g.best(9)).toBeNull();
  });

  it('a later solve with as many strokes keeps the first best network (the one M4\'s card will show)', () => {
    const g = new Game();
    g.setHole(3);
    play(g, FIXTURES[4]);
    g.clear();
    play(g, '34 12 24 13 23');
    expect(g.solved).toBe(true);
    expect(show(g.best(3)!)).toBe('12 34 13 24 23');
  });

  it('adoptBests takes another tab\'s best only when it has strictly fewer strokes (R3.1-2)', () => {
    const g = new Game();
    g.setHole(3);
    play(g, `12 ${FIXTURES[4]}`);
    const other = (best: string | null): Progress => ({ last: 3, holes: HOLES.map((h) => ({ network: [], best: h.number === 3 && best ? pairs(best) : null })) });
    expect(g.adoptBests(other(`12 12 ${FIXTURES[4]}`))).toBe(false);
    expect(g.best(3)?.length).toBe(6);
    expect(g.adoptBests(other(`34 ${FIXTURES[4]}`))).toBe(false);
    expect(show(g.best(3)!)).toBe(`12 ${FIXTURES[4]}`);
    expect(g.adoptBests(other(null))).toBe(false);
    expect(g.best(3)?.length).toBe(6);
    expect(g.adoptBests(other(FIXTURES[4]))).toBe(true);
    expect(g.best(3)?.length).toBe(5);
    // A hole with no best here takes the other's.
    expect(g.best(1)).toBeNull();
  });

  it('removing an idle comparator from a sorted network makes a new best', () => {
    const g = new Game();
    g.setHole(3);
    play(g, '12 34 13 24 12 23');
    expect(g.best(3)?.length).toBe(6);
    g.remove(4);
    expect(g.best(3)?.length).toBe(5);
  });

  it('the scorecard: each hole, "-" until solved, and the totals', () => {
    const g = new Game();
    let card = scorecard((h) => g.best(h));
    expect(card.solved).toBe(0);
    expect(card.rows.map((r) => [r.hole, r.wires, r.par, r.best, r.over])).toEqual(HOLES.map((h) => [h.number, h.wires, h.par, null, null]));
    g.setHole(1);
    play(g, '12');
    g.setHole(4);
    play(g, show(bubble(5)));
    card = scorecard((h) => g.best(h));
    expect(card.rows[0]).toEqual({ hole: 1, wires: 2, par: 1, best: 1, over: 0 });
    expect(card.rows[3]).toEqual({ hole: 4, wires: 5, par: 9, best: 10, over: 1 });
    expect(card.solved).toBe(2);
    expect(card.over).toBe(1);
  });

  it('the totals read "n of 7 holes, k over par", and "at par" with none over', () => {
    expect(totalsLine(2, 7, 3)).toBe('2 of 7 holes, 3 over par');
    expect(totalsLine(1, 7, 0)).toBe('1 of 7 holes, at par');
  });
});

describe('the words of milestone 3', () => {
  it('a list row, its Remove button, and the live region for a comparator put back (S3-3 (d))', () => {
    expect(comparatorRow(0, 0, 2)).toBe('1. wires 1 and 3');
    expect(removeLabel(1, 1, 3)).toBe('Remove comparator 2, wires 2 and 4');
    const r = { failing: 9, total: 16, strokes: 2, par: 5 };
    expect(announcement({ kind: 'put-back', a: 0, b: 2 }, r)).toBe('Comparator 1-3 put back. 9 of 16 inputs still come out wrong.');
    expect(announcement({ kind: 'put-back', a: 1, b: 2 }, { failing: 0, total: 16, strokes: 5, par: 5 })).toBe('Comparator 2-3 put back. Sorted in 5 strokes. Par.');
  });
});

describe('saved progress (AC-26)', () => {
  const progress = (last: number | null, entries: Record<number, [string, string | null]>): Progress => ({
    last,
    holes: HOLES.map((h) => {
      const e = entries[h.number];
      return { network: e ? pairs(e[0]) : [], best: e?.[1] ? pairs(e[1]) : null };
    }),
  });

  it('pairs are written as wire digits from 1, and read back', () => {
    expect(encodePairs(pairs('12 34 13'))).toBe('123413');
    expect(decodePairs('123413', 4)).toEqual({ network: pairs('12 34 13'), dropped: false });
  });

  it('round-trips the networks, the bests and the hole last played', () => {
    const p = progress(5, { 3: ['12 34', FIXTURES[4]], 5: ['16', null] });
    const text = encodeProgress(p);
    expect(JSON.parse(text)).toEqual({ version: 1, last: 5, holes: { '3': { network: '1234', best: '1234132423' }, '5': { network: '16' } } });
    expect(decodeProgress(text)).toEqual({ kind: 'ok', progress: p });
  });

  it('a stored comparator outside its hole\'s wires is dropped, the others kept in order', () => {
    // Hole 3 has 4 wires: 15 (wire 5), 21 (a > b), 11 (a wire to itself), 01 (wire 0), x2, and an odd last digit.
    const text = JSON.stringify({ version: 1, last: 3, holes: { '3': { network: '121521113401x23' } } });
    const got = decodeProgress(text);
    expect(got.kind).toBe('ok');
    if (got.kind === 'ok') expect(show(got.progress.holes[2].network)).toBe('12 34');
    // The nearest case the reading gets right: every pair inside the wires is kept.
    expect(decodePairs('1234', 4)).toEqual({ network: pairs('12 34'), dropped: false });
  });

  it('keeps at most 40 comparators of a stored network', () => {
    const got = decodePairs('12'.repeat(45), 4);
    expect(got.network).toHaveLength(40);
    expect(got.dropped).toBe(true);
  });

  it('a stored best that does not sort is dropped, and one with a comparator outside the wires too', () => {
    for (const best of ['12', '1234132415', '12341324235']) {
      const got = decodeProgress(JSON.stringify({ version: 1, holes: { '3': { network: '12', best } } }));
      expect(got.kind).toBe('ok');
      if (got.kind === 'ok') {
        expect(got.progress.holes[2].best).toBeNull();
        expect(show(got.progress.holes[2].network)).toBe('12');
      }
    }
    // The nearest case: a best that sorts is kept.
    const ok = decodeProgress(JSON.stringify({ version: 1, holes: { '3': { network: '', best: '1234132423' } } }));
    expect(ok.kind === 'ok' && show(ok.progress.holes[2].best!)).toBe('12 34 13 24 23');
  });

  it('forgets a hole last played outside 1 to 7, and ignores holes it does not know', () => {
    for (const last of [0, 8, 2.5, null]) {
      const got = decodeProgress(JSON.stringify({ version: 1, last, holes: { '9': { network: '12' } } }));
      expect(got).toEqual({ kind: 'ok', progress: { last: null, holes: HOLES.map(() => ({ network: [], best: null })) } });
    }
  });

  it('a first visit is empty; an unreadable value is said so (AC-27)', () => {
    expect(decodeProgress(null)).toEqual({ kind: 'empty' });
    for (const text of [
      '',
      '{',
      'null',
      '[]',
      '"x"',
      '{"version":2}',
      '{"holes":{}}',
      '{"version":1,"last":"3"}',
      '{"version":1,"holes":[]}',
      '{"version":1,"holes":{"3":"1234"}}',
      '{"version":1,"holes":{"3":{"network":[1,2]}}}',
      '{"version":1,"holes":{"3":{"network":"12","best":5}}}',
      '{"version":1,"epoch":7,"holes":{}}',
      ' '.repeat(MAX_STORED_LENGTH + 1),
      // A readable value one character over the cap is not parsed.
      JSON.stringify({ version: 1, last: 3, holes: {} }).padEnd(MAX_STORED_LENGTH + 1, ' '),
    ]) {
      expect(decodeProgress(text), text.slice(0, 40)).toEqual({ kind: 'unreadable' });
    }
    // At the cap, a readable value is still read.
    const big = JSON.stringify({ version: 1, last: 3, holes: {} });
    expect(decodeProgress(big.padEnd(MAX_STORED_LENGTH, ' ')).kind).toBe('ok');
  });

  it('reading is linear in the stored value\'s size: a value at the cap reads in about the same time per character as one a tenth of it', () => {
    const value = (len: number) => JSON.stringify({ version: 1, holes: { '7': { network: '12'.repeat(Math.floor((len - 60) / 2)) } } });
    // The same number of characters read in all: ten small values for each large one.
    const cost = (text: string, reps: number) => {
      const t0 = performance.now();
      for (let i = 0; i < reps; i++) decodeProgress(text);
      return performance.now() - t0;
    };
    const small = value(MAX_STORED_LENGTH / 10);
    const large = value(MAX_STORED_LENGTH);
    expect(large.length).toBeLessThanOrEqual(MAX_STORED_LENGTH);
    expect(decodeProgress(large).kind).toBe('ok');
    cost(large, 50);
    cost(small, 500);
    // A linear reading takes about as long for both; a quadratic one would take ten times as long for the large.
    expect(cost(large, 300) / cost(small, 3000)).toBeLessThan(4);
  });

  it('Game.restore puts the networks, bests and last hole back; the stored comparators count as added in order', () => {
    const g = new Game(seeded(2));
    g.restore(progress(5, { 3: ['12 34', FIXTURES[4]], 5: ['16', null] }));
    expect(g.hole.number).toBe(5);
    expect(show(g.network)).toBe('16');
    expect(show(g.best(3)!)).toBe('12 34 13 24 23');
    g.setHole(3);
    expect(show(g.network)).toBe('12 34');
    g.undo();
    expect(show(g.network)).toBe('12');
    g.undo();
    expect(g.canUndo).toBe(false);
  });

  it('a restored network that sorts with fewer strokes than the stored best becomes the best; no last hole opens hole 3', () => {
    const g = new Game();
    g.restore(progress(null, { 3: [FIXTURES[4], `12 ${FIXTURES[4]}`] }));
    expect(g.hole.number).toBe(OPENING_HOLE);
    expect(g.best(3)?.length).toBe(5);
    expect(g.solved).toBe(true);
  });

  it('snapshot is what restore reads', () => {
    const g = new Game();
    g.setHole(2);
    play(g, FIXTURES[3]);
    g.setHole(6);
    play(g, '12');
    const read = decodeProgress(encodeProgress(g.snapshot()));
    expect(read.kind).toBe('ok');
    const h = new Game();
    if (read.kind === 'ok') h.restore(read.progress);
    expect(h.hole.number).toBe(6);
    expect(show(h.network)).toBe('12');
    expect(show(h.best(2)!)).toBe(FIXTURES[3]);
  });
});

describe('Reset (AC-28)', () => {
  it('empties every hole, every best and the history, and opens the opening hole', () => {
    const g = new Game();
    g.setHole(1);
    play(g, '12');
    g.setHole(5);
    play(g, '12 34');
    g.press(0);
    g.reset();
    expect(g.hole.number).toBe(OPENING_HOLE);
    expect(g.chosen).toBeNull();
    for (const h of HOLES) {
      g.setHole(h.number);
      expect(g.network).toHaveLength(0);
      expect(g.best(h.number)).toBeNull();
      expect(g.canUndo).toBe(false);
    }
  });
});

describe('the store (AC-26, AC-27, AC-28)', () => {
  const memory = () => {
    const m = new Map<string, string>();
    const s: StorageLike = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
    return { m, s };
  };

  it('saves under sng.progress.v1, loads it back and removes it', () => {
    const { m, s } = memory();
    const store = new ProgressStore(() => s);
    expect(store.load()).toEqual({ kind: 'empty' });
    const g = new Game();
    play(g, '12');
    const written = store.save({ ...g.snapshot(), epoch: 'e1' });
    expect(written).toBe(m.get(STORAGE_KEY));
    expect(store.read()).toBe(written);
    expect(JSON.parse(written!).epoch).toBe('e1');
    expect(store.load()).toMatchObject({ kind: 'ok', progress: { epoch: 'e1' } });
    expect([...m.keys()]).toEqual([STORAGE_KEY]);
    expect(store.load().kind).toBe('ok');
    expect(store.remove()).toBe(true);
    expect(m.size).toBe(0);
    expect(store.failing).toBe(false);
  });

  it('storage that throws, on reading the storage itself or on each call, is caught and said', () => {
    const blocked = new ProgressStore(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    expect(blocked.load()).toEqual({ kind: 'empty' });
    expect(blocked.failing).toBe(true);
    expect(blocked.save(new Game().snapshot())).toBeNull();
    expect(blocked.read()).toBeNull();
    expect(blocked.remove()).toBe(false);

    // Reading works, writing throws (a full store): failing from the first save.
    const { s } = memory();
    let quota = true;
    const full = new ProgressStore(() => ({
      ...s,
      setItem: (k: string, v: string) => {
        if (quota) throw new DOMException('full', 'QuotaExceededError');
        s.setItem(k, v);
      },
    }));
    expect(full.load()).toEqual({ kind: 'empty' });
    expect(full.failing).toBe(false);
    expect(full.save(new Game().snapshot())).toBeNull();
    expect(full.failing).toBe(true);
    // R4.2-1: a read that works says nothing about the writes, so it does not clear it.
    full.load();
    expect([full.readFailing, full.writeFailing, full.failing]).toEqual([false, true, true]);
    // A write that works again clears it.
    quota = false;
    expect(full.save(new Game().snapshot())).not.toBeNull();
    expect(full.failing).toBe(false);
    // A removal is a write too: one that throws says so, one that works clears it.
    let removable = false;
    const stuck = new ProgressStore(() => ({
      ...s,
      removeItem: (k: string) => {
        if (!removable) throw new DOMException('denied', 'SecurityError');
        s.removeItem(k);
      },
    }));
    expect(stuck.remove()).toBe(false);
    expect([stuck.readFailing, stuck.writeFailing]).toEqual([false, true]);
    removable = true;
    expect(stuck.remove()).toBe(true);
    expect(stuck.failing).toBe(false);
  });
});
