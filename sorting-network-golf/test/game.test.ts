import { describe, expect, it } from 'vitest';
import { OPENING_HOLE } from '../src/core/course';
import { Game, NOTICE_LIMIT, NOTICE_SOLVED } from '../src/core/game';
import { countFailing } from '../src/core/network';
import { FIXTURES, pairs, seeded } from './helpers';

const show = (g: Game) => g.network.map(([a, b]) => `${a + 1}${b + 1}`).join(' ');
const play = (g: Game, text: string) => {
  for (const [a, b] of pairs(text)) g.add(a, b);
};

describe('the choice of a wire (AC-4)', () => {
  it('wire 1 then wire 3, or 3 then 1, adds 1-3 to the right of all others, one stroke each', () => {
    const g = new Game();
    g.setHole(3);
    play(g, '12');
    expect(g.press(0)).toEqual({ kind: 'chosen', wire: 0 });
    expect(g.chosen).toBe(0);
    expect(g.press(2)).toEqual({ kind: 'added', comparator: [0, 2], solved: false });
    expect(g.press(2)).toEqual({ kind: 'chosen', wire: 2 });
    g.press(0);
    expect(show(g)).toBe('12 13 13');
    expect(g.chosen).toBeNull();
  });

  it('pressing the chosen wire again clears the choice and adds nothing', () => {
    const g = new Game();
    g.setHole(3);
    g.press(1);
    expect(g.press(1)).toEqual({ kind: 'cleared' });
    expect(g.chosen).toBeNull();
    expect(g.network).toHaveLength(0);
  });

  it('Escape (cancelChoice), Undo, Clear and a change of hole clear the choice', () => {
    const g = new Game();
    g.setHole(3);
    g.press(0);
    expect(g.cancelChoice()).toBe(true);
    expect(g.chosen).toBeNull();
    expect(g.cancelChoice()).toBe(false);

    play(g, '12');
    g.press(2);
    g.undo();
    expect(g.chosen).toBeNull();

    play(g, '12');
    g.press(2);
    g.clear();
    expect(g.chosen).toBeNull();

    g.press(2);
    g.setHole(4);
    expect(g.chosen).toBeNull();
    g.setHole(3);
    expect(g.chosen).toBeNull();
    expect(g.network).toHaveLength(0);
  });

  it('ignores a wire outside the hole, and a comparator from a wire to itself', () => {
    const g = new Game();
    g.setHole(1);
    expect(g.press(2)).toEqual({ kind: 'ignored' });
    expect(g.press(-1)).toEqual({ kind: 'ignored' });
    expect(g.add(0, 0)).toEqual({ kind: 'ignored' });
    expect(g.add(0, 5)).toEqual({ kind: 'ignored' });
    expect(g.network).toHaveLength(0);
  });

  it('a drag adds the comparator with its wires in order', () => {
    const g = new Game();
    g.setHole(3);
    expect(g.add(3, 1)).toEqual({ kind: 'added', comparator: [1, 3], solved: false });
  });
});

describe('Undo and Clear (AC-6, S3-1)', () => {
  it('Undo removes the last comparator added', () => {
    const g = new Game();
    g.setHole(3);
    play(g, '12 34 13');
    expect(g.undo()).toEqual({ kind: 'add' });
    expect(show(g)).toBe('12 34');
  });

  it('Clear removes them all; it is disabled with no comparator, and Undo with no change to reverse', () => {
    const g = new Game();
    g.setHole(3);
    expect(g.canClear).toBe(false);
    expect(g.canUndo).toBe(false);
    expect(g.clear()).toBe(false);
    expect(g.undo()).toBeNull();
    play(g, '12 34');
    expect(g.canClear).toBe(true);
    expect(g.canUndo).toBe(true);
    expect(g.clear()).toBe(true);
    expect(g.network).toHaveLength(0);
    expect(g.canClear).toBe(false);
  });

  it('add, add, Clear, Undo gives back both comparators in order, as one change', () => {
    const g = new Game();
    g.setHole(3);
    play(g, '13 24');
    g.clear();
    expect(g.canUndo).toBe(true);
    g.undo();
    expect(show(g)).toBe('13 24');
    // Then each Undo reverses one add, and nothing is left to reverse.
    g.undo();
    expect(show(g)).toBe('13');
    g.undo();
    expect(show(g)).toBe('');
    expect(g.canUndo).toBe(false);
  });

  it('Clear and Undo on a solved hole gives it back sorted', () => {
    const g = new Game();
    g.setHole(3);
    play(g, FIXTURES[4]);
    expect(g.solved).toBe(true);
    g.clear();
    expect(g.solved).toBe(false);
    g.undo();
    expect(g.solved).toBe(true);
    expect(show(g)).toBe(FIXTURES[4]);
  });

  it('a Clear after another Clear-and-Undo keeps the history in order', () => {
    const g = new Game();
    g.setHole(3);
    play(g, '12');
    g.clear();
    play(g, '34');
    g.clear();
    g.undo();
    expect(show(g)).toBe('34');
    g.undo();
    expect(show(g)).toBe('');
    g.undo();
    expect(show(g)).toBe('12');
  });
});

describe('solving (AC-7, AC-8)', () => {
  it('on hole 3 the failing count goes 11, 10, 9, 7, 4 and then the hole sorts', () => {
    const g = new Game();
    g.setHole(3);
    const counts = [countFailing(g.network, 4)];
    for (const [a, b] of pairs(FIXTURES[4])) {
      g.add(a, b);
      counts.push(countFailing(g.network, 4));
    }
    expect(counts).toEqual([11, 10, 9, 7, 4, 0]);
    expect(g.solved).toBe(true);
    expect(g.isSolved(3)).toBe(true);
    expect(g.isSolved(2)).toBe(false);
    expect(g.traced).toBeNull();
  });

  it('a hole that sorts takes no comparator, and says why', () => {
    const g = new Game();
    g.setHole(1);
    expect(g.add(0, 1)).toEqual({ kind: 'added', comparator: [0, 1], solved: true });
    expect(g.press(0)).toEqual({ kind: 'blocked', reason: 'solved' });
    expect(g.chosen).toBeNull();
    expect(g.notice).toBe(NOTICE_SOLVED);
    expect(NOTICE_SOLVED).toBe('This hole sorts. Undo or Clear to keep playing.');
    expect(g.add(0, 1)).toEqual({ kind: 'blocked', reason: 'solved' });
    expect(g.network).toHaveLength(1);
    // Undo opens the hole again and the message goes.
    g.undo();
    expect(g.notice).toBeNull();
    expect(g.press(0)).toEqual({ kind: 'chosen', wire: 0 });
  });
});

describe('the limit (AC-9)', () => {
  it('40 comparators on a hole that does not sort: the 41st is not added', () => {
    const g = new Game();
    g.setHole(7);
    for (let i = 0; i < 40; i++) g.add(0, 1);
    expect(g.solved).toBe(false);
    expect(g.network).toHaveLength(40);
    expect(g.add(0, 1)).toEqual({ kind: 'blocked', reason: 'limit' });
    expect(g.press(3)).toEqual({ kind: 'blocked', reason: 'limit' });
    expect(g.network).toHaveLength(40);
    expect(g.notice).toBe(NOTICE_LIMIT);
    expect(NOTICE_LIMIT).toBe('40 comparators is the limit on a hole. Undo or Clear.');
    // The 39th still allows a 40th.
    g.undo();
    expect(g.add(2, 3).kind).toBe('added');
  });
});

describe('holes (AC-10)', () => {
  it('each hole keeps its own network', () => {
    const g = new Game();
    g.setHole(3);
    play(g, '12 34');
    g.setHole(4);
    play(g, '15');
    g.setHole(3);
    expect(show(g)).toBe('12 34');
    g.setHole(4);
    expect(show(g)).toBe('15');
    expect(g.setHole(8)).toBe(false);
    expect(g.hole.number).toBe(4);
  });

  it('opens on hole 3 with 4 wires and par 5 (AC-3, CR-2)', () => {
    const g = new Game();
    expect(OPENING_HOLE).toBe(3);
    expect(g.hole).toEqual({ number: 3, wires: 4, par: 5 });
    expect(g.traced).toBe(0b0010);
  });

  it('hole 1 is still the two-wire hole, opened when asked for', () => {
    const g = new Game();
    expect(g.setHole(1)).toBe(true);
    expect(g.hole).toEqual({ number: 1, wires: 2, par: 1 });
    expect(g.traced).toBe(0b10);
  });
});

describe('real numbers on a sorted hole (AC-19)', () => {
  it('a hole that has just sorted gets a list; it goes while the hole does not sort; another list is new', () => {
    const g = new Game(seeded(5));
    g.setHole(3);
    expect(g.numbers).toBeNull();
    play(g, '12 34 13 24');
    expect(g.numbers).toBeNull();
    play(g, '23');
    const first = g.numbers!;
    expect(first).toHaveLength(4);
    expect(new Set(first).size).toBe(4);
    expect(g.anotherList()).toBe(true);
    expect(g.numbers).not.toEqual(first);
    g.undo();
    expect(g.numbers).toBeNull();
    expect(g.anotherList()).toBe(false);
    // Sorted again (here by Undo after Clear): a list again.
    play(g, '23');
    g.clear();
    expect(g.undo()).toEqual({ kind: 'clear', removed: expect.any(Array) });
    expect(g.solved).toBe(true);
    expect(g.numbers).toHaveLength(4);
  });

  it('keeps the list while the hole stays sorted, and each hole keeps its own', () => {
    const g = new Game(seeded(9));
    g.setHole(1);
    play(g, '12');
    const one = g.numbers;
    g.setHole(2);
    play(g, FIXTURES[3]);
    expect(g.numbers).toHaveLength(3);
    g.setHole(1);
    expect(g.numbers).toBe(one);
  });
});
