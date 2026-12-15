/** D-29: the setup page's plan of writes on season_puzzles (AC-21, AC-22), and the order of position updates. */
import { describe, expect, it } from 'vitest';
import { forwardSlots, placeAfterOpened, planMoves, planSeason } from '../src/core/plan';

describe('planSeason', () => {
  it('keeps picked rows, gives dropped rows to newly picked puzzles, removes and adds the rest', () => {
    const rows = [
      { id: 'a', position: 1, puzzle_key: 'p01' },
      { id: 'b', position: 2, puzzle_key: 'p03' },
    ];
    expect(planSeason(rows, ['p01', 'p02', 'p03'])).toEqual({
      keep: [
        { id: 'a', key: 'p01', position: 1 },
        { id: 'b', key: 'p03', position: 3 },
      ],
      replace: [],
      remove: [],
      add: [{ key: 'p02', position: 2 }],
    });
    expect(planSeason(rows, ['p02'])).toEqual({ keep: [], replace: [{ id: 'a', from: 'p01', key: 'p02', position: 1 }], remove: ['b'], add: [] });
    expect(planSeason(rows, [])).toEqual({ keep: [], replace: [], remove: ['a', 'b'], add: [] });
    expect(planSeason([], ['p02', 'p03'])).toEqual({ keep: [], replace: [], remove: [], add: [{ key: 'p02', position: 1 }, { key: 'p03', position: 2 }] });
    expect(planSeason([{ id: 'u', position: 1, puzzle_key: null }], ['p01'])).toEqual({ keep: [], replace: [{ id: 'u', from: null, key: 'p01', position: 1 }], remove: [], add: [] });
  });
});

describe('planMoves', () => {
  const apply = (current: Map<string, number>, moves: [string, number][]) => {
    const where = new Map(current);
    for (const [id, pos] of moves) {
      expect([...where].filter(([other, p]) => other !== id && p === pos), `move ${id} to ${pos}`).toEqual([]);
      where.set(id, pos);
    }
    return where;
  };

  it('moves into free places first, and swaps through a free position', () => {
    const shift = new Map([['a', 1], ['b', 2]]);
    const shiftTo = new Map([['a', 2], ['b', 3]]);
    expect(planMoves(shift, shiftTo)).toEqual([['b', 3], ['a', 2]]);
    const swap = new Map([['a', 1], ['b', 2]]);
    const swapTo = new Map([['a', 2], ['b', 1]]);
    const moves = planMoves(swap, swapTo);
    expect(moves).toHaveLength(3);
    expect(apply(swap, moves)).toEqual(swapTo);
    expect(planMoves(swap, swap)).toEqual([]);
  });

  it('turns a full rotation of 29 rows, and gives up only when no position is free', () => {
    const cur = new Map(Array.from({ length: 29 }, (_, i) => [`r${i}`, i + 1] as [string, number]));
    const to = new Map(Array.from({ length: 29 }, (_, i) => [`r${i}`, ((i + 1) % 29) + 1] as [string, number]));
    expect(apply(cur, planMoves(cur, to))).toEqual(to);
    const full = new Map([['a', 1], ['b', 2]]);
    expect(() => planMoves(full, new Map([['a', 2], ['b', 1]]), 2)).toThrow(/no free position/);
  });
});

describe('forwardSlots and placeAfterOpened (reviews R3.1-5 and R3.2-2, D-72 as amended)', () => {
  const base = { tz: 'Europe/Madrid', firstOpen: '2026-01-05T09:00', cadence: 'daily' as const, windowHours: 24 };
  it('continues the schedule past 30 slots, at the same wall time, across a change of the clocks', () => {
    const after = Date.parse('2026-03-27T12:00:00Z'); // 81 days on; the clocks change on 29 March
    const s = forwardSlots(base, after, 3);
    expect(s.map((x) => x.open_at)).toEqual(['2026-03-28T08:00:00.000Z', '2026-03-29T07:00:00.000Z', '2026-03-30T07:00:00.000Z']);
    // The nearest case: before the first opening, the schedule from its start.
    expect(forwardSlots(base, Date.parse('2026-01-01T00:00:00Z'), 2).map((x) => x.open_at)).toEqual(['2026-01-05T08:00:00.000Z', '2026-01-06T08:00:00.000Z']);
    // Weekly, a year on; 30 slots asked at once.
    const weekly = forwardSlots({ ...base, cadence: 'weekly', windowHours: 168 }, Date.parse('2027-01-01T00:00:00Z'), 30);
    expect(weekly).toHaveLength(30);
    expect(weekly[0].open_at).toBe('2027-01-04T08:00:00.000Z');
    expect(forwardSlots({ ...base, firstOpen: 'not a time' }, 0, 2)).toEqual([]);
    expect(forwardSlots(base, 0, 0)).toEqual([]);
  });

  it('placeAfterOpened: opened puzzles stay, the rest follow; null when too few slots come back', () => {
    const plan = { keep: [{ id: 'a', key: 'p01', position: 1 }, { id: 'b', key: 'p02', position: 2 }], replace: [], remove: [], add: [{ key: 'p03', position: 3 }] };
    const now = Date.parse('2026-02-01T12:00:00Z');
    const stored = [{ id: 'a', open_at: '2026-02-01T08:00:00Z' }, { id: 'b', open_at: '2026-02-02T08:00:00Z' }];
    const placed = placeAfterOpened(plan, stored, (after, n) => forwardSlots(base, after, n), now);
    expect([...(placed ?? new Map()).entries()].map(([p, s]) => [p, s.open_at])).toEqual([[2, '2026-02-02T08:00:00.000Z'], [3, '2026-02-03T08:00:00.000Z']]);
    expect(placeAfterOpened(plan, stored, () => [], now)).toBeNull();
  });
});
