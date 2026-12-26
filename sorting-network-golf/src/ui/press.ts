// Pointer presses on the board (AC-4, AC-15).
//
// Mouse and pen: a press on a wire's row presses that wire at once, and
// releasing over another wire after pressing a fresh wire drags a comparator
// between the two.
// Touch: a wire is pressed only by a tap, a press that ends within 10 CSS px
// of where it began and is not cancelled. A swipe scrolls the board (the
// board keeps the browser's panning: no `touch-action: none`), and the
// browser's pointercancel, or a move past 10 px, makes it no tap.

export const TAP_SLOP = 10;

/** The fields of a PointerEvent this handler reads. */
export interface PressEvent {
  readonly pointerId: number;
  readonly pointerType: string;
  readonly clientX: number;
  readonly clientY: number;
  readonly button: number;
  readonly isPrimary?: boolean;
}

export interface PressTarget {
  /** The wire whose row holds this point, or null outside the board. */
  wireAt(clientX: number, clientY: number): number | null;
  /** A press on a wire: choose it, clear the choice, or add a comparator. */
  press(wire: number): void;
  /** The chosen wire now, after a press. */
  chosen(): number | null;
  /** The mouse is over this wire (null: off the board). */
  hover(wire: number | null): void;
}

interface Pending {
  readonly id: number;
  readonly touch: boolean;
  readonly x: number;
  readonly y: number;
  readonly wire: number;
  /** Touch only: still a tap (no move past 10 px). */
  tap: boolean;
}

export interface PressHandler {
  down(e: PressEvent): void;
  move(e: PressEvent): void;
  up(e: PressEvent): void;
  cancel(e: PressEvent): void;
  leave(): void;
}

export function createPressHandler(target: PressTarget): PressHandler {
  let pending: Pending | null = null;
  const isTouch = (e: PressEvent) => e.pointerType === 'touch';
  const far = (p: Pending, e: PressEvent) => Math.hypot(e.clientX - p.x, e.clientY - p.y) > TAP_SLOP;

  return {
    down(e) {
      if (e.isPrimary === false || pending) return;
      if (!isTouch(e) && e.button !== 0) return;
      const wire = target.wireAt(e.clientX, e.clientY);
      if (wire === null) return;
      if (isTouch(e)) {
        pending = { id: e.pointerId, touch: true, x: e.clientX, y: e.clientY, wire, tap: true };
        return;
      }
      target.press(wire);
      // A drag from here adds a comparator on release only while this wire is still the chosen one (see up).
      pending = { id: e.pointerId, touch: false, x: e.clientX, y: e.clientY, wire, tap: false };
    },
    move(e) {
      if (pending && pending.id === e.pointerId) {
        if (pending.touch && far(pending, e)) pending.tap = false;
      }
      if (!isTouch(e)) target.hover(target.wireAt(e.clientX, e.clientY));
    },
    up(e) {
      const p = pending;
      if (!p || p.id !== e.pointerId) return;
      pending = null;
      if (p.touch) {
        if (p.tap && !far(p, e)) target.press(p.wire);
        return;
      }
      const wire = target.wireAt(e.clientX, e.clientY);
      // The press chose this wire only if it is still chosen: a press that cleared or added drags nothing.
      if (wire !== null && wire !== p.wire && target.chosen() === p.wire) target.press(wire);
    },
    cancel(e) {
      if (pending && pending.id === e.pointerId) pending = null;
    },
    leave() {
      target.hover(null);
    },
  };
}

/** Wires the handler to an element's pointer events. */
export function attachPress(el: Element, handler: PressHandler): void {
  el.addEventListener('pointerdown', (ev) => {
    const e = ev as PointerEvent;
    handler.down(e);
    // Keep the release for this element, so a drag that ends off the board still ends.
    if (e.pointerType !== 'touch') {
      try {
        el.setPointerCapture?.(e.pointerId);
      } catch {
        // Not every pointer can be captured; the release then arrives as usual.
      }
    }
  });
  el.addEventListener('pointermove', (ev) => handler.move(ev as PointerEvent));
  el.addEventListener('pointerup', (ev) => handler.up(ev as PointerEvent));
  el.addEventListener('pointercancel', (ev) => handler.cancel(ev as PointerEvent));
  el.addEventListener('pointerleave', () => handler.leave());
}
