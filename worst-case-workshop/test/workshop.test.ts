/** The workshop's rules (src/core/workshop.ts): section 4's "Best" and "Load", AC-8's Undo and AC-9's best. */
import { describe, expect, it } from 'vitest';
import { organPipe, reversedCards, sortedCards } from '../src/core/arrangements';
import { countComparisons } from '../src/core/sort';
import { UNDO_LIMIT, bestOf, canUndo, change, initialState, pressReversed, pressShuffle, pressSorted, showBest, swap, undo } from '../src/core/workshop';

describe('the best (section 4)', () => {
  it('starts at the sorted cards, 68', () => {
    const s = initialState();
    expect(s.count).toBe(68);
    expect(s.best).toEqual({ count: 68, cards: sortedCards() });
    expect(canUndo(s)).toBe(false);
  });

  it('rises with a swap or a button, never with a load or Undo', () => {
    let s = initialState();
    s = pressReversed(s);
    expect(s.best.count).toBe(75);
    s = change(s, organPipe(20), 'load');
    expect(s.count).toBe(127);
    expect(s.best.count).toBe(75);
    s = undo(s);
    expect(s.cards).toEqual(reversedCards());
    expect(s.best.count).toBe(75);
    s = pressSorted(s);
    expect(s.best).toEqual({ count: 75, cards: reversedCards() });
  });

  it('counts a swap that makes the loaded arrangement again, because a swap made it', () => {
    let s = change(initialState(), organPipe(20), 'load');
    s = swap(s, 0, 1);
    expect(s.best.count).toBe(Math.max(68, countComparisons(s.cards)));
    s = swap(s, 0, 1);
    expect(s.cards).toEqual(organPipe(20));
    expect(s.best).toEqual({ count: 127, cards: organPipe(20) });
  });

  it('keeps the arrangement that reached a count first on a tie', () => {
    let s = initialState();
    s = swap(s, 0, 19); // 20, 2, ..., 19, 1
    const first = s.best;
    s = swap(s, 0, 19);
    s = swap(s, 0, 19);
    expect(s.best).toBe(first);
  });

  it('"Show it" loads the best without changing it, and Undo puts back what it replaced', () => {
    let s = pressReversed(initialState());
    s = pressSorted(s);
    s = showBest(s);
    expect(s.cards).toEqual(reversedCards());
    expect(s.best.count).toBe(75);
    s = undo(s);
    expect(s.cards).toEqual(sortedCards());
  });
});

describe('Undo (AC-8)', () => {
  it('goes back through the last 100 changes, then has nothing left', () => {
    let s = initialState();
    const seen: number[][] = [s.cards];
    for (let k = 0; k < UNDO_LIMIT + 20; k++) {
      s = swap(s, k % 19, 19);
      seen.push(s.cards);
    }
    expect(UNDO_LIMIT).toBeGreaterThanOrEqual(100);
    for (let k = 0; k < UNDO_LIMIT; k++) {
      expect(canUndo(s)).toBe(true);
      s = undo(s);
      expect(s.cards).toEqual(seen[seen.length - 2 - k]);
    }
    expect(canUndo(s)).toBe(false);
    expect(undo(s)).toBe(s);
  });

  it('a press that leaves the cards as they were changes nothing and adds no Undo step', () => {
    const s = initialState();
    expect(pressSorted(s)).toBe(s);
    expect(swap(s, 3, 3)).toBe(s);
    expect(swap(s, -1, 3)).toBe(s);
    expect(swap(s, 0, 20)).toBe(s);
    expect(showBest(s)).toBe(s);
  });

  it('Shuffle takes its numbers from the source it is given', () => {
    const s = pressShuffle(initialState(), () => 0);
    expect(s.cards).toEqual([...sortedCards().slice(1), 1]);
    expect(s.count).toBe(82);
    expect(s.best.count).toBe(82);
  });

  it('bestOf computes the count from the arrangement', () => {
    expect(bestOf(organPipe(20))).toEqual({ count: 127, cards: organPipe(20) });
  });
});
