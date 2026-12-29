import { describe, expect, it } from 'vitest';
import { Game } from '../src/core/game';
import { createPressHandler, type PressEvent } from '../src/ui/press';

// A board of 8 wires, 48 px apart from y = 30, like the real one (src/ui/board.ts).
function setup(hole = 7) {
  const game = new Game();
  game.setHole(hole);
  const hovers: (number | null)[] = [];
  const handler = createPressHandler({
    wireAt: (x, y) => (x < 0 || y < 0 || y > 400 ? null : Math.min(game.hole.wires - 1, Math.max(0, Math.round((y - 30) / 48)))),
    press: (w) => void game.press(w),
    chosen: () => game.chosen,
    hover: (w) => void hovers.push(w),
  });
  return { game, handler, hovers };
}
const y = (wire: number) => 30 + wire * 48;
const ev = (pointerType: string, x: number, yy: number, extra: Partial<PressEvent> = {}): PressEvent => ({
  pointerId: 1,
  pointerType,
  clientX: x,
  clientY: yy,
  button: 0,
  isPrimary: true,
  ...extra,
});

describe('touch (AC-15): a wire is chosen only by a tap', () => {
  it('pointerdown, a 30 px sideways move, pointerup: no wire chosen, strokes unchanged', () => {
    const { game, handler } = setup();
    handler.down(ev('touch', 100, y(0)));
    handler.move(ev('touch', 130, y(0)));
    handler.up(ev('touch', 130, y(0)));
    expect(game.chosen).toBeNull();
    expect(game.network).toHaveLength(0);
  });

  it('pointerdown, pointercancel: no wire chosen, strokes unchanged', () => {
    const { game, handler } = setup();
    handler.down(ev('touch', 100, y(2)));
    handler.cancel(ev('touch', 100, y(2)));
    handler.up(ev('touch', 100, y(2)));
    expect(game.chosen).toBeNull();
    expect(game.network).toHaveLength(0);
  });

  it('a swipe that comes back within 10 px is still no tap once it went further', () => {
    const { game, handler } = setup();
    handler.down(ev('touch', 100, y(0)));
    handler.move(ev('touch', 140, y(0)));
    handler.move(ev('touch', 102, y(0)));
    handler.up(ev('touch', 102, y(0)));
    expect(game.chosen).toBeNull();
  });

  it('a press that ends within 10 px is a tap: two taps add a comparator', () => {
    const { game, handler } = setup();
    handler.down(ev('touch', 100, y(0)));
    expect(game.chosen).toBeNull(); // nothing is chosen on the way down
    handler.move(ev('touch', 106, y(0) + 6));
    handler.up(ev('touch', 106, y(0) + 6));
    expect(game.chosen).toBe(0);
    handler.down(ev('touch', 300, y(2), { pointerId: 2 }));
    handler.up(ev('touch', 300, y(2), { pointerId: 2 }));
    expect(game.network).toEqual([[0, 2]]);
    expect(game.chosen).toBeNull();
  });

  it('a tap on the chosen wire clears the choice', () => {
    const { game, handler } = setup();
    for (let i = 0; i < 2; i++) {
      handler.down(ev('touch', 50, y(4)));
      handler.up(ev('touch', 50, y(4)));
    }
    expect(game.chosen).toBeNull();
    expect(game.network).toHaveLength(0);
  });

  it('a second finger while one is down is ignored, and a move past 10 px of another pointer changes nothing', () => {
    const { game, handler } = setup();
    handler.down(ev('touch', 100, y(0)));
    handler.down(ev('touch', 100, y(3), { pointerId: 2, isPrimary: false }));
    handler.move(ev('touch', 160, y(3), { pointerId: 2 }));
    handler.up(ev('touch', 100, y(0)));
    expect(game.chosen).toBe(0);
  });

  it('a second finger that lands on the board while the first is held elsewhere is no tap (R1.1-3)', () => {
    // The first finger is off the board (on the wire buttons' column, say), so no press is pending here.
    const { game, handler } = setup();
    handler.down(ev('touch', 100, y(3), { pointerId: 2, isPrimary: false }));
    handler.up(ev('touch', 100, y(3), { pointerId: 2, isPrimary: false }));
    expect(game.chosen).toBeNull();
    // The nearest case the code got right: a primary finger alone is a tap.
    handler.down(ev('touch', 100, y(3)));
    handler.up(ev('touch', 100, y(3)));
    expect(game.chosen).toBe(3);
  });

  it('a press that ends more than 10 px away with no move between is no tap (R1.1-3)', () => {
    const { game, handler } = setup();
    handler.down(ev('touch', 100, y(1)));
    handler.up(ev('touch', 130, y(1)));
    expect(game.chosen).toBeNull();
    // Another form of the same input: straight down, 11 px, also no move event.
    handler.down(ev('touch', 100, y(1)));
    handler.up(ev('touch', 100, y(1) + 11));
    expect(game.chosen).toBeNull();
    // The nearest case the code got right: ending 10 px away with no move is a tap.
    handler.down(ev('touch', 100, y(1)));
    handler.up(ev('touch', 106, y(1) + 8));
    expect(game.chosen).toBe(1);
  });

  it('touch moves do not draw the mouse preview', () => {
    const { handler, hovers } = setup();
    handler.move(ev('touch', 100, y(1)));
    expect(hovers).toEqual([]);
  });
});

describe('mouse (AC-4)', () => {
  it('a click on wire 1 then wire 3 adds 1-3; so does 3 then 1', () => {
    const { game, handler } = setup(3);
    for (const [a, b] of [
      [0, 2],
      [2, 0],
    ]) {
      handler.down(ev('mouse', 200, y(a)));
      handler.up(ev('mouse', 200, y(a)));
      expect(game.chosen).toBe(a);
      handler.down(ev('mouse', 220, y(b) + 10));
      handler.up(ev('mouse', 220, y(b) + 10));
    }
    expect(game.network).toEqual([
      [0, 2],
      [0, 2],
    ]);
  });

  it('dragging from one wire to another adds that comparator', () => {
    const { game, handler } = setup(3);
    handler.down(ev('mouse', 200, y(3)));
    handler.move(ev('mouse', 200, y(1)));
    handler.up(ev('mouse', 200, y(1)));
    expect(game.network).toEqual([[1, 3]]);
    expect(game.chosen).toBeNull();
  });

  it('a press that ends on the same wire keeps the wire chosen; pressing it again clears it', () => {
    const { game, handler } = setup(3);
    handler.down(ev('mouse', 200, y(1)));
    handler.up(ev('mouse', 205, y(1)));
    expect(game.chosen).toBe(1);
    handler.down(ev('mouse', 200, y(1)));
    handler.move(ev('mouse', 200, y(2)));
    handler.up(ev('mouse', 200, y(2)));
    expect(game.chosen).toBeNull();
    expect(game.network).toHaveLength(0);
  });

  it('a drag from a press that cleared the chosen wire, or that added a comparator, adds nothing more', () => {
    const { game, handler } = setup(3);
    game.press(1); // chosen by another way (a button, a digit)
    handler.down(ev('mouse', 200, y(1))); // clears it
    handler.up(ev('mouse', 200, y(3)));
    expect(game.network).toHaveLength(0);
    game.press(0);
    handler.down(ev('mouse', 200, y(2))); // adds 1-3
    handler.up(ev('mouse', 200, y(3)));
    expect(game.network).toEqual([[0, 2]]);
  });

  it('a release off the board adds nothing', () => {
    const { game, handler } = setup(3);
    handler.down(ev('mouse', 200, y(0)));
    handler.up(ev('mouse', -5, y(2)));
    expect(game.chosen).toBe(0);
    expect(game.network).toHaveLength(0);
  });

  it('only the main button presses; a press off the board does nothing', () => {
    const { game, handler } = setup(3);
    handler.down(ev('mouse', 200, y(0), { button: 2 }));
    expect(game.chosen).toBeNull();
    handler.down(ev('mouse', -5, y(0)));
    expect(game.chosen).toBeNull();
    handler.up(ev('mouse', 200, y(0)));
    expect(game.chosen).toBeNull();
  });

  it('a mouse move reports the wire under it, and leaving the board clears it', () => {
    const { handler, hovers } = setup(3);
    handler.move(ev('mouse', 100, y(2)));
    handler.leave();
    expect(hovers).toEqual([2, null]);
  });

  it('a pen presses like a mouse', () => {
    const { game, handler } = setup(3);
    handler.down(ev('pen', 200, y(0)));
    handler.up(ev('pen', 200, y(3)));
    expect(game.network).toEqual([[0, 3]]);
  });
});
