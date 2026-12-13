/** D-29: the setup page's plan of writes on season_puzzles (AC-21, AC-22), and the order of position updates. */
import { describe, expect, it } from 'vitest';
import { planMoves, planSeason } from '../src/core/plan';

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
