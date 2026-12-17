/** D-29: the setup page's plan of writes on season_puzzles (AC-21, AC-22), and the order of position updates. */
import { describe, expect, it } from 'vitest';
import { forwardSlots, isUploadToken, placeAfterOpened, planMoves, planSeason, slotAfterAll, tokenOf } from '../src/core/plan';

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
    // Milestone 5 (D-93): a row with no key is an organiser's own puzzle; it is never given to a library puzzle.
    expect(planSeason([{ id: 'u', position: 1, puzzle_key: null }], ['p01'])).toEqual({ keep: [], replace: [], remove: ['u'], add: [{ key: 'p01', position: 1 }] });
  });

  it('milestone 5: an own puzzle in the order as u-<id> is kept at its place, removed when left out, and never replaced', () => {
    const rows = [
      { id: 'a', position: 1, puzzle_key: 'p01' },
      { id: 'x', position: 2, puzzle_key: 'u-x' },
      { id: 'b', position: 3, puzzle_key: 'p03' },
    ];
    // Moved to the front, with the library puzzles after it.
    expect(planSeason(rows, ['u-x', 'p01', 'p03'])).toEqual({
      keep: [
        { id: 'a', key: 'p01', position: 2 },
        { id: 'x', key: 'u-x', position: 1 },
        { id: 'b', key: 'p03', position: 3 },
      ],
      replace: [],
      remove: [],
      add: [],
    });
    // Left out while a library puzzle is added: the own puzzle's row is removed, the new puzzle gets a row of its own.
    expect(planSeason(rows, ['p01', 'p03', 'p05'])).toEqual({
      keep: [
        { id: 'a', key: 'p01', position: 1 },
        { id: 'b', key: 'p03', position: 2 },
      ],
      replace: [],
      remove: ['x'],
      add: [{ key: 'p05', position: 3 }],
    });
    // The nearest case kept: a dropped library row still goes to a newly picked library puzzle.
    expect(planSeason(rows, ['p02', 'u-x', 'p03'])).toEqual({
      keep: [
        { id: 'x', key: 'u-x', position: 2 },
        { id: 'b', key: 'p03', position: 3 },
      ],
      replace: [{ id: 'a', from: 'p01', key: 'p02', position: 1 }],
      remove: [],
      add: [],
    });
    // A token for a row that does not exist adds nothing.
    expect(planSeason(rows, ['p01', 'u-gone', 'u-x', 'p03']).add).toEqual([]);
  });

  it('milestone 5: tokenOf names a library puzzle by its key and an own puzzle by u-<id>', () => {
    expect(tokenOf({ id: 'i1', kind: 'library', puzzle_key: 'p04' })).toBe('p04');
    expect(tokenOf({ id: 'i2', kind: 'upload', puzzle_key: null })).toBe('u-i2');
    expect(isUploadToken('u-i2')).toBe(true);
    expect(isUploadToken('p04')).toBe(false);
  });
});

describe('slotAfterAll (D-96)', () => {
  const sched = { tz: 'America/Los_Angeles', firstOpen: '2027-03-12T09:00', cadence: 'daily' as const, windowHours: 24 };
  it('gives the slot after every stored puzzle, and after now', () => {
    const now = Date.parse('2027-03-01T00:00:00Z');
    // Puzzles on 12 and 13 March: the next is 14 March, the day the clocks change, still at 09:00 wall time.
    const s = slotAfterAll(sched, [{ open_at: '2027-03-12T17:00:00Z' }, { open_at: '2027-03-13T17:00:00Z' }], now);
    expect(s).toEqual({ open_at: '2027-03-14T16:00:00.000Z', close_at: '2027-03-15T16:00:00.000Z' });
    // No puzzle: the first opening itself.
    expect(slotAfterAll(sched, [], now)?.open_at).toBe('2027-03-12T17:00:00.000Z');
    // A season whose puzzles have all passed: the first slot after now, not one in the past.
    const late = Date.parse('2027-04-02T20:00:00Z');
    expect(slotAfterAll(sched, [{ open_at: '2027-03-12T17:00:00Z' }], late)?.open_at).toBe('2027-04-03T16:00:00.000Z');
    // A stored time that does not parse is ignored; a schedule buildSchedule refuses gives none.
    expect(slotAfterAll(sched, [{ open_at: 'not a time' }], now)?.open_at).toBe('2027-03-12T17:00:00.000Z');
    expect(slotAfterAll({ ...sched, windowHours: 0 }, [], now)).toBeNull();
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

describe('review R4.1-6: why the setup tests take the expected slot from forwardSlots', () => {
  // The scene of those tests: puzzle 1 opened 25 hours ago, the next puzzle gets the slot after now. The old tests
  // expected now + 23 hours; the schedule keeps the wall time, so it is 22 or 24 hours on the days the clocks change.
  const nextAfter = (now: number) => {
    const first = new Date(now - 25 * 3_600_000).toISOString();
    const tz = 'America/Los_Angeles';
    const wall = new Intl.DateTimeFormat('sv-SE', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(first)).replace(' ', 'T');
    return (Date.parse(forwardSlots({ tz, firstOpen: wall, cadence: 'daily', windowHours: 24 }, now, 1)[0].open_at) - now) / 3_600_000;
  };
  it('is about 23 hours on an ordinary day, 22 on 13 March 2027 and 24 on 6 November 2027', () => {
    expect(Math.round(nextAfter(Date.parse('2026-12-16T20:00:00Z')))).toBe(23);
    expect(Math.round(nextAfter(Date.parse('2027-03-13T20:00:00Z')))).toBe(22);
    expect(Math.round(nextAfter(Date.parse('2027-11-06T20:00:00Z')))).toBe(24);
  });
});
